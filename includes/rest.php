<?php
/**
 * REST endpoints used by the block editor.
 *
 * Namespace: termconnect-social/v1
 *   GET  /terms?tax=&q=        Search hashtag/mention terms.
 *   GET  /users?q=             Search local users (for @ mention autocomplete).
 *   GET  /handles?term_id=     Read a mention term's per-network handles
 *                              (drives the per-instance network checkboxes).
 *
 * All routes require the edit_posts capability (cookie nonce via apiFetch).
 *
 * @package TermConnectSocial
 * @since 1.0.0
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

add_action( 'rest_api_init', 'tcsoc_register_rest_routes' );

/**
 * Permission callback: any user who can edit posts.
 *
 * @since 1.0.0
 * @return bool
 */
function tcsoc_rest_can_edit(): bool {
    return current_user_can( 'edit_posts' );
}

/**
 * Registers the REST routes.
 *
 * @since 1.0.0
 */
function tcsoc_register_rest_routes(): void {
    $ns = 'termconnect-social/v1';

    register_rest_route( $ns, '/terms', array(
        'methods'             => WP_REST_Server::READABLE,
        'callback'            => 'tcsoc_rest_search_terms',
        'permission_callback' => 'tcsoc_rest_can_edit',
        'args'                => array(
            'tax' => array(
                'required' => true,
                'type' => 'string',
            ),
            'q'   => array(
                'required' => false,
                'type' => 'string',
            ),
        ),
    ) );

    register_rest_route( $ns, '/users', array(
        'methods'             => WP_REST_Server::READABLE,
        'callback'            => 'tcsoc_rest_search_users',
        'permission_callback' => 'tcsoc_rest_can_edit',
        'args'                => array(
            'q' => array(
                'required' => false,
                'type' => 'string',
            ),
        ),
    ) );

    register_rest_route( $ns, '/handles', array(
        'methods'             => WP_REST_Server::READABLE,
        'callback'            => 'tcsoc_rest_get_handles',
        // edit_posts, not edit_term: every author writing a mention needs the term's
        // handles for the editor's profile picker, and the handles are public anyway
        // (rendered with the mention on the front end).
        'permission_callback' => 'tcsoc_rest_can_edit',
        'args'                => array(
            'term_id' => array(
                'required' => true,
                'type' => 'integer',
            ),
        ),
    ) );
}

/**
 * Validates a taxonomy param against the plugin's taxonomies.
 *
 * @since 1.0.0
 * @param string $tax Raw taxonomy slug.
 * @return string|null
 */
function tcsoc_rest_validate_tax( string $tax ): ?string {
    $tax = sanitize_key( $tax );
    return in_array( $tax, tcsoc_taxonomies(), true ) ? $tax : null;
}

/**
 * Formats a term for a REST response.
 *
 * @since 1.0.0
 * @param WP_Term $term Term.
 * @return array
 */
function tcsoc_rest_term_payload( WP_Term $term ): array {
    return array(
        'id'   => $term->term_id,
        'name' => $term->name,
        'slug' => $term->slug,
        'url'  => tcsoc_term_archive_url( $term ),
    );
}

/**
 * GET /terms — search terms.
 *
 * @since 1.0.0
 * @param WP_REST_Request $request Request.
 * @return WP_REST_Response|WP_Error
 */
function tcsoc_rest_search_terms( WP_REST_Request $request ) {
    $tax = tcsoc_rest_validate_tax( (string) $request->get_param( 'tax' ) );
    if ( null === $tax ) {
        return new WP_Error( 'tcsoc_bad_tax', __( 'Invalid taxonomy.', 'termconnect-social' ), array( 'status' => 400 ) );
    }
    $q = sanitize_text_field( (string) $request->get_param( 'q' ) );

    $terms = get_terms( array(
        'taxonomy'   => $tax,
        'search'     => $q,
        'hide_empty' => false,
        'number'     => 10,
        'orderby'    => 'count',
        'order'      => 'DESC',
    ) );
    if ( is_wp_error( $terms ) ) {
        return $terms;
    }

    $out = array();
    foreach ( $terms as $term ) {
        $out[] = tcsoc_rest_term_payload( $term );
    }
    return rest_ensure_response( $out );
}

/**
 * GET /users — search local users for @ autocomplete.
 *
 * @since 1.0.0
 * @param WP_REST_Request $request Request.
 * @return WP_REST_Response
 */
function tcsoc_rest_search_users( WP_REST_Request $request ) {
    $q     = sanitize_text_field( (string) $request->get_param( 'q' ) );
    // Mentions link to author archives, so only users who can write posts are offered, and
    // they are matched on their public names, never on login names.
    $users = get_users( array(
        'search'         => '' !== $q ? '*' . $q . '*' : '',
        'search_columns' => array( 'display_name', 'user_nicename' ),
        'capability'     => array( 'edit_posts' ),
        'number'         => 8,
        'orderby'        => 'display_name',
        'order'          => 'ASC',
    ) );

    $out = array();
    foreach ( $users as $user ) {
        $out[] = array(
            'id'   => $user->ID,
            'name' => $user->display_name,
            'slug' => $user->user_nicename,
            'url'  => get_author_posts_url( $user->ID ),
        );
    }
    return rest_ensure_response( $out );
}

/**
 * Returns the selectable items for a mention's editor popover: each enabled social
 * network (with the term's stored handle, if any) and — when the Blogosphere
 * network is enabled — each WordPress author profile on the term (the "Local site"
 * and any peers), with the author nicename as its handle.
 *
 * @since 1.0.0
 * @param int $term_id Term ID.
 * @return array[] Each: { network, label, handle, icon }
 */
function tcsoc_collect_handles( int $term_id ): array {
    $term = get_term( $term_id, 'mention' );
    if ( ! ( $term instanceof WP_Term ) ) {
        return array();
    }
    $links = function_exists( 'tconn_get_term_links' ) ? tconn_get_term_links( $term_id ) : array();
    $out   = array();

    // Same order as the front end: settings order, with the Blogosphere subrange
    // (Local site + peers, in Peer Sites order) expanded in place.
    foreach ( tcsoc_mention_universe( $term ) as $slug ) {
        $def = tcsoc_get_network( $slug );
        if ( $def && empty( $def['internal'] ) ) {
            // Show the handle (or "handle (Name)") — the icon identifies the network.
            $handle = (string) ( $links[ 'social_' . $slug ] ?? '' );
            $name   = ( '' !== $handle ) ? tcsoc_link_name( $term_id, 'social_' . $slug, $handle ) : '';
            $out[]  = array(
                'network' => $slug,
                'label'   => ( '' !== $handle && '' !== $name ) ? $handle . ' (' . $name . ')' : $handle,
                'handle'  => $handle,
                'icon'    => tcsoc_network_dashicon( $def ),
            );
            continue;
        }
        $type = function_exists( 'tconn_get_link_type' ) ? tconn_get_link_type( $slug ) : null;
        if ( $type ) {
            // WordPress author profile: show "Name @ Site".
            $handle = (string) ( $links[ $slug ] ?? '' );
            $name   = tcsoc_link_name( $term_id, $slug, $handle );
            $site   = tcsoc_author_site_name( $slug, (string) ( $type['label'] ?? $slug ) );
            $out[]  = array(
                'network' => $slug,
                'label'   => ( '' !== $name ? $name : $handle ) . ' @ ' . $site,
                'handle'  => $handle,
                'icon'    => (string) ( $type['icon'] ?? 'dashicons-admin-users' ),
            );
        }
    }

    return $out;
}

/**
 * GET /handles — read a mention term's per-network handles.
 *
 * @since 1.0.0
 * @param WP_REST_Request $request Request.
 * @return WP_REST_Response|WP_Error
 */
function tcsoc_rest_get_handles( WP_REST_Request $request ) {
    $term_id = (int) $request->get_param( 'term_id' );
    $term    = get_term( $term_id, 'mention' );
    if ( ! ( $term instanceof WP_Term ) ) {
        return new WP_Error( 'tcsoc_bad_term', __( 'Invalid mention term.', 'termconnect-social' ), array( 'status' => 404 ) );
    }
    return rest_ensure_response( tcsoc_collect_handles( $term_id ) );
}
