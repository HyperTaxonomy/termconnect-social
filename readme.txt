=== TermConnect Social – Hashtags & Mentions ===
Contributors: eugenevv
Tags: hashtags, social networks, mentions, profiles, taxonomy
Requires at least: 6.6
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 1.0.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Inline #hashtags and @mentions as taxonomy terms, with per-instance links to the social networks you enable. Built on TermConnect.

== Description ==

TermConnect Social lets you write `#hashtags` and `@mentions` inline in the block editor — or select text you've already written and click the `#`/`@` toolbar button to turn it into a token. They become terms in two flat taxonomies (`hashtag` and `mention`), assigned to your posts automatically from the tokens in your content — there is no separate taxonomy box to maintain.

Each token can link out to the social networks you choose:

* **Hashtags** link to a network's hashtag page. With one enabled network the token links straight to it; with several, clicking the token opens a small pane of choices; with none it links to the local hashtag archive (or renders as plain text — your choice).
* **Mentions** link to a person's profile on each network. The per-network handle is stored on the mention term and reused everywhere that person is mentioned.

Enable and **drag to order** the networks you want in Settings → TermConnect Social. The order is how they are offered in the editor and shown on your posts. Disabling a network removes its links everywhere at once.

= Blogosphere =

The built-in **Blogosphere** aggregates post summaries sharing a hashtag from your configured WordPress peer sites (via TermConnect) and shows them on the hashtag archive. Each summary links out to the peer's own post — nothing is copied locally. Peers need this plugin too. For mentions, the same switch decides whether a person's WordPress author profiles on your peer sites are offered.

= Cross-Site Matching =

Since this plugin is built on TermConnect, hashtags and mentions are recognized across peer sites that also run it. Mentions are matched by their shared network handle (the resulting profile URI), so the same person is recognized even when term slugs and labels differ between sites.

== Installation ==

1. Install and activate **TermConnect**.
2. Upload the `termconnect-social` folder to `/wp-content/plugins/`, or install through Plugins → Add Plugin.
3. Activate the plugin.
4. Visit **Settings → TermConnect Social** to enable and order the networks you want.

= Requirements =

* **TermConnect** (required) — link-type registry, identifier storage and matching, peer fetching.
* **HyperTaxonomy** (optional) — relevance-ranked search and richer relationships.
* **WP-SKOS** (optional) — exposes the taxonomies as SKOS concepts.

== Frequently Asked Questions ==

= How are hashtag and mention terms added to a post? =

Automatically. On save, the plugin reconciles each post's `hashtag` and `mention` terms to match the inline tokens in its content.

= Where are mention handles entered? =

On the mention term's edit screen (Posts → Mentions → edit a term → External Links), where each network's handle (and any peer/local author profile) is configured once and reused everywhere that person is mentioned. In the post editor, the mention's toolbar panel only selects which of those configured profiles to show for that instance.

= How do I place the Blogosphere list? =

It auto-appends to hashtag archives when enabled. For precise placement (especially in block themes) use the `[tcsoc_blogosphere]` shortcode.

= What happens to my data if I delete the plugin? =

Settings and cached data are removed. Hashtag and mention terms are always kept. Mention handles are kept too unless you turn on **Delete data on uninstall** in the settings.

== External services ==

TermConnect Social contacts outside services only through TermConnect, from the site's server, for these features:

* **Profile search for mentions.** When an editor types a handle in a mention term's External Links field, the typed text is sent to the network's public profile search to suggest matching accounts. This is only for networks the site owner has enabled, and only while an editor is typing.
  * GitHub (api.github.com): [Terms of Service](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service), [Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)
  * Bluesky (public.api.bsky.app): [Terms of Service](https://bsky.social/about/support/tos), [Privacy Policy](https://bsky.social/about/support/privacy-policy)
* **Blogosphere.** When the Blogosphere network is enabled, a hashtag archive requests posts with that hashtag from the WordPress peer sites the site owner has set up in TermConnect. Requests contain the hashtag being looked up. The section shows each post's thumbnail, which the visitor's browser loads from that peer site. These are sites the site owner chooses, so their own terms and privacy policies apply.

Links to social networks in posts are ordinary links: nothing is sent to a network unless a visitor follows one.

== Screenshots ==

1. Front end — a hashtag opening its multi-network pane, and a mention rendered as an icon + handle link
2. Inserting a hashtag in the block editor — the # autocomplete listing existing terms
3. The mention popover — choosing which of a person's configured profiles to show, anchored to the token
4. A mention term's edit screen — the External Links panel where each network's handle is configured once and reused everywhere that person is mentioned
5. Posts → Mentions — the Profiles column showing which networks each person links to
6. The Blogosphere section on a hashtag archive — aggregated post summaries from peer sites
7. Settings → TermConnect Social — enabling and drag-ordering networks, with the Blogosphere and display options

== Changelog ==

= 1.0.0 =
* Initial release.

== Credits ==

The network icons for Bluesky, Flickr, GitHub, LiveJournal, Mastodon, Snapchat, Substack, Telegram, Threads, TikTok, Tumblr, Twitch and X are from [Simple Icons](https://simpleicons.org/) (CC0 1.0). The brand names and logos are trademarks of their owners.
