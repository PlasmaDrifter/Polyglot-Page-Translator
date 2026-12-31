# Polyglot Page Translator v0.4.9

Simple release notes for AMO and GitHub (`v0.4.9`).

## What's New in Version 0.4.9

- Edge-only translation indicators for grouped text:
  - Collapses interior indicator markers (`dot-large`, `dot-small`, `brackets`, `arrows`) so split paragraphs and contiguous translated inline spans only show indicators at their outer start and end.
  - Keeps separate `<p>` paragraphs, nested blocks, and text-separated labels independent, updates dynamically during live translation and setting changes, and clears cleanly on page restore.
- Fixed custom indicator color picker in Firefox popups:
  - Replaced the native `<input type="color">` dialog (which loses focus or drops changes inside toolbar popups) with an inline in-popup HSV saturation/brightness picker, hue slider, 8 extra swatches, and editable `#hex` input.
- Simplified Processing indicator settings:
  - Removed the separate `Popup status pulse` toggle; the Processing indicator card now shows `Toolbar icon badge` and `Corner pill on page`.
- Reliability, performance, and cleanup:
  - Prevented unverified short-Latin fallback results from being cached during transient errors, added fetch timeouts (`15s`), validated custom translation service URLs, and clamped concurrency safely.
  - Released cloned DOM snapshots for skipped/unchanged blocks, avoided unnecessary DOM rescans on unrelated setting changes, cancelled pending auto-translate timers on manual translate/restore, and cleaned up selection popup accessibility, error handling, dark mode, and positioning.
  - Removed the unused `scripting` permission along with dead CSS/JS code and duplicated helpers.
