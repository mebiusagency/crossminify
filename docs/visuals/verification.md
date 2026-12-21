# Visual documentation verification

The public entry point is the root README. This file records how to reproduce and verify its examples and figures.

## Verify the examples and assets

Run `node docs/visuals/examples.cjs` from the repository root with the dependencies installed. The fixture uses a temporary folder, generated source files and a small PNG. It checks both engine entry points and verifies that the sources still contain their original bytes after export.

The 1,300-pixel-wide PNGs used by the README are in `media/readme/v1/`. Review them at desktop and mobile widths when changing the README.

The earlier SVG renderer and PNG exporters remain available for the samples in `media/readme/`. Those scripts generate the seven editable SVGs in `src/` and write outside the approved `v1/` subfolder. Set `CROSSMINIFY_DOC_CHROMIUM` to use an installed Chromium binary for the earlier exporter.

## Verified fixture outputs

| Check | Result |
| --- | --- |
| Single-file output | HTML retains its double text space. PHP retains its string bytes. Local JavaScript names and compile-time development branches change independently. JSON keeps the exact integer and original key order. SVG retains the original drawing commands. |
| Project optimization | Advanced CSS merges adjacent rules with the same selector. Optional SVG compaction produces M0 0H12V8Z. |
| Cross-file identifiers | product-card becomes m0 in HTML markup, PHP template markup, CSS and JavaScript. The public contact anchor stays. An unresolved selector prevents the illustrated class rewrite. |
| File renaming and stability | Two Original builds in different project roots with different PNG contents at assets/banner.png both export assets/xz1q.png and update the HTML, CSS and JavaScript references. Moving the input to media/banner.png changes the output to media/8xk3.png. Each export retains the bytes of its own input image. Compact produces vv58/xz1q.png and Flat produces xz1q.png in the layout fixture. Occupying the four-character filename extends it to xz1qg.png. |
| Directory-only comparison | The recognized group keeps scene.bin in downloads/scene.bin, 6lt1/scene.bin and scene.bin across Original, Compact and Flat. The Keep paths rule protects brand/logo.png in every export. |
| Inventory and exclusions | A referenced binary with a synthetic extension is copied byte-for-byte under its new name. Unreferenced text is included. The fixture also exercises Preserve files, Skip minification, Keep paths and Omit. |
| Fidelity | The source and export share the exact OKLCH expression and JSON integer. The PNG has SHA-256 5e3d382db4dd83d59aa5742793ad6b7903409e865c83bcbc54835049f043bc15 before and after the move. |
| Private report | The Compact fixture records one changed path with both a rename and a move. Exported web text goes from 382 to 341 bytes, or 10.7% less. The whole export goes from 542 to 501 bytes, or 7.6% less. These figures are uncompressed. |
| Anonymized website validation | The README's five-line build summary is generated from a locally measured Flat-layout website validation report using the V1 engine: 46.5% web-text reduction, 269 identifiers obfuscated, 49 changed paths and 52 exported files. Only aggregate counts and format percentages are shown; the original project and private report are not published. This is an example, not a performance guarantee or a public reproducible benchmark. |
| Settings | The manifest declares 36 visible controls and five hidden compatibility keys. The README documents both. |

## Publication surfaces

GitHub resolves the PNG paths relative to the README on the displayed revision. The CI package command rewrites the Markdown image URLs to HTTPS URLs on the packaged commit. VS Code Details and Marketplace use that packaged Markdown. The image assets and generation scripts stay in the repository. The installed README retains its text when remote images are unavailable.

The native VS Code check opens the installed extension's Details tab, checks every figure in order and waits for each to decode. The sections that contain these figures are visible without opening a disclosure. CI records individual native captures on Windows (light) and Linux (dark). Marketplace rendering can be checked live after an approved publication.

- [GitHub README and relative image paths](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-readmes#relative-links-and-image-paths-in-markdown-files)
- [VS Code Marketplace image rules](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)
- [VS Code extension manifest and Marketplace presentation](https://code.visualstudio.com/api/references/extension-manifest#marketplace-presentation-tips)
