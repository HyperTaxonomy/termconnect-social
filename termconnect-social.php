<?php
/**
 * TermConnect Social
 *
 * @package TermConnectSocial
 * @author  Eugene Weinstein
 * @license GPL-2.0-or-later
 *
 * @wordpress-plugin
 * Plugin Name: TermConnect Social
 * Plugin URI:  https://github.com/HyperTaxonomy/termconnect-social
 * Description: Inline #hashtags and @mentions as taxonomy terms, with per-instance links to the social networks you enable. Built on TermConnect.
 * Version:     1.0.0
 * Author:      Eugene Weinstein
 * Author URI:  https://hypertaxonomy.org
 * Requires at least: 6.6
 * Requires PHP: 7.4
 * Requires Plugins: termconnect
 * License:     GPLv2 or later
 * License URI: https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain: termconnect-social
 * Domain Path: /languages
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

define( 'TCSOC_PLUGIN_DIR', plugin_dir_path( __FILE__ ) );
define( 'TCSOC_PLUGIN_URL', plugin_dir_url( __FILE__ ) );
define( 'TCSOC_VERSION', '1.0.0' );
define( 'TCSOC_PLUGIN_BASENAME', plugin_basename( __FILE__ ) );

register_activation_hook( __FILE__, 'tcsoc_activate' );
register_deactivation_hook( __FILE__, 'tcsoc_deactivate' );

// Load translations regardless of whether TermConnect is active, so the
// requirement notice is translatable too. Hooked on init per WP 6.7+ guidance.
add_action( 'init', static function () {
    load_plugin_textdomain( 'termconnect-social', false, dirname( TCSOC_PLUGIN_BASENAME ) . '/languages' );
} );

/**
 * Activation: register taxonomies then flush rewrite rules so archives resolve.
 *
 * On network activation every site's stored rules are dropped instead, so each site
 * rebuilds them, with the archive routes, on its next request.
 *
 * @since 1.0.0
 * @param bool $network_wide Whether the plugin is being network-activated.
 */
function tcsoc_activate( $network_wide = false ): void {
    require_once TCSOC_PLUGIN_DIR . 'includes/taxonomies.php';
    tcsoc_register_taxonomies();
    if ( is_multisite() && $network_wide ) {
        tcsoc_drop_network_rewrite_rules();
        return;
    }
    flush_rewrite_rules();
}

/**
 * Deactivation: drop the stored rewrite rules so the taxonomy archive routes are removed.
 *
 * @since 1.0.0
 * @param bool $network_wide Whether the plugin is being network-deactivated.
 */
function tcsoc_deactivate( $network_wide = false ): void {
    // Not flush_rewrite_rules(): the plugin's rules are still registered during this request, so flush_rewrite_rules() would rebuild them; dropping the stored rules makes WordPress rebuild them without this plugin on the next request.
    if ( is_multisite() && $network_wide ) {
        tcsoc_drop_network_rewrite_rules();
        return;
    }
    delete_option( 'rewrite_rules' );
}

/**
 * Drop the stored rewrite rules of every site in the current network, so each site
 * rebuilds them on its next request.
 *
 * @since 1.0.0
 */
function tcsoc_drop_network_rewrite_rules(): void {
    // By default get_sites() returns only 100 sites; 'number' => 0 lifts the limit.
    $site_ids = get_sites( array(
        'number'     => 0,
        'fields'     => 'ids',
        'network_id' => get_current_network_id(),
    ) );
    foreach ( $site_ids as $site_id ) {
        switch_to_blog( (int) $site_id );
        delete_option( 'rewrite_rules' );
        restore_current_blog();
    }
}

/**
 * Whether TermConnect is active.
 *
 * Checks the active-plugins option as well as the function, so the result does
 * not depend on plugin load order — TermConnect registers its own loader on the
 * same `plugins_loaded` hook, and may run before or after this plugin.
 *
 * TermConnect provides the link-type registry, URL filter, peer-fetch API, and
 * the cross-site identifier storage this plugin depends on.
 *
 * @since 1.0.0
 * @return bool True when TermConnect is available.
 */
function tcsoc_termconnect_active(): bool {
    if ( function_exists( 'tconn_get_all_link_types' ) ) {
        return true;
    }
    $plugin = 'termconnect/termconnect.php';
    if ( in_array( $plugin, (array) get_option( 'active_plugins', array() ), true ) ) {
        return true;
    }
    if ( is_multisite() ) {
        $network = (array) get_site_option( 'active_sitewide_plugins', array() );
        if ( isset( $network[ $plugin ] ) ) {
            return true;
        }
    }
    return false;
}

// Load when TermConnect is present; otherwise show a notice. The bootstrap only
// registers hooks (it does not call TermConnect functions at load time), so it is
// safe to load even when TermConnect's own loader runs later in the request.
add_action( 'plugins_loaded', static function () {
    if ( tcsoc_termconnect_active() ) {
        require_once TCSOC_PLUGIN_DIR . 'includes/bootstrap.php';
        return;
    }
    add_action( 'admin_notices', static function () {
        echo '<div class="notice notice-error"><p>';
        echo esc_html__( 'TermConnect Social requires the TermConnect plugin to be installed and active.', 'termconnect-social' );
        echo '</p></div>';
    } );
}, 20 );
