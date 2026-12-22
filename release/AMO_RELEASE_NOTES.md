# Polyglot Page Translator v0.4.7

Simple release notes for AMO and GitHub (`v0.4.7`).

## What's New in Version 0.4.7

- Detection confidence verification for short ASCII Latin text:
  - Kept the fast `clients5` batch endpoint for bulk translation speed while verifying short, changed, ASCII Latin results (up to 4 words, no diacritics/non-Latin scripts) against Google's `translate_a/single` (`client=gtx`) detection confidence score.
  - Rejects low-confidence guesses (`< 0.85` for 1–2 words, `< 0.75` for 3–4 words) and caches them so person names and proper nouns (such as `"Tanya Roberts"` being mistranslated as Indonesian `"Roberts asked"`) are left untouched without affecting real short foreign phrases.
