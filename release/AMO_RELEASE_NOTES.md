# Polyglot Page Translator v0.4.2

Simple release notes for AMO and GitHub (`v0.4.2`).

## What's New in Version 0.4.2

- Reaction bars & emoji list exclusions:
  - Excluded reaction bar, summary, tooltip, and user-list containers across forum and social sites so reaction rows are no longer translated.
  - Filtered `Reactions:` and `Reacted by:` username lists from translation while preserving real sentences that start with `Reaction:` or `Reactions:`.
  - Updated emoji and symbol detection to cover multi-codepoint sequences (variation selectors, ZWJ, skin-tone modifiers, keycaps) and standalone `:shortcode:` labels.
