# Polyglot Page Translator v0.4.5

Simple release notes for AMO and GitHub (`v0.4.5`).

## What's New in Version 0.4.5

- Code & HTML comment exclusion fixes:
  - Stopped collecting and rendering hidden HTML comment nodes (`<!-- ... -->`) and other non-visible DOM nodes (e.g., processing instructions) as visible translated text.
  - Added the same node-type guard when materializing wrapped inline runs.
  - Expanded code/markup filters to skip HTML/XML comments and raw tags, CSS rule blocks, common JS/TS/Python/SQL snippets (`import ... from`, `export default`, `def fn(`, `SELECT ... FROM`, `document.querySelector`, `console.log`/`warn`/`error`), and multi-statement inline code blocks.
