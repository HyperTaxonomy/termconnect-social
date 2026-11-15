---
title: Data Storage
parent: Architecture
nav_order: 4
---

# Data Storage
{: .no_toc }

TermConnect Social has no tables. It stores its terms in two taxonomies, mention links through TermConnect, and its settings and caches in an option and transients. For what uninstalling removes, see [User Guide&nbsp;→ Uninstalling](../user-guide.html#uninstalling).

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

## Taxonomies

| Taxonomy | Holds |
|---|---|
| `hashtag` | Hashtags, assigned to posts from their `#` tokens. |
| `mention` | Mentioned people, assigned to posts from their `@` tokens. |

## Term meta

| Key | Value |
|---|---|
| `_tconn_link_social_{network}` | A mention's handle on a network. Stored through TermConnect, as link type `social_{network}`. |
| `_tconn_link_tcsoc_local_site` | The local author a mention represents, as TermConnect link type `tcsoc_local_site`. |
| `_tcsoc_user_id` | The local user a mention belongs to. In a HyperTaxonomy merge it moves to the target, unless the target has one ([merges](../developer-reference.html#mention-identity)). |

## Option

`tcsoc_settings` holds the settings below. Until they are first saved it is stored empty (defaults apply), autoloaded, so reading it never queries for a missing option:

| Key | Value |
|---|---|
| `networks` | Each network and whether it's enabled, in display order. |
| `blogosphere_auto_append` | Whether the Blogosphere section is added to hashtag archives automatically. |
| `hashtag_no_link` | How a token with no enabled network renders: `archive` (links to the local archive) or `plain`. |
| `delete_on_uninstall` | Whether uninstalling also removes mention handles and user links. |

## Transient

`tcsoc_bg_pool_{md5}` holds the posts fetched from peer sites for a hashtag's Blogosphere section.
