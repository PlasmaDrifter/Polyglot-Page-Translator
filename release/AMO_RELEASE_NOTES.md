# Polyglot Page Translator v0.4.1

Simple release notes for AMO and GitHub (`v0.4.1`).

## What's New in Version 0.4.1

- Improved non-default language detection:
  - Fixed overly aggressive English stop-word filtering that skipped common Spanish, French, German, Portuguese, Italian, Dutch, Swedish, and Danish sentences.
  - Added broader non-Latin script detection, diacritic checks, and foreign-word guards.
  - Prevented document-level `<html lang="...">` attributes from overriding detected scripts.
  - Refined comment/metadata filters so normal text mentioning dates, counts, handles, or underscores is still translated.
- More reliable dynamic & batch translation:
  - Improved `MutationObserver` handling for SPA text updates and nodes added during initial translation.
  - Prevented empty or failed API responses from being cached or marked as translated, added a retry for HTTP `429`/`5xx`, and added character-budget batch chunking.
  - Fixed inline formatting duplication when replacing leaf blocks containing tags like `<strong>` or `<em>`, and preserved single hyperlinks in wrapped runs.
  - Added subdomain matching for always-translate domains and full reset on Re-translate.
- Unified popup with built-in Settings:
  - Removed the separate options webpage and moved all settings into a redesigned `Translate` | `Settings` tabbed popup with light/dark theme support and automatic saving.
  - Added a contextual `Restore` button in the popup after translating a page.
- Custom indicators and `None` option:
  - Added selectable indicator styles (`None`, Large Dot, Small Dot, Corner Brackets, Translate Arrows, Left Accent Bar, Soft Highlight Glow) with presets, custom color picker, live preview, and dark-mode extension resilience.
  - Selecting `None` leaves translated text clean with no visible marker or hover tint while keeping the original-text tooltip.
- Subtle processing indicators:
  - Added three optional indicators while translation is in progress, each with its own toggle in Settings: toolbar icon badge, auto-hiding corner pill on the page, and popup status pulse.
- Reddit & Web Component protection:
  - Preserved author/username/flair/counter exclusions while removing overbroad `faceplate-tracker` and `[role="dialog"]` blocks that hid real content.
