# CrossMinify

**Cross-file mangling & project-wide minification for Visual Studio Code.**  
Developed by [MEBIUS Agency](https://mebius.cc).

CrossMinify creates a separate production build of a static or PHP website. It synchronizes supported identifiers across project files, then reuses your installed **Nu-Minify** settings and minification engines. Your original files remain untouched.

## Features

- Cross-file renaming of supported HTML/CSS classes, IDs, CSS custom properties and keyframe names.
- Synchronization of recognized DOM selectors, ARIA references and inline JavaScript/CSS.
- Optional, explicitly declared private data attributes, font families, JSON keys, PHP dictionary lookups and asset filenames.
- Conservative fallback: unresolved, public or ambiguous references are preserved and reported.
- Minification using Nu-Minify's Clean-CSS, Terser and HTML-Minifier engines.
- Separate output directory and private JSON report; no browser-side decoder or obfuscation runtime.

## Getting started

1. Install [Nu-Minify](https://marketplace.visualstudio.com/items?itemName=emapco.nu-minify).
2. Open a trusted local folder containing only the website's deployment sources. Save all open changes.
3. Run **CrossMinify: Obfuscate & Minify Project** from the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`).
4. Review the report and test the generated site before deploying it.

The generated directory is a sibling of the source directory. The report (`*.report.json`) is written next to it, **not inside it**. Never publish the report: it contains the identifier and filename mapping.

## Configuration

CrossMinify reuses `minify.css`, `minify.js` and `minify.html` from Nu-Minify. CSS URL rebasing and import inlining are disabled to preserve paths; source maps are rejected. By default, top-level and property mangling are restricted to avoid breaking shared globals in classic scripts. Existing `.min` copies are regenerated only when explicitly enabled.

All additional options are under `crossminify.options` in workspace settings. Start with defaults. The options below are explicit contracts about your project; enable them only after auditing how names are consumed.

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

The extension loads minifier packages from the installed Nu-Minify extension. That is an integration with its installed implementation, not a stable public Nu-Minify API. Compatibility is tested against a specific version and may require updates when Nu-Minify changes. VS Code Desktop and trusted local folders only; remote/web workspaces are not supported.

## Development and verification

```sh
npm install
npm run test:unit
npm run test:integration
npm run package -- --skip-license
```

GitHub Actions runs unit tests and real-engine integration tests on Linux and Windows, Chromium behavior tests and a VS Code/Nu-Minify host smoke test on Linux, and produces a VSIX artifact. The publishing workflow is manual, requires a locked dependency tree, an approved license, the exact version, and explicit release approval.

## License

Private development candidate. Distribution license pending approval. Do not redistribute until the release is approved.
