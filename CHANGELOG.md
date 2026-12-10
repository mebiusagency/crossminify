# Changelog

## 0.4.0 — development candidate

- Replaced project-specific fingerprints with a generic, conservative identifier engine and optional declarative project contracts.
- Added source-offset markup handling, supported inline scripts/styles, ARIA references, private data attributes, dictionaries, font families and SVG IDs.
- Added opt-in internal filename renaming with reference resolution and skip diagnostics.
- Preserved the separate production build, private report, Nu-Minify integration, source-map rejection and CSS URL verification.
- Restricted potentially unsafe top-level mangling and alias regeneration by default.
- Added automated regression tests and a gated CI/CD workflow.

This candidate is not yet a public release. The previous internal version remains the reference for the originally audited project.
