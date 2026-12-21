# Project transformation roadmap

## Goal

CrossMinify is a standalone website production transformer. Optimize the entire project while preserving observable behavior, deployment contracts and original sources. Obfuscation is not encryption or access control. Prefer automatic supported transformations with concise native settings; avoid exposing every library switch.

## Priority 0: baseline and quality

- Retain the validated standalone candidate and fix or rerun incomplete CI. Verify installed VSIX on each OS, lock dependencies, test independent projects and the private reference without committing its source.
- Add modern CSS regression fixtures: multiline custom properties, nested calc/min/max/clamp, modern color shorthands, token-sensitive whitespace, computed styles at multiple viewport widths. Compare Clean-CSS, Lightning CSS and other maintained candidates on correctness, raw/gzip/Brotli size, runtime and platform packaging. Never strip whitespace using a blanket regex.
- Verify embedded and external scripts/styles use equivalent engine policies. Check source immutability, PHP lint/output, JSON precision and resource integrity.

## Priority 1: a project dependency graph

Represent files, directories, declarations, scoped symbols, JSON paths and URL references as typed nodes and edges. Record reference context, base resolution rules, known consumers and unresolved expressions. Distinguish public routes, APIs, external consumers, browser/DOM builtins, storage keys, service workers, server configs and deployment metadata from private implementation names.

- Expand JSON minification without reserializing numbers through JS floating-point conversion; preserve values, duplicate key semantics and escapes. Rename nested keys only when all relevant consumers can be synchronized. Keep external schema and persisted keys stable.
- Extend coordinated JS property mangling using Terser nameCache plus proof of eligible properties. A shared cache does not prove that property names are private. Avoid dropping globals that another script uses.
- Support static HTML/CSS/JS/JSON/SVG resource references first, preserving query/hash, URL encoding, case and path base semantics. Extend safe automatic file-name eligibility. Retain reserved names and entry points.

## Priority 2: dynamic path families and directory renaming

Analyze immutable constants, template literals, concatenation, simple string operations, finite lookup tables and bounded branches without executing project code. Track lexical scopes, writes and dataflow. Recognize families of files constructed from a stable prefix and a runtime suffix. Rename the directory or shared filename component without changing the suffix when possible. Rename individual files only if every possible reference is accounted for, or via a deliberately chosen mapping with measured overhead. Do not silently add runtime machinery.

Example (synthetic): fetch('/media/tiles/' + imageId + '.bin') can become fetch('/a/b/' + imageId + '.bin') if the directory mapping is complete and no other consumers depend on the old directory. Individual basename renaming requires an additional proof or mapping.

Move directories only after all reference kinds can be rewritten or explicitly preserved. Recalculate relative references from the new location of the referring file to the new target, respecting CSS URL bases, ES module imports, document-relative fetch, PHP filesystem paths and server routing. Detect collisions, compressed sidecars and directory-index semantics.

## Priority 3: optional advanced layout

Flatten private assets or directories only if the graph can prove that moving them preserves their behavior. Preserve entry pages, public routes, server configuration scope, .well-known paths and other externally contracted resources. Flattening is an optional organization and obfuscation choice, not a performance promise. Original remains the default. Keep extensions and MIME behavior unless explicitly validated.

## Validation

The extension performs static analysis exclusively and never executes the user's site. Development CI may use browser/PHP execution on synthetic trusted fixtures to compare rendered DOM, computed styles, interactions, network requests and failures; cover multiple viewports and supported input cases. Runtime coverage is evidence, not proof of arbitrary behavior. Unknown references must be reported and affected names preserved or the build blocked. Do not execute arbitrary user project code by default. Keep original-to-output maps outside deployable output.

## Settings

Suggested future controls: Minification (HTML/PHP/CSS/JS/JSON/SVG), Obfuscation (identifiers, private JSON keys, JS properties), File and Folder Renaming, Layout (Original, Compact or Flat), Exclusions (preserve, do not rename, omit). Keep advanced contracts in JSON; explain purpose, example and risks in English. No long dashes in UI. Do not expose unfinished features as working.

This roadmap records research priorities, not implementation commitments or claims of complete static analysis. No source changes in this commit.

## Implementation increment

JSON whitespace minification preserves original number and string tokens. Static string expressions can resolve literal concatenations and template literals without executing JavaScript. Full directory relocation, dynamic suffix families, scope-aware bindings and nested JSON key mangling remain future work. No runtime mapping or project execution is introduced.

Initial optional Compact/Flat layout implementation relocates explicitly selected eligible leaf media with recognized references only. Original remains the default. Local server configuration, unsupported inline attribute paths and ambiguous dependencies block relocation. Moving source files and dynamic filename families still requires a separate dependency analysis pass.

## Modern CSS research fixture

The development-only CSS comparison measures Clean-CSS Balanced, Clean-CSS Advanced and Lightning CSS 1.33.0 against original nested math custom properties, modern border colors, numerical precision, and color-mix. Reports raw/gzip/Brotli sizes, multiline custom properties and computed values at three viewport widths. No browser is included in the extension and no user site is executed. Do not select the replacement engine before reviewing the results. References: https://lightningcss.dev/docs.html and https://www.w3.org/TR/css-values-4/.

A further bounded static pass resolves single-use local const path bindings, including earlier direct const string components in the same function body. It rewrites the initializer rather than adding runtime code. Global/shared/mutable/unknown/eval-observable bindings remain unresolved. Arbitrary suffix families and directory graph relocation are not yet implemented.

## First measured CSS comparison

CI run 48653025127, Linux job 149533237733: original 492 raw / 297 gzip / 254 Brotli bytes, 23 newlines; Clean-CSS Balanced and Advanced both 433 / 280 / 241, 7 newlines, computed values matched at all three tested viewports. Lightning CSS 1.33.0 produced 386 / 263 / 217, zero newlines, but rounded a custom length and changed the computed color slightly. Exact computed-value equality failed for the candidate. Keep Clean-CSS as the production engine; implement and validate a narrow token-aware math whitespace pass. The pass is limited to multiline numeric calc/min/max/clamp custom properties; unknown functions, comments, strings and escapes are preserved. No engine switch based on one fixture.

Next increment: record typed resource dependency edges during asset analysis, including unchanged targets and original reference context. These edges are observations of supported references, not an exhaustive dependency graph. This prepares relocation of reference-bearing text files without changing current relocation eligibility.

Support relocation of selected stylesheets in Compact/Flat, rebasing outgoing supported CSS references to both moved and unchanged assets and imports. Unsupported relative URLs and coupled partial plans conservatively block relocation. Private build report includes observed resource dependency edges. Scripts, PHP and other text types remain subject to a separate relocation analysis.

Extend guarded relocation to explicitly selected .mjs files. Static imports and import.meta.url resource constructors are rebased, while observable module location, bare/unknown module specifiers and known location-dependent constructs prevent relocation. Classic scripts and PHP remain in place until their distinct execution and document contexts are analyzed.

Resolve bounded conditional path alternatives without evaluating their condition. Keep unknown branches intact. Preserve explicit relative module specifier syntax after relocation and avoid relocation when import-map scopes may affect resolution. Arbitrary computed suffix families remain open.

First nested JSON key implementation: opt-in explicitly declared private key names, files and JS dictionary roots. Static property chains and array indices are supported; unknown paths, escaping containers, mutation, PHP bindings and dynamic attributes block the nested transformation. Preserve raw number/string tokens. Escaped JSON tokens are included in residual and collision checks. General automatic dictionary inference is still a research task.

Optional Referenced file-renaming scope discovers supported asset candidates without requiring a manually entered filename list. It remains opt-in, preserves unresolved and unreferenced paths, and is blocked by external scripts and local server configuration. Selected remains the default scope.

Standalone SVG minification starts with XML attribute formatting only, independently of ID mangling. Saxes 6.0.0 validates well-formedness and equivalent XML event streams; DTDs and unsupported XML are preserved. No geometry rounding, metadata stripping or aggressive SVG optimizer is enabled by default.

Implement an explicit private directory family contract for Compact layout: move complete leaf media directories atomically while preserving basenames. Recognize direct absolute fetch concatenation with fixed prefix/extension, and the same expression in a single-use local initializer. Template literals are also recognized. Dynamic suffix domain is a user contract, not inferred universally. Reject unknown consumers, unsupported/nested contents, excluded files and server config. General prefix dataflow and Flat families remain open.

Implement four distinct native exclusion controls: preserve unchanged, skip minification, keep paths, and omit from output. Omission checks recognized resource edges before output, rejects known references, and reports limits of static coverage. Preserved binaries no longer disable unrelated cross-file renaming. Preserved text files retain the conservative global guard. Directory family plans reject omitted and preserved members; server configuration checks include excluded paths.

Independent static verification rescans planned output at virtual destination paths before writing files. Every recognized original static dependency pair must still exist at its mapped source and target; otherwise the relocation is rolled back. This is coverage-limited to supported reference types, not proof of arbitrary project behavior. Default builds record recognized dependencies even without a rename request where analysis is available.

CI packages and tests installed VSIX separately on each supported runner OS/architecture, rather than assuming Linux-packaged optional native dependencies work everywhere. Publish remains blocked. Release support must distinguish architectures that were actually tested.

Commit exact package-lock.json from Linux CI job 149556804949 (SHA-256 b8acb2bf3f6700d4516f8c5619bf75bcc16d613c6da50f6de79c2984903a3481). All dependency resolutions are pinned and future CI uses npm ci. Platform package validation remains separate.

Add combined real-engine regression fixtures for Compact and Flat with stylesheet imports, module imports, binary resources and static dependency reports, plus a separate dynamic directory family build with byte-for-byte binary preservation. These exercise the full export pipeline in addition to focused parser tests.

Reference-site suite now contains three synthetic source trees under tests/fixtures. It extends focused unit fixtures with complete HTML, module/data, and PHP websites. Static export runs on every integration campaign; Chromium and PHP behavior checks are development-only. User-site beta tests remain required.

Add guided asset-category path controls. Users can preserve original image, font, video, audio, binary, code or data filenames independently, without disabling minification or the entire rename operation. Directory families remain atomic and respect category exclusions. No media codecs or runtime execution are added.

## 0.6.0 first shared analysis increment

Introduce analysis.cjs and flow.cjs as a common project evidence pass, consumed by the existing build, identifier and asset transformations. Inventory files, directories, JSON dictionaries and recognized PHP resource reads. Model bounded JS lexical bindings, finite string domains, DOM lookup and dataset consumers, and supported URL derivations. Inferred dictionary contracts are applied only in the absence of an explicit dictionary configuration. Protect recognized dynamic targets; do not generate a decoder or run the project. Retain the previous transformation engines and integrity checks.

Scope is intentionally limited to recognized PHP syntax and a single analyzed page/script for the richer JavaScript flow. Incomplete inputs, unsupported syntax and unknown consumers retain conservative fallback. Preserve semantic anchors and dynamic resource families for now. Extend the shared representation to multiple documents, modules, nested data, scoped symbol identities and directory/filename-family transformations in later increments. New tests include a separate synthetic project, unknown dynamic input, escaping dictionaries, preserved media dependencies, PHP rendering and browser behavior. Actual CI and private reference validation remain release gates. Do not add a required manual configuration for supported patterns.

## V1 foundation

Baseline: 0.6.0, commit 2ce14df6f4e0d30d5f5cb7e2ce318d17cebb8d7d. Keep that branch intact. Stage dependency changes independently from semantic transformations so regressions have attributable causes. The 0.6.1 Terser increment uses the existing locked 5.51.4 package rather than introducing an unreviewed newer package. Local comparison of the two installed engine versions on the private reference produced byte-identical exported files and identical mappings. Full multiplatform CI is required independently of that comparison.

Qualify candidates in a separate research workflow with no private files and no production dependency changes. Use Node 22.15.1, the runtime observed in the minimum supported VS Code 1.101.0 host. Resolve stable registry tags to exact versions, capture the resolution and generated lock, install without lifecycle scripts, and record audit results before running each candidate. Candidate groups are isolated so one incompatible dependency does not prevent other evaluations. Probe source locations, lossless token edits, scope identity, malformed input, CSS visitor coverage and SVG structure/geometry. These are initial capability probes, not complete adoption tests.

Decision order: consolidate Terser; qualify PHP, HTML, JS scope and JSON parsers; compare Lightning CSS visitor coverage against CSS Tree and existing PostCSS passes; qualify dependency-aware SVGO profiles with XML validation. Extend the shared project graph with scoped symbols, typed path expressions and public/private boundaries. Implement coupled file/directory and identifier transformations only after proving dependencies. Preserve existing settings semantics; any removal or replacement of advanced engine options requires a migration plan and approval.

V1 release gates: effective HTML/PHP/CSS/JS/JSON/SVG minification; private symbol and resource renaming for supported common patterns without manual contracts; coordinated Original/Compact/Flat layouts; dynamic dependencies scoped and transformed when provable; independent static and browser/PHP equivalence on multiple projects and viewports; unchanged original sources and binary payloads; clear limitations; platform package validation, dependency/security/license review, measured CPU/memory, and explicit release approval. A public or genuinely unresolved dependency preserved intentionally is not a failure. No universal equivalence claim.

### Initial qualification results (2026-12-11)

GitHub Actions runs 48805336889 (all four platform packages passed) and 48805336993 (candidate probes, artifact 16534606959). All six groups installed with engine-strict on Node 22.15.1 and passed their initial capability probes; these are not adoption guarantees. No high-severity audit blocker was reported by the qualification gates.

- JS: Acorn 8.19.2, ESLint Scope 9.1.2 and Terser 5.51.4 passed lexical shadowing, eval/with and modern syntax probes. Acorn 8.19.2 was published on the evaluation date; full regression validation is still required.
- HTML: parse5 8.1.1 passed source offsets, duplicate attribute diagnostics and embedded SVG probes. Registry metadata marks html-minifier-next 9.1.4 deprecated because development continues under html-minifier. Investigate the successor before migrating the production package.
- PHP: php-parser 3.7.0 parsed mixed markup, match, dictionary accesses and source ranges, and rejected the malformed fixture.
- JSON: jsonc-parser 3.3.1 retained duplicate property nodes, raw numeric spans, escaped keys and nested paths and rejected non-strict JSON in the probe. First production migration in 0.6.2 replaces key-token discovery, not the existing eligibility rules.
- CSS: Lightning CSS 1.33.0 and CSS Tree 3.2.1 expose the tested syntax and visitor capabilities. On a synthetic 228-byte stylesheet, Lightning CSS produced 186 bytes, Clean-CSS 203. Both differed from original computed style strings at three viewports (Lightning CSS changed color representation/precision; Clean-CSS changed computed border color on this test configuration). The research Clean-CSS settings were not the complete production profile. Do not select or reject a production replacement on this fixture alone.
- SVG: SVGO 4.1.0 targeted path optimization reduced a 230-byte fixture to 214 bytes, preserving IDs and fragment references; pixels were identical at 32, 128 and 512 px. Saxes 6.0.0 rejected undeclared namespaces. Broader geometry and interaction tests are required before promotion.

Next: validate the new JSON adapter in full CI; qualify the HTML minifier successor and AST-based PHP/JS integrations without removing existing safeguards. Keep 0.6.1 as a separately validated revision.

### Exact color fidelity gate (0.6.3)

Clean-CSS 5.3.3 converted a non-integer HSL channel to an 8-bit hex approximation. The new shared CSS adapter disables color conversion and numeric rounding and compares recognized color-sensitive value tokens in their ordered rule and at-rule contexts. A nonstructural optimization may restore an exact source declaration only with matching ordered identities; a structural mismatch triggers reduced optimization, then formatting-only preservation. Both stylesheet and embedded CSS paths use the same policy. Existing URL checks remain active. Keep Lightning CSS in research until its automatic color evaluation and precision changes can be prevented and equivalent transformations demonstrated. Extend the same lossless policy to future SVG optimization; high float precision is not a proof of exact geometry. The synthetic and private reference checks are evidence for their tested contexts only, not universal rendering equivalence.

Clean-CSS also truncated fractional milliseconds in its time-unit optimizer with rounding disabled. The shared CSS adapter now disables time-unit rewriting and removal of typed zeros, including with advanced overrides. The regression exercises both external and embedded CSS.

Run `node scripts/benchmark-build.cjs PROJECT [CHECKOUT] [SETTINGS_JSON]` with the same Node version, input and settings for each checkout. The development harness reports cold and median warm wall/CPU times, process peak RSS and per-format raw/Gzip/Brotli sizes. It compares export paths and SHA-256 across runs and verifies non-web-text bytes. Use separate invocations for each revision. Keep private settings, measurements and build contents out of Git.

### HTML engine migration

HTML Minifier 5.5.3 (MIT, Node >=22.13) replaces the deprecated HTML Minifier Next 9.1.3. Qualified the exact package on Node 22.15.1 using existing integration, Chromium and native PHP coverage. Existing advanced JSON settings are passed to the successor; templating regexes, significant whitespace in preformatted elements, protected comments and JSON script text have regression coverage. CrossMinify retains control of embedded CSS and JavaScript and disables upstream URL/SVG optimization and script/style merging. The production audit still reports moderate transitive CSS selector advisories through SVGO; the package migration does not resolve them.

The SVG follow-up reuses the Saxes 6.0.0 event stream for exact path discovery and removes the direct SVGO dependency. HTML Minifier still declares SVGO 4.1.0 for its optional SVG optimization. Pin that transitive package and its selector dependencies to CSS Select 7.0.0 and CSS What 8.1.0. A Node 22.15.1 install exercised stylesheet matching with these overrides. The subsequent production audit reported zero advisories. Reassess the overrides when SVGO updates its own dependency ranges.
