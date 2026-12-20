# Visual documentation verification

The public entry point is the root README. This file records how to reproduce and verify its examples and figures.

## Reproduce the examples and figures

Run the following from the repository root with the dependencies installed. The fixture uses a temporary folder, generated source files and a small PNG. It checks both engine entry points and verifies that the sources still contain their original bytes after export.

```sh
node docs/visuals/examples.cjs
node docs/visuals/render.cjs
npx playwright install chromium
node docs/visuals/export-png.cjs
```

The renderer regenerates the seven editable SVGs in this directory's src folder. Install Chromium with Playwright, then export the PNGs at 2× scale to media/readme. The PNG exporter checks text against the canvas margins. It uses Inter and Liberation Mono when available, with Segoe UI and Consolas as fallbacks. Set `CROSSMINIFY_DOC_CHROMIUM` to use an installed Chromium binary.

Review each export at 840 and roughly 400 CSS pixels when changing typography or layout.

## Verified fixture outputs

| Check | Result |
| --- | --- |
| Single-file output | HTML retains its double text space. PHP retains its string bytes. Local JavaScript names and compile-time development branches change independently. JSON keeps the exact integer and original key order. SVG retains the original drawing commands. |
| Project optimization | Advanced CSS merges adjacent rules with the same selector. Optional SVG compaction produces M0 0H12V8Z. |
| Cross-file identifiers | product-card becomes m0 in HTML, CSS and JavaScript. The public contact anchor stays. An unresolved selector prevents the illustrated class rewrite. |
| File paths | Original produces assets/xz1q.png, Compact produces vv58/xz1q.png and Flat produces xz1q.png. All three builds update the image reference. Occupying the four-character filename extends it to xz1qg.png. |
| Inventory and exclusions | A referenced binary with a synthetic extension is copied byte-for-byte under its new name. Unreferenced text is included. The fixture also exercises Preserve files, Skip minification, Keep paths and Omit. |
| Fidelity | The source and export share the exact OKLCH expression and JSON integer. The PNG has SHA-256 5e3d382db4dd83d59aa5742793ad6b7903409e865c83bcbc54835049f043bc15 before and after the move. |
| Private report | The Compact fixture records one changed path with both a rename and a move. Exported web text goes from 382 to 341 bytes, or 10.7% less. The whole export goes from 542 to 501 bytes, or 7.6% less. These figures are uncompressed. |
| Settings | The manifest declares 36 visible controls and five hidden compatibility keys. The README documents both. |

## Publication surfaces

GitHub resolves the PNG paths relative to the README on the displayed revision. The CI package command rewrites the Markdown image URLs to HTTPS URLs on the packaged commit. VS Code Details and Marketplace use that packaged Markdown. The seven PNGs, SVGs and generation scripts stay in the repository. The installed README retains its text when remote images are unavailable.

The native VS Code check opens the extension's Details tab from the installed VSIX checks that the image galleries start collapsed and open from their summaries, then waits for each of the seven images to decode. CI records individual native captures on Windows (light) and Linux (dark). Marketplace rendering can be checked live after an approved publication.

- [GitHub README and relative image paths](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-readmes#relative-links-and-image-paths-in-markdown-files)
- [VS Code Marketplace image rules](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)
- [VS Code extension manifest and Marketplace presentation](https://code.visualstudio.com/api/references/extension-manifest#marketplace-presentation-tips)
