---
title: Developer Reference
nav_order: 3
---

# Developer Reference
{: .no_toc }

For developers who read or extend TermConnect Social: its taxonomies, token markup, filters, REST endpoints and TermConnect integration.

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

## Taxonomies

Two flat, public, REST-enabled taxonomies are registered for the post types returned by the `tcsoc_token_post_types` filter (default: `post`):

- `hashtag` — primary.
- `mention` — secondary.

Both register with `meta_box_cb => false`: assignments are managed from inline tokens, not a meta box.

## Token markup

The editor inserts each token as an anchor the server understands:

```html
<a class="tcsoc-hashtag" data-tcsoc-tax="hashtag" data-tcsoc-term="12"
   data-tcsoc-networks="*" href="…">#example</a>
```

| Attribute | Meaning |
|-----------|---------|
| `class` | `tcsoc-hashtag` or `tcsoc-mention` |
| `data-tcsoc-tax` | `hashtag` or `mention` |
| `data-tcsoc-term` | term ID, or empty for a not-yet-created term |
| `data-tcsoc-name` | label for a not-yet-created term (used to get-or-create on save) |
| `data-tcsoc-networks` | `*` (all enabled) or a comma-separated subset |
| `data-tcsoc-user-id` | mention only: the WordPress user ID, when the token was created by picking a local user from the `@` autocomplete (empty otherwise) |

On `save_post`, the plugin reconciles each post's `hashtag`/`mention` terms to exactly the tokens present (creating terms by name when needed). On `the_content`, it rewrites tokens into the final links and selection panes.

The plugin registers a `wp_kses_allowed_html` filter (`tcsoc_kses_allowed_html()` in `includes/term-sync.php`) to allow the `data-tcsoc-*` attributes on `<a>` tags for the `'post'` kses context. Without it, `wp_insert_post()`/`wp_update_post()` strips these attributes from `post_content` for any user without the `unfiltered_html` capability — i.e. every role except Administrator on a single-site install, and effectively everyone on multisite.

### Mention identity

A mention created by picking a **local user** from the `@` autocomplete (rather than an existing term or free text) carries that user's ID in `data-tcsoc-user-id`. Because post content can be hand-edited, the ID is honored only when it belongs to an existing user whose display name, nicename, or login matches the mention text (`tcsoc_user_matches_mention_name()`); otherwise the mention is resolved by name only. On save, `tcsoc_get_or_create_term()` resolves/creates the term by that identity:

- If a mention term already linked to that user exists (tracked via the `_tcsoc_user_id` term meta), it's reused.
- Otherwise, an unlinked term that happens to share the user's display name is claimed for them; a term already linked to a *different* user is left alone and a distinctly-named term is created instead (WordPress itself disallows two terms with the same name in a flat taxonomy), so two different people with the same display name are never silently merged.
- Claiming or creating a term this way also sets its TermConnect "Local site" link to that user's profile automatically (via [`tconn_set_term_link()`](https://hypertaxonomy.org/termconnect/developer-reference/term-links-api.html#per-term)), unless one is already set.

A mention picked from the existing-terms list, or typed as free text with no matching local user, is resolved/created by name only.

When HyperTaxonomy [merges mention terms](https://hypertaxonomy.org/hypertaxonomy/user-guide/merge-convert.html#merge-terms), a merged mention's user link (`_tcsoc_user_id`) moves to the target, unless the target is already linked to a user; then it is dropped (with several linked sources, the first one's link moves). It never stays on a redirect stub, since later mentions of the user would then resolve to the stub. The Merge Terms page's check step says what will happen, and the result reports it. This uses HyperTaxonomy's [merge hooks](https://hypertaxonomy.org/hypertaxonomy/developer-reference/actions-filters.html#check-step-before-a-merge-or-conversion) (`includes/merge.php`). Conversions need nothing: the link only means something among mentions, and a redirect stub left there keeps it.

## Filters

| Filter | Purpose |
|--------|---------|
| `tcsoc_network_registry` | Add or modify networks. Receives the keyed registry array (`label`, `hashtag_url`, `profile_url`, `supports`, `icon`, `instance`, `internal`). Icon colors are a fixed list for the built-in networks, so a custom network uses the default color. |
| `tcsoc_token_post_types` | Post types that support inline tokens (default `['post']`). |
| `tcsoc_blogosphere_auto_append` | Whether to auto-append the [Blogosphere section](user-guide.html#the-blogosphere-section) to hashtag archives. |
| `tcsoc_blogosphere_cache_ttl` | TTL (seconds) for the cached Blogosphere post pool. |
| `tcsoc_blogosphere_fetch_size` | Posts requested per peer for the Blogosphere pool. |

## REST endpoints

Namespace `termconnect-social/v1` (all require the `edit_posts` capability):

| Route | Method | Purpose |
|-------|--------|---------|
| `/terms?tax=&q=` | GET | Search hashtag/mention terms. |
| `/users?q=` | GET | Search local users who can write posts, by display name or nicename, for `@` autocomplete. |
| `/handles?term_id=` | GET | Read a mention term's per-network handles (drives the editor's per-instance profile checkboxes). |

Mention handles are *set* on the term's edit screen through TermConnect's [External Links panel](https://hypertaxonomy.org/termconnect/user-guide/concepts.html#term-equivalence-and-external-identifiers), not via REST — so there is no write endpoint here. Terms are created on post save by the token sync, so there is no create endpoint either.

## Network icons

Drop a brand SVG into `assets/icons/` named `{network-slug}.svg` (e.g. `mastodon.svg`, `bluesky.svg`,
`livejournal.svg`) and it is used automatically wherever that network's icon renders —
the front-end multilink pane, mention badges, and the admin settings list — via
`tcsoc_network_icon_html()` in `includes/networks.php`. When no SVG is present for a slug,
the network's Dashicon (set in the registry) is used instead.

Slugs match the keys of `tcsoc_get_network_registry()` in `includes/networks.php`:
`facebook`, `whatsapp`, `youtube`, `instagram`, `tiktok`, `telegram`, `snapchat`, `x`,
`pinterest`, `reddit`, `linkedin`, `threads`, `twitch`, `tumblr`, `github`, `flickr`,
`bluesky`, `mastodon`, `substack`, `livejournal`, `dreamwidth`. (Networks that already have
a real Dashicons brand glyph — Facebook, WhatsApp, YouTube, Instagram, Pinterest, Reddit,
LinkedIn — don't need an SVG, but one in `assets/icons/` will override the Dashicon if you prefer
consistency.)

### Style requirements (so SVGs sit cleanly next to Dashicons)

The SVG is inlined and inherits the surrounding text color, sized to `1em`:

- **Square `viewBox`** — `0 0 24 24` (or `0 0 20 20`). No `width`/`height` attributes on the `<svg>`.
- **Monochrome** — no hard-coded colors. The stylesheet sets `fill: currentColor` on `.tcsoc-icon svg`, so the icon takes the link/badge color and hover state; a `fill` attribute is not needed.
- **Single, simple shape** — a flat silhouette in the Dashicons weight; avoid gradients, multiple colors, or fine detail that won't read at ~16–20px.
- Keep the markup minimal (`<svg>` + `<path>`), no XML prolog, no comments.

Example skeleton:

```svg
<svg viewBox="0 0 24 24" role="img" aria-hidden="true"><path d="…"/></svg>
```

### What ships in assets/icons/

Bundled from [Simple Icons](https://simpleicons.org/) (CC0): `bluesky`, `flickr`, `github`,
`livejournal`, `mastodon`, `snapchat`, `substack`, `telegram`, `threads`, `tiktok`, `tumblr`,
`twitch` and `x` — the networks WordPress's Dashicons don't already cover. `dreamwidth` has no Simple Icons entry, so it falls back to
its Dashicon; drop a `dreamwidth.svg` into `assets/icons/` (per the rules above) to add it.

### Sourcing

A good source of
consistently-styled, CC0-licensed brand glyphs is [Simple Icons](https://simpleicons.org/)
(the SVGs are public domain; the trademarks remain each brand's property — using a mark to
link to that network is standard nominative use). Normalize any sourced SVG to the rules
above before adding it to `assets/icons/`.

## Uninstall

The **Delete data on uninstall** setting (`delete_on_uninstall` in the `tcsoc_settings` option; see [Data Storage](architecture/data-storage.html#option)) decides whether uninstalling also removes `_tconn_link_social_*`, `_tconn_link_tcsoc_local_site` and `_tcsoc_user_id` term meta. Hashtag and mention terms are always kept.

## TermConnect integration

TermConnect Social is a TermConnect companion and relies on these TermConnect extension points (see the [TermConnect developer reference](https://hypertaxonomy.org/termconnect/developer-reference/)):

- **[`tconn_link_types`](https://hypertaxonomy.org/termconnect/developer-reference/actions-filters.html#register-link-types)** — registers one `social_{network}` link type per network, flagged `provider => 'termconnect-social'` so they stay out of TermConnect's Peer Sites admin (managed here instead) while remaining active for REST and matching.
- **[`tconn_link_uri`](https://hypertaxonomy.org/termconnect/developer-reference/actions-filters.html#link-url)** — builds each network's URL per taxonomy (hashtag page vs. profile), including the Mastodon `user@instance` → `https://instance/@user` transform.
- **[`tconn_enabled_taxonomies`](https://hypertaxonomy.org/termconnect/developer-reference/actions-filters.html#enabled-taxonomies)** — opts `hashtag` and `mention` into TermConnect so they get the `tconn_links` REST field and cross-site matching by shared identifier. This is what gives mention terms identity matching by shared handle URI across peers.
- **[`tconn_suggest_config` / `tconn_parse_suggest_response`](https://hypertaxonomy.org/termconnect/developer-reference/actions-filters.html#identifier-autocomplete)** — for networks with a public, credential-free typeahead API (currently GitHub and Bluesky), registers a profile-search suggest endpoint so the term-edit identifier field offers autocomplete. The configs are flagged `free_text` (suggestions are advisory — a known handle that does not surface in search is still accepted) and gated to the `mention` taxonomy.
- **[`tconn_taxonomy_peer_authors`](https://hypertaxonomy.org/termconnect/developer-reference/actions-filters.html#people-taxonomies)** — declares `mention` a "people" taxonomy, so a WordPress-peer link on a mention term autocompletes the peer's **authors** (not its terms) and resolves to the peer's `/author/{nicename}/` archive. A built-in, non-configurable **"Local site"** peer (a `tcsoc_local_site` link type pointing at this site's own origin) maps a mention to a **local** author the same way.
- **[`tconn_link_value`](https://hypertaxonomy.org/termconnect/developer-reference/actions-filters.html#normalize-identifiers-before-saving)** — basic validation for free-form handles on `social_{network}` types: trims, reduces a pasted profile URL to its last segment (except instance handles like Mastodon), strips a leading `@`, and rejects values containing whitespace.

Mention handles are stored as TermConnect identifiers (`_tconn_link_social_{network}` term meta) via `tconn_set_term_link()`, so they flow into `_tconn_uris` and the `tconn_links` REST field, and when HyperTaxonomy [merges or converts terms](https://hypertaxonomy.org/hypertaxonomy/user-guide/merge-convert.html), they go wherever TermConnect's [external links choice](https://hypertaxonomy.org/termconnect/user-guide/delegated-identity.html#merging-and-converting-terms) says: left on the redirect stubs by default, or moved or copied to the remaining or new term.
