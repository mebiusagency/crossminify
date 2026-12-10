# CrossMinify

**Cross-file mangling & project-wide minification for Visual Studio Code.**  
Developed by [MEBIUS Agency](https://mebius.cc).

CrossMinify creates a separate production build of a static or PHP website. It synchronizes supported identifiers across project files, then minifies files using its own embedded engines. Your original files remain untouched.

## Features

- Cross-file renaming of supported HTML/CSS classes, IDs, CSS custom properties and keyframe names.
- Synchronization of recognized DOM selectors, ARIA references and inline JavaScript/CSS.
- Optional, explicitly declared private data attributes, font families, JSON keys, PHP dictionary lookups and asset filenames.
- Conservative fallback: unresolved, public or ambiguous references are preserved and reported.
- Minification using embedded Clean-CSS, Terser and HTML Minifier Next engines.
- Separate output directory and private JSON report; no browser-side decoder or obfuscation runtime.

## Getting started

1. Install CrossMinify. No other extension is required.
2. Open a trusted local folder containing only the website's deployment sources. Save all open changes.
3. Run **CrossMinify: Obfuscate & Minify Project** from the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`).
4. Review the report and test the generated site before deploying it.

The generated directory is a sibling of the source directory. The report (`*.report.json`) is written next to it, **not inside it**. Never publish the report: it contains the identifier and filename mapping.

## Configuration

Project Layout defaults to Original. Compact and Flat currently relocate explicitly selected private media, stylesheets and explicit ES modules (.mjs) with resolved references. Other text files and unresolved dynamic paths are preserved.

JSON minification removes whitespace without reserializing values. The extension never executes the user's project.

Start with the Balanced profile. Each visual setting explains its purpose, includes a short example where useful, and identifies important risks. Language-specific settings can follow the profile or override it. Advanced JSON engine options take precedence over the visual options, except for integrity constraints. Local JavaScript mangling is distinct from cross-file identifier renaming. Disabling one does not disable the other.

Open VS Code Settings and search for `@ext:mebiusagency.crossminify`. Choose a profile, enable or disable minification by language, configure identifier and file renaming, and add preservation patterns. Advanced engine options are available in `crossminify.advanced.css`, `crossminify.advanced.javascript` and `crossminify.advanced.html`. Matching supported files are copied unchanged; cross-file renaming is conservatively disabled for that build. CSS URL rebasing and import inlining are disabled to preserve paths; source maps are rejected. By default, top-level and property mangling are restricted to avoid breaking shared globals in classic scripts. Existing `.min` copies are regenerated only when explicitly enabled.

Additional compatibility contracts are under `crossminify.options` in workspace settings. Start with defaults. The options below are explicit contracts about your project; enable them only after auditing how names are consumed.

| Option | Default | Purpose |
| --- | --- | --- |
| `keepIdentifiers` | `[]` | Preserve explicitly public/external names. |
| `renamePublicIds` | `false` | Allow renaming semantic/public anchor IDs and standalone SVG IDs when references can be rewritten. External links cannot be discovered. |
| `assumeClosedWorld` | `false` | Declare that excluded templates, opaque PHP and inline attributes do not introduce hidden references. This is not a general safety guarantee. |
| `privateDataAttributes` | `[]` | Attribute names such as `data-action`, including recognized `dataset` and selector access. |
| `privateFontFamilies` | `[]` | Private font families in recognized CSS and `document.fonts.load` contexts. |
| `privateJsonKeys`, `privateJsonFiles` | `[]` | Selected top-level keys and root-relative JSON files. Values are not reserialized. |
| `privateJsonBindings`, `privatePhpJsonBindings` | `[]` | Dedicated JS identifiers and PHP variables for those dictionaries; static property/key lookups only. Names must refer exclusively to the declared dictionary. |
| `jsonKeyAttributes` | `[]` | Attributes whose values are dictionary keys; supports recognized `dataset` lookup. |
| `idValueAttributes` | `[]` | Attributes whose values refer to IDs. |
| `privateIdBindings`, `privateIdKeyObjects` | `[]` | Audited JS bindings containing IDs and object literals keyed by IDs. |
| `trustedSelectorBindings` | `[]` | Audited JS identifiers whose dynamic selector values already follow rewritten markup. |
| `privateAssets` | `[]` | Explicit root-relative internal files eligible for renaming. |
| `assetUrlAttributes` | `[]` | Additional attributes containing simple static asset URLs or srcsets. |
| `regenerateMinAliases` | `false` | Regenerate matching `.min` files from their original counterparts. |
| `allowTopLevelMangle` | `false` | Forward potentially unsafe top-level/property mangling settings unchanged. |

Example for a small static project:

```json
{
  "crossminify.obfuscation.fileRenaming": true,
  "crossminify.options": {
    "keepIdentifiers": ["contact"],
    "privateDataAttributes": ["data-action"],
    "privateAssets": ["assets/banner.svg", "styles/theme.css"]
  }
}
```

### Filename renaming

This feature is opt-in. Files keep their directory and extension; CrossMinify rewrites recognized HTML attributes, simple `srcset` entries, CSS URLs/imports, relative JS module imports and `new URL(..., import.meta.url)` references. It preserves query strings and fragments. Public routes, compressed sidecars, hidden files, paired `.min` assets and unresolved paths are not renamed. Dynamic paths, external references, service workers, server routes and custom loaders require an explicit audit. A file with an unresolved reference is kept rather than guessed. The selected asset list is a declaration that no external consumers depend on those names.

## Scope and limitations

CrossMinify is designed for local, UTF-8 static sites and simple PHP templates, not an arbitrary application bundler. It is not a full HTML or PHP compiler. It cannot prove the behavior of arbitrary dynamic code, external libraries, templates, reflection, generated selectors or server routing. It intentionally retains identifiers when it cannot establish a supported rewrite. Excluded files and opaque inputs are reported; use a deployment-only folder and inspect the report. Unknown file types and development files are not copied automatically. Local Subresource Integrity hashes must be regenerated separately after minification.

Obfuscation makes code harder to read; it is **not encryption or protection for secrets**. Do not rely on it to conceal credentials or proprietary server-side logic. There is no added runtime decoder, but normal browser behavior still requires validation.

The extension ships its own minification engines. VS Code 1.101 or later is required; platform compatibility is subject to the release validation matrix. VS Code Desktop and trusted local folders only; remote/web workspaces are not supported.

## Development

For development, tests and packaging, see [CONTRIBUTING.md](https://github.com/mebiusagency/crossminify/blob/main/CONTRIBUTING.md). No separate Node.js or npm installation is required to use the installed extension.

## License

Private development candidate. Distribution license pending approval. Do not redistribute until the release is approved.

Nested JSON keys can be enabled in advanced options with `privateNestedJsonKeys: true`, together with explicit `privateJsonKeys`, `privateJsonFiles` and `privateJsonBindings`. This initial mode recognizes static JavaScript property chains and array indices. Unresolved keys, mutation and object escape prevent renaming. PHP and dynamic HTML attribute bindings are not supported in nested mode.

File Renaming Scope can be Selected or Referenced. Referenced is an explicit declaration that supported internal asset URLs may be renamed, subject to static reference checks. The default remains Selected, and file renaming itself is disabled by default.

SVG minification is opt-in and currently compacts XML attribute formatting only. It checks equivalent XML parser events and preserves text, geometry, attribute values, IDs and comments. Unsupported SVG is reported. This pass is separate from cross-file SVG identifier mangling.

Advanced Compact layout can move an explicitly declared private leaf directory family (`privateDirectoryFamilies`). This supports recognized absolute `fetch` paths with a dynamic basename and fixed extension, preserving the original basenames and moving all files together. The declaration requires that every dynamic suffix stays within the directory and that no external consumers rely on it. Unknown references, server configuration, unsupported directory contents and excluded files block this operation.

Exclusions distinguish Preserve (copy unchanged), Skip Minification (cross-file rewrites still allowed), Keep Paths (retain file locations), and Omit (do not copy). Omission rejects recognized incoming static references. External or dynamic consumers cannot be exhaustively verified. Preserved text files still conservatively disable cross-file renaming; preserved binary files do not.
