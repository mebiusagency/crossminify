# Autonomous engine migration

## Baseline

Preserve release-preparation commit c6c8b97edb268e1ea41a06ed0da60abf3d94ad32. CI run [48632640871](https://github.com/mebiusagency/crossminify/actions/runs/48632640871) passed Windows, macOS and Linux real-engine, Chromium and VS Code/Nu-Minify host tests, Linux PHP, production dependency audit and packaged VSIX smoke test. This is a technical baseline, not a public release or proof of arbitrary-site equivalence.

## Reference audit

Reviewed emapco/Nu-Minify 0.5.4 public package.json and extension.js (https://github.com/emapco/Nu-Minify), plus Marketplace documentation. Manifest exposes 89 leaf settings: 37 JS, 15 CSS, 36 HTML, 1 save behavior. This count includes old options, not 89 validated engine capabilities. The README mentions extension lists that the inspected manifest does not declare and the implementation uses fixed suffixes.

- Single-file JS/CSS/HTML minification, sibling .min copies; optional save refresh of existing copies.
- Directory JS/CSS combination; lexical filename order is not a generally safe dependency order.
- Terser 5.46.0, Clean-CSS 5.3.3, HTML-Minifier 4.0.0 baseline; Nu-Minify uses caret dependencies, so record actual runtime versions during comparison.
- Normalization includes numeric quote_style mapping, removal of obsolete UglifyJS settings, conversion of HTML regex strings, and forwarding inline CSS/JS options. Some Clean-CSS v3 options are obsolete in v5.
- HTML-Minifier 4.0.0 has a known ReDoS advisory: https://github.com/advisories/GHSA-pfq8-rq6v-vf5m . Do not ship it as a new production dependency without resolving the risk. Compare maintained alternatives, their security advisories, inline modern JS, PHP fragments, output equivalence and license.

## Scope

1. Preserve existing project-wide pipeline, source immutability, mangling, resource references, report separation and conservative skips.
2. Remove hard dependency on external VS Code extensions. Own locked production minifiers, use identical engines/settings in tests and shipped extension. First establish output parity; change engines independently when security or compatibility requires.
3. Audit the user's explicitly supplied minify.* user/workspace settings. Normalize supported options, report unsupported and unsafe options rather than silently ignoring them. Never commit private user settings or real client sources.
4. Native VS Code setting schema: individually declared booleans/enums/string lists for common settings, resource scope where appropriate, advanced raw engine options optional. Provide one-time opt-in migration from Nu-Minify; no runtime reliance. Keep defaults conservative and preserve modern CSS, including regression for border with modern color syntax and unchanged relative URLs.
5. Exclusions: distinguish copy untouched, no minify, no mangle, no file rename, omit from output. Analyze references in preserved files before transforming other files. Reject or clearly report unresolved dependencies. Do not silently drop referenced assets. Additional media-specific UI is a later scope item; no image/video re-encoding in this migration.
6. Standalone per-file .min and on-save refresh and directory merging are reference features to assess separately, not required for initial project-build migration. Do not automatically rewrite sources or concatenate scripts with unknown order.
7. Test clean VS Code profiles with no Nu-Minify installed, source and installed VSIX on Windows/macOS/Linux, browser/PHP equivalence, security audit including embedded minifier dependencies, reproducible lock, multiple independent fixtures, private baseline comparison and manual approval before publication.

## Open inputs

User's effective Nu-Minify settings and project overrides; license; HTML engine decision after audit; exact feature parity for optional file-level commands. No code migration, publication or change to main in this audit commit.
