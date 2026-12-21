# Polyglot Page Translator v0.4.4

Simple release notes for AMO and GitHub (`v0.4.4`).

## What's New in Version 0.4.4

- Reddit feed & post translation fixes:
  - Removed `<faceplate-batch>` from boilerplate exclusions after live inspection showed it wrapped most posts on Reddit feeds (`24/27` posts on `r/mexico`).
  - Scoped Reddit link exclusions (`/r/`, `/u/`, `/user/`) to ignore post/comment permalinks, titles, and body previews while still excluding profile and subreddit links.
  - Narrowed header slot exclusions so crosspost content headers remain translatable, and treated `[slot="title"]` as prose.
  - Fixed `Restore` / `Re-translate` to clear stale `data-polyglot-skipped` markers and added a run guard so cancelled in-flight batches cannot overwrite a restored page.
- Webapp & SVG safety fixes:
  - Fixed lowercase inline SVG and MathML exclusion checks (`tagName`, `namespaceURI`, and `closest('svg, math')`) and ignored mutations inside excluded elements.
  - Deferred `.polyglot-text-unit` wrapping until a non-target language translation is confirmed, keeping non-prose containers and badges/chips intact.
  - Avoided setting `--polyglot-*` custom properties on `:root` until a page is translated.
  - Added a **Skip local / LAN webapps** toggle (on by default for `localhost`, `*.local`, `127.x`, `192.168.x`, `10.x`, `172.16-31.x`, etc.) and a **Never-translate domains** list with a per-site toggle in the popup.
  - Filtered numeric stat/delta tokens (e.g., `0 - 24h`, `+16 - 24h`, `391 dl (5.7/d)`).
