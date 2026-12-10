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

User settings have been supplied and reviewed in the development conversation. Project-specific overrides, if any, remain unverified. License, final HTML engine/version selection, and optional file-level command parity remain open. No publication or change to main.

## Configuration audit — migration requirements (2026-12-10)

Do not store the original personal VS Code configuration. Retain the following generalized requirements:

- CSS: provide a conservative default and an opt-in level-2 optimization profile. Preserve zero units and numerical precision; do not remove apparently unused at-rules. Regression-test modern color syntax in border shorthands and preserve relative URL graphs. Retain the existing no-rebase/no-import-inlining invariant for project builds, including inline styles. Avoid network fetches.
- JavaScript: support multi-pass compression, reduction/collapse of variables, and configurable development constants. Do not define project-specific constants globally by default. Keep unsafe optimizations disabled, console calls intact and property mangling off unless explicitly enabled and cross-file consistency is established. Global names in classic scripts must remain stable by default. Normalize legacy quote-style strings to Terser's numeric format and prefer modern format options; force inline-script escaping when embedding in markup. Verify modern JavaScript syntax in both external and embedded scripts.
- HTML/PHP: preserve significant whitespace and PHP source blocks; do not remove empty elements or optional tags by default. Verify comment/license preservation policy, attribute semantics, inline scripts/styles and rendered PHP. Unknown templates require conservative handling.
- HTML engine candidates: evaluate patched html-minifier >=5.0.1 and html-minifier-next >=9.1.2 against the current baseline. These are minimum versions addressing GHSA-9wmg-23wv-h297, not a blanket security guarantee. Also cover escaped JSON script content (GHSA-34rq-ghfm-r98r). Do not select solely on size or latest version; check registry metadata, supported Node/VS Code runtime, license, production audit and behavior tests. HTML engines must delegate inline CSS/JS minification to the selected locked engines, not silently use older embedded engines.
- Native settings: expose common booleans, enums, numbers and editable string arrays individually, with resource scope for project overrides. Advanced engine configuration is optional. Exclude from transformation and omit from build must remain distinct. Preserve referenced resources and identifier consistency across excluded files. Validate glob patterns and avoid unsafe defaults.
- Migration/import is explicit, one-time and transparent; never depend on the presence of Nu-Minify after migration. Report ignored or overridden options. Keep the existing green branch as the benchmark.
- Verify with generic synthetic regression fixtures, then private real-site comparison. Compare output sizes (raw and gzip), DOM and computed styles, executable behavior and resource graph. A size increase from a safety guard is not silently accepted.

References:
- https://terser.org/docs/options/
- https://github.com/clean-css/clean-css
- https://github.com/advisories/GHSA-9wmg-23wv-h297
- https://github.com/advisories/GHSA-34rq-ghfm-r98r

## First implementation candidate (0.5.0)

Standalone engines are wired directly into the extension. HTML Minifier Next 9.1.3 is a candidate subject to runtime and security validation. Minimum VS Code version raised to 1.101 for its Node 22 runtime. Common settings use native visual controls; advanced options are JSON objects. English only, no long dashes in user-facing text. Matching preserved files conservatively suspend cross-file renaming for the entire build; finer dependency-aware exclusions are future work. Only previously supported file types are exposed. The old branch remains unchanged. Publishing deliberately blocked until platform packaging is verified, especially native optional modules. No claim of parity until CI and manual comparison are complete.

## Guided visual settings

Select only controls justified by real user needs. Visual descriptions explain what changes, a short before/after example where useful, and any material risk. All product copy is English, with no long dashes. Profile defaults are the starting point; per-language visual choices override them; advanced JSON options override visual choices, subject to project integrity guards. The first additional controls cover CSS rule optimization, JS compression depth, local JS mangling, console removal, HTML comments and optional attribute quotes. Leave top-level/property mangling in advanced options until cross-file consistency is separately validated. Do not expose obsolete engine options or turn known bug workarounds into required user settings. No private settings file is stored.
