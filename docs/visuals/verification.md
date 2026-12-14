# README illustration sources

Install the repository dependencies and Playwright's Chromium. Generate the editable SVG sources from synthetic projects run by the real engine and export their PNGs.

```sh
npm ci
npx playwright install chromium
node docs/visuals/render.cjs
node docs/visuals/export.cjs --export
```

The example suite checks standalone and project outputs, the JSON integer, the JavaScript declaration and call, CSS color, SVG geometry, reference edges, path signatures, binary SHA-256, collisions, exclusions and the count of 36 visible settings. The banner embeds the original icon bytes and exports at 1584 × 396 pixels for reuse as a profile cover. The illustrations use synthetic inputs.

`node docs/visuals/render.cjs --check` compares the editable sources with fresh engine outputs. The PNG exporter checks text bounds and overlaps. The README check decodes every image in the complete document at 390 and 920 CSS pixels in light and dark themes. Set `CROSSMINIFY_README_CAPTURES` to an output directory to keep the four previews.

GitHub resolves the relative PNG paths on the displayed revision. The CI package command rewrites the image paths to HTTPS URLs on the packaged commit. The installed VS Code Details tests decode the banner and all six illustrations and save captures. The Marketplace image rules are checked at packaging time.
