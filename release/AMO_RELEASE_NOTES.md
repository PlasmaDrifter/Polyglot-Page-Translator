# Polyglot Page Translator v0.4.6

Simple release notes for AMO and GitHub (`v0.4.6`).

## What's New in Version 0.4.6

- Fixed false translation indicators on unchanged text:
  - Skipped no-op translations whenever the normalized translated text matches the original text (ignoring case, extra whitespace, curly quotes/apostrophes, and en/em dashes), regardless of the source language guessed by the engine.
  - Prevents bogus badges, tooltips, and language stats on short English labels, names, or cognates misdetected as another language (such as `"Edit Avatar"` being tagged as Hungarian).
