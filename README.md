# CrossMinify

**Cross-file obfuscation & project-wide minification for VS Code.**

CrossMinify creates a separate production build of a local static or simple PHP website. It keeps supported names and resource references in sync as it transforms the project.

Developed by [MEBIUS Agency](https://mebius.cc) · VS Code extension ID: `mebiusagency.crossminify`

[Features](#-features) · [Getting started](#-getting-started) · [Technical documentation](#-technical-documentation) · [Support](#-support)

## ✨ Features

### Overview

![Two local workflows. Minify file writes a sibling .min file. Project builds analyze dependencies and write a separate production folder with a private report beside it.](media/readme/overview.png)

- **CrossMinify: Minify file** writes a sibling `.min` file for the selected file.
- **CrossMinify: Obfuscate & minify project** creates a separate production build and a private report.

Both commands preserve the original sources and use embedded engines.

### Minification

![Before and after examples for HTML, PHP, CSS, JavaScript, JSON and SVG. Separate examples show local JavaScript names and development code removal.](media/readme/minification.png)

Both commands support **HTML, PHP, CSS, JavaScript, JSON and SVG**.

- **Minify file** preserves HTML text spacing and SVG drawing commands.
- **Project builds** can merge CSS rules with advanced CSS optimization and compact drawing commands when SVG minification is enabled.

### Cross-file obfuscation

![The class product-card becomes m0 in HTML, CSS and JavaScript. A public contact anchor keeps its name, and a selector computed at runtime can prevent a rewrite.](media/readme/cross-file-obfuscation.png)

CrossMinify uses **cross-file identifier mangling** to obfuscate supported private identifiers. In the example, `product-card` becomes `m0` in the HTML class, the CSS selector and the JavaScript DOM selector.

### File renaming

![The engine derives xz1q from assets/banner.png, writes assets/xz1q.png and rewrites the recognized image reference. An occupied name can extend the signature to xz1qg.](media/readme/file-renaming.png)

**File renaming** is opt-in. The engine starts with a four-character signature based on the source path and checks it against the destination namespace.

**Rename binary** can include eligible formats identified by their bytes, including formats with opaque internal references.

### Directory restructuring

![The same xz1q.png file appears inside assets in Original, inside vv58 in Compact and at the root in Flat. public/badge.png keeps its path in all three.](media/readme/directory-restructuring.png)

Choose **Original**, **Compact** or **Flat** to control folder placement. Public paths, PHP entry points and location-sensitive resources can keep their paths.

Use **Keep paths** for URLs that must stay stable.

### High fidelity

![The before and after examples retain an OKLCH color, a large JSON number and an SVG outline. Both binary files have the same SHA-256 hash. Sources are preserved and processing is local.](media/readme/high-fidelity.png)

CrossMinify preserves authored precision and copies binary bytes unchanged. The fidelity checks cover supported syntax and recognized dependencies.

### Transparency & control

![Native Settings include four exclusion controls. The synthetic report shows 10.7 percent less web text and 7.6 percent less for the whole project, with mappings and rule outcomes. The report stays outside the deployable folder.](media/readme/transparency-control.png)

- **VS Code Settings** provides profiles and controls for individual features.
- **The private report** shows original and exported names, sizes, exclusions and why certain candidates were preserved.

<a name="getting-started"></a>

## 🚀 Getting started

1. **Install CrossMinify.** It runs independently of other extensions.
2. **Open a trusted local folder** containing your website's deployment sources and save your changes.
3. **Run CrossMinify: Obfuscate & minify project** from the command palette (`Ctrl+Shift+P` / `Cmd+Shift+P`).
4. **Review the report and test the generated site** before deploying.

Use **Open folder** for the export beside your source folder, or **Open report** for the private JSON report beside the export.

> **Before deploying.** Keep the report private. It contains original-to-output mappings. If the export contains `.crossminify-incomplete`, run a fresh build before deploying.

<a name="technical-documentation"></a>

## 📖 Technical documentation

**Usage** · [Commands](#minify-a-file) · [Supported transformations](#what-crossminify-does) · [Settings](#settings) · [Development code removal](#development-code-removal)

**Project builds** · [Automatic analysis](#automatic-project-analysis) · [Project layout](#project-layout) · [Exclusions](#exclusions) · [Advanced contracts](#advanced-contracts)

**Verification** · [Build report](#build-report) · [Compatibility](#scope-and-compatibility)

### Minify a file

Open a saved local file and run **CrossMinify: Minify file** from the command palette, the editor context menu or the file's Explorer menu.

| Command | Output | Scope |
| --- | --- | --- |
| Minify file | Sibling `.min` file | Content of the selected file. JavaScript local bindings may be mangled. |
| Obfuscate & minify project | Separate build directory and private report | Project minification, coordinated identifier mangling, and optional resource renaming and layout. |

**Minify file** supports HTML, PHP, CSS, JavaScript, JSON and SVG. It writes a file such as `style.min.css`, shows the size change and offers **Open file**.

- **Inputs.** Save edits first. Minify file rejects an existing destination, a `.min` input or a disabled language.
- **Source files.** The original file, its neighbors and resource paths stay intact. Subsequent project builds apply the normal `.min` rules, including the optional `regenerateMinAliases` contract.
- **Before substituting the file.** Review filename-sensitive code and test with the original dependencies. Compile constants apply only to the selected file, so keep their values consistent with the rest of the site.

### What CrossMinify does

| Feature | Behavior |
| --- | --- |
| HTML | Minify markup, with configurable comment and attribute-quote handling. |
| PHP | Minify HTML in complete PHP documents and compact PHP instruction whitespace when significant tokens are preserved. Recognized dictionary keys can be synchronized across files. |
| CSS | Compress styles, preserve relative URLs and exact recognized color expressions, including modern color spaces, custom properties and embedded CSS. |
| JavaScript | Compress with Terser, shorten local bindings, coordinate proven private globals across scripts and remove branches disabled by compile constants. |
| JSON | Remove whitespace without reserializing numbers, strings or keys. |
| SVG | Optional XML attribute formatting and exact path compaction, including horizontal and vertical segments and redundant number separators. |
| Cross-file identifiers | Synchronize supported classes, IDs, custom properties, keyframes, DOM selectors and ARIA references. Automatically infer supported dictionary relationships; optional private attributes, fonts and other keys support explicit compatibility contracts. |
| Resource paths | Optional file renaming and relocation with static reference rewriting and collision checks. |
| Media | Copy binary content byte-for-byte; optional path renaming. No media re-encoding. |

### Settings

Run **CrossMinify: Open settings** or search VS Code Settings for `@ext:mebiusagency.crossminify`.

#### Optimization profiles

Choose `safe`, `balanced` (recommended), or `advanced` under **Optimization**, or set `crossminify.profile` in JSON.

HTML, CSS and JavaScript options set to `profile` inherit that choice. Explicit language settings override the profile. Custom JSON engine options take precedence within project integrity constraints. Test the export with any profile.

#### Settings groups

| Group | What it controls |
| --- | --- |
| Minification | Enable or disable minification for HTML, PHP, CSS, JavaScript, JSON and SVG. |
| CSS, JavaScript, HTML | Set optimization levels and language options. |
| Obfuscation | Configure cross-file identifier mangling and preserved names. |
| Files & folders | Enable file renaming, select files or folders, include detected candidates and choose a layout. |
| Renaming | Choose which file types can be renamed or moved. **Rename binary** covers eligible resources such as `.bin`, `.dat`, `.mesh`, `.glb` and `.wasm`. |
| Exclusions | Preserve files, skip minification, keep paths or omit files. |
| Advanced | Set custom Clean-CSS, Terser and HTML Minifier options or declare static-analysis contracts. |

#### Which settings apply to each command?

- **Both commands** use the global profile, language switches and options, JavaScript controls and compatible custom JSON engine options.
- **Minify file** reports an error for a file matched by **Preserve files**, **Skip minification** or **Omit**. In a workspace, patterns match paths relative to the project folder. Outside a workspace, they match the filename.
- **Project builds** also use Obfuscation, Files & folders, Renaming, Keep paths and Advanced project contracts.

Minify file keeps HTML text spacing, compacts PHP tokens, preserves SVG drawing commands and skips CSS rule merging. It keeps global JavaScript names, module interfaces and object property names. **Show details** reports any skipped engine options that exceed this scope. Enable standalone SVG minification under **Minification › SVG**.

> **Minification and renaming are independent.** A project build can still rewrite references in files with minification disabled.

#### CSS and HTML behavior

- **Embedded styles and scripts.** Existing `crossminify.advanced.html` settings carry over from HTML Minifier Next. Embedded CSS and JavaScript use CrossMinify's configured engines. The HTML minifier disables URL rewriting, inline SVG optimization, and script or stylesheet merging to preserve dependencies and element boundaries.
- **CSS math.** CrossMinify can compact supported multiline custom-property math in stylesheets, style elements and style attributes. It preserves numeric spellings, units, operators and variable names, and keeps a space at each edge of a `var()` fallback where one was present. Values with comments, strings, escapes or unrecognized tokens stay untouched by this pass.
- **HTML text spacing.** Whitespace collapse respects recognized `white-space` and `white-space-collapse` declarations in local stylesheets, style elements and style attributes, including where the property is inherited.

### Development code removal

CrossMinify substitutes configured constants during JavaScript minification. With the default `window.PRODUCTION = true`, the following block runs in development while the property is unset. Terser substitutes `true` and removes the block from the minified result.

```js
if (!window.PRODUCTION) { debug(); }
```

#### Configure constants

1. Enable JavaScript minification for the command you use.
2. In JavaScript Settings, find **Development Code Removal** and select **Add item**.
3. Enter `NAME = value` or `OBJECT.NAME = value`. Accepted values are JSON strings, finite numbers, booleans and `null`. For example, use `__DEV__ = false` for a flag or `TIMEOUT = 80` for a number.

The configured list replaces the defaults. An empty list disables substitution. **Reset Setting** restores the default.

#### Where substitution applies

- **Supported scripts.** Terser substitutes constants in classic scripts, modules and supported scripts embedded in HTML or PHP. Local bindings keep their own values. Preserved files and JavaScript interleaved with PHP instructions are protected.
- **Conflicts.** A declaration, write or unresolved access that could change the flag can suppress a default. An explicit conflicting value produces an error.
- **Precedence.** For project builds, the custom Terser option `compress.global_defs` takes precedence for the same key. Minify file checks the selected file and uses the native list.

#### Existing Settings keys

Existing `crossminify.javascript.compileConstants` entries still work. Move entries to `crossminify.javascript.developmentCodeRemoval` in the same settings file to edit them through the current control.

Folder settings override workspace settings, which override user settings. At the same scope, the new key wins, including an explicit empty list.

VS Code generates some labels from configuration keys. It displays **Development Code Removal** and can show **Crossminify** in key-derived categories. The SVG key is `crossminify.minification.SVG`, so the label reads **SVG**. Existing lowercase `crossminify.minification.svg` entries follow the same precedence rules.

### Automatic project analysis

CrossMinify inventories resource dependencies, PHP template output, dictionary consumers and JavaScript value flow before transforming a project. It follows bounded constant expressions, simple DOM attribute flows, finite ID and fragment lookups and recognized media-derived URL expressions. Standard settings cover supported patterns. [Advanced contracts](#advanced-contracts) are optional.

#### JavaScript and DOM references

- **Script relationships.** CrossMinify follows local module chains, named reexports and compatible companion scripts in analyzed documents.
- **Fetch URLs.** Supported top-level calls can resolve bounded local URLs through immutable imports, earlier parser-ordered classic scripts and shared lexical variables assigned before the request. A shared assignment must resolve consistently in every consuming document.
- **Document paths.** Shared scripts can resolve root-relative paths across pages in different directories. Routes or script effects that leave the document base ambiguous preserve affected relative paths.
- **Selectors.** Supported DOM selector calls can follow identifier changes through bounded string concatenations and templates with a single conditional. The original predicate stays at its evaluation site.

#### PHP templates and partials

- **Recognized output.** Analysis covers supported assignments, finite branches, local JSON reads, literal-key output and static SVG inclusion.
- **Local partials.** Includes in ordinary HTML containers can contribute identifiers, links and images from balanced partials. Entry templates can choose from a finite set of markup variants and include further partials by literal local paths.
- **Resource paths.** Root-relative links and images can follow relocation. Include paths and resources reached by relative URLs from a partial stay in place. Unknown executable markup and unresolved dynamic resource paths can prevent transformations.

#### Dictionary keys

- **PHP and JavaScript.** CrossMinify can infer synchronized top-level JSON keys when a supported PHP loader and a JavaScript consumer use the same local dictionaries. This automatic cross-language inference requires one analyzed document and one local JavaScript consumer.
- **Independent JavaScript readers.** Nested keys can be mangled when readers load the same dictionaries and every modeled use is a static path to a scalar value. CrossMinify checks key paths and reader bindings separately. Names shared across distinct object branches and keys observed through an escaping container stay intact.

#### JavaScript names and properties

- **Shared private globals.** Classic scripts can share functions, variables and constants with other classic scripts, local modules and static HTML or PHP script blocks. CrossMinify mangles eligible declarations, reads and writes together and keeps local shadows and object shorthand keys independent.
- **Preserved names.** Imports and exports, public or exposed names, names used through ambiguous event handler scopes, and bindings on pages that load unknown executable code stay intact. Use **Keep identifiers** for names that consumers outside the export depend on.
- **Local object properties.** Shorter names are possible when every use of a local object literal is a known property read. Two bindings can receive different names for identical source properties. Escaped objects, reflective and dynamic access, and properties reserved by settings are preserved.

The private report records global and scoped mappings and explains preserved candidates.

#### Private PHP names

- **Local variables.** Direct assignments in named functions or methods can receive shorter names. Parameters, including named arguments, stay available. Recognized reflection, dynamic variable names, includes and capturing closures preserve the function's locals.
- **Associative arrays.** Top-level keys in local array literals can receive shorter names when all accesses use known string offsets. Returned arrays, dynamic lookups and externally consumed keys keep their spelling.
- **Private instance methods.** An isolated PHP source can shorten private methods on final classes when every modeled call uses direct `$this` dispatch. Public methods, dynamic dispatch and recognized method introspection retain their names.

### Project layout

| Mode | Result |
| --- | --- |
| `original` (default) | Keep the original folders. Eligible files can be renamed in place. |
| `compact` | Move eligible resources into short directory paths and update their references. |
| `flat` | Move eligible resources to the project root and update their references. |

#### File renaming scope

**File renaming** is disabled by default. When enabled, it generates names for eligible files and applies them when recognized references can be safely updated.

| Scope | Candidates |
| --- | --- |
| `selected` | Files manually listed in **Selected files**. |
| `referenced` | Selected files and files automatically found through project references. Use it when external scripts, sites and links can use the generated paths or are independent of them. |

Eligible binary resources can be renamed independently of minification. CrossMinify detects additional binary extensions from their bytes. Existing `crossminify.assets.additionalBinaryExtensions` entries can still classify eligible files. Inventory exclusions always apply.

The legacy keys `crossminify.obfuscation.privateAssets` and `crossminify.obfuscation.privateDirectoryFamilies` remain aliases for `crossminify.obfuscation.selectedFiles` and `crossminify.obfuscation.selectedFolders`. Folder settings override workspace settings, which override user settings. At the same scope, the new key wins even when its list is empty. Saved values stay as entered.

#### What can move?

`compact` and `flat` can move eligible media, stylesheets and JavaScript with resolved references. PHP entry points, public routes, hidden files, paired assets, unresolved references and location-dependent scripts stay in place. Local server configuration and unknown consumers can also block relocation. A proven relocation issue preserves the affected candidate while independent paths can still change.

- **DOM references.** CrossMinify can rewrite finite root-relative URL assignments on direct document lookups and static or conditional DOM selector strings without executing code.
- **PHP output.** Bounded project analysis or narrow finite plain-text and boolean-attribute expressions can establish dependencies. Finite PHP attribute values preserve their possible identifier names and targets. The PHP instructions and unbounded output remain protected.
- **Unknown formats.** An unrecognized file without clear binary evidence is copied at its original path and can limit cross-file rewrites. Internal references in opaque binary formats are outside inspection scope.

Use **Keep paths** for files and dependencies whose URLs must stay stable. The private report lists missing, excluded and differently cased local inputs found by supported scans. A separate diagnostic lists relocations rejected by export verification. Server routes, external URLs and runtime-generated references can fall outside these checks.

#### Moving folders together

- **Selected folders.** In `compact`, choose folders without subfolders whose members are referenced by supported dynamic absolute fetch expressions. Every generated URL must stay inside the folder. The folder moves as a unit and keeps the original filenames. Check external scripts, links and server rules against the new path.
- **Automatic discovery.** With `referenced` enabled, `compact` and `flat` can move a complete leaf directory when a bounded absolute fetch expression resolves to every member. Basenames stay stable. Incomplete directories, conflicting dependencies and destination collisions retain their original paths.

#### Media and companion files

Pages with isolated, compatible scripts can rename media and binary companions together when a loader derives the companion path from `currentSrc`. The analysis combines verified DOM ancestry with literal `srcset` alternatives and assignments from the element's own `data-src` or `data-srcset` attribute.

- **Value flow.** Load events, private function arguments, locally owned sequences of records, and private `Map` and `WeakMap` instances with a verified write site can carry the value.
- **Path checks.** CrossMinify checks strict equality between tracked values, literal substring tests and whether a consumer observes a fetch response beyond reading the body. A verified fallback outside the replacement's extension family can move if its original path tests still give the same result.
- **Filename markers.** A bounded literal marker on native current-source URLs can be replaced in media filenames. The consumer recognizes the exact exported basenames as well as occurrences of the original substring in an incoming URL.
- **Preservation.** Opaque consumers, public path reads, escaped state and unverified mutations preserve affected paths. Hooks from outside the scanned project are outside this scope.

The build resolves the relationships again at the actual destinations. Original and Compact preserve companion directories relative to the media. Flat moves eligible groups to the root and updates pathname replacements.

**CSS and selector checks.** Local or embedded CSS can test attribute presence and unrelated values. A selector comparing an asset URL attribute value, or CSS that could access it in an unresolved way, preserves the derived media group.

A bounded image selector can preserve only the images it reaches and their companions. For example, `picture img` or `.gallery img` in supported static markup or bounded PHP can protect those images while an unrelated logo moves. Unknown DOM reparenting and changes to a selector's ancestor class protect more candidates.

#### Other supported relocations

- **Relative fetch requests.** Bounded `fetch()` calls in local scripts use the HTML document's URL base. Eligible forms include literals, conditional alternatives, single-use local string initializers and templates with one bounded conditional. The original condition is evaluated once. Recognized navigation changes and URL introspection preserve affected resources.
- **Standalone SVG.** Compact and Flat can move an SVG with supported local references and verify outgoing paths against its destination. An explicit XML base, executable markup or unsupported presentation URLs keeps the image at its original location.
- **Classic scripts.** A proven `new URL` expression can use `document.currentScript.src` solely as the base for a local directory. CrossMinify adjusts the relative directory operand to retain the resolved URL, including under a deployment subdirectory. A script that directly observes its own URL stays in place.
- **Private dictionaries.** Compact and Flat can move and rename a complete private dictionary directory with compatible JavaScript and PHP readers. Finite selectors are rewritten at the read. An open navigation selector can use a compact same-origin pathname lookup when the request uses the script's project root and the consumer only parses the JSON body. Known dictionaries use the exported paths. Unmatched inputs issue their original request, and other possible JSON targets keep their paths. Explicit directory contracts retain basenames.
- **PHP literals and structured data.** Literal PHP reads of local JSON and inline SVG can follow the same relocation plan as JavaScript and markup. Schema.org media URLs in JSON-LD can follow relocation when a canonical page URL and a page or WebSite declaration establish the origin and mount. PHP canonicals using a proven request path require a matching WebSite declaration. Page URLs, JSON-LD identities, external URLs and ambiguous URLs keep their original references. Query strings and fragments are retained.

#### Stable names and collisions

File stems and eligible Compact folders use a SHA-256 signature of the original project-relative path with normalized separators. The default signature uses four lowercase base-36 characters. Derived media share the source file's signature to preserve the stem relationship. Pathname expressions and explicit directory contracts can require the original relative structure.

- **Collisions.** CrossMinify allocates signatures in deterministic order and checks existing paths case-insensitively, including occupied directories and Windows device names. A conflict extends the signature one character at a time. The report lists the original path, the conflict and the final allocation.
- **Stability.** Unrelated file additions, removals and content changes keep the signature stable. Adding or removing a conflicting candidate can change who gets the shorter prefix. A new source path, dependency group or layout can change the destination or the collisions considered.

### Exclusions

Use project-relative patterns with `/` separators, such as `assets/**` or `**/*.min.js`.

| Control | Effect |
| --- | --- |
| Preserve files | Copy matching files unchanged at their original paths. Files they reference also keep their paths when CrossMinify can resolve the references. |
| Skip minification | Skip minification of matching files. Project builds may still update names and references. |
| Keep paths | Keep the original file path while allowing content changes. |
| Omit | Leave matching files out of the export. A recognized reference to an omitted file blocks the build. Check external scripts and links, as well as URLs built at runtime. |

**Omit** takes precedence when a file also matches **Preserve files**.

#### Default preservation rules

VS Code prefills **Preserve files** with `.htaccess`, `web.config`, `robots.txt`, `sitemap*.xml`, `manifest.json`, `*.webmanifest` and `.well-known/**`.

Editing the setting replaces the list. **Reset Setting** restores it. The Output channel and private report show effective patterns and scope separately from matching source files. Common public metadata and supported static markup contribute their references without blocking the whole build. Opaque executable content and server rules can require broader preservation.

#### What enters the export?

- **Included by default.** Regular files are exported. HTML, PHP, CSS, JavaScript, JSON and SVG can be minified. Other resources are copied as authored. Inclusion, minification and renaming are independent.
- **Excluded by the inventory.** Hidden inputs such as `.env`, recognized credentials and private keys, development files, unsupported executable and template sources, dependency directories, source maps and symlinks are excluded. Public exceptions such as `.htaccess` and `.well-known` remain eligible.

> **Review the export.** Start from a deployment-only folder and check for confidential files before deploying. Inventory rules cover recognized inputs.

### Advanced contracts

Use these options in an audited project to declare facts about otherwise ambiguous dependencies.

> **Check every assertion.** An incomplete list or incorrect template assertion may break the exported website. Use workspace-specific settings, review the private report and test the resulting site.

| Option in `crossminify.options` | Purpose |
| --- | --- |
| `renamePublicIds` | Allow semantic/public anchor IDs and standalone SVG IDs to be renamed. |
| `assumeClosedWorld` | Declare that excluded templates and opaque PHP do not introduce hidden references. |
| `trustedPhpTemplates` | Apply the PHP output assumption to specific audited templates using project-relative paths or patterns. Dynamic class and ID attributes and other unsupported markup remain protected. |
| `dynamicAssetPaths` | Exhaustively declare local paths that unresolved runtime URLs may use. Preserve matching resources and the locations of dynamic consumers. Other static candidates still undergo the normal graph checks. Unknown modules, external code and unaudited PHP remain blockers. |
| `privateDataAttributes`, `privateFontFamilies` | Select explicitly private data attributes and font family names. |
| `privateJsonKeys`, `privateJsonFiles` | Declare selected private keys and their JSON source files. |
| `privateJsonBindings`, `privatePhpJsonBindings` | Declare dedicated JS identifiers and PHP variables for those dictionaries. |
| `privateNestedJsonKeys` | Enable static nested JavaScript property chains and array indices. Containers that escape, mutations and unknown paths prevent renaming. Nested mode does not support PHP or dynamic attribute bindings. |
| `jsonKeyAttributes`, `idValueAttributes` | Declare attributes containing private dictionary keys or IDs. |
| `privateIdBindings`, `privateIdKeyObjects`, `trustedSelectorBindings` | Declare audited bindings whose dynamic values already follow transformed names. |
| `assetUrlAttributes` | Declare additional resource URL attributes. Names ending in `srcset` can include image URLs with descriptors. |
| `regenerateMinAliases` | Regenerate paired .min assets from their original counterpart. |
| `allowTopLevelMangle` | Allow configured Terser options to rename top-level names and properties in project builds. Terser processes scripts separately. |
| `keepIdentifiers` | List exact names to keep unchanged during identifier renaming. |
| `privateAssets` | List project-relative files to consider for renaming. |
| `privateDirectoryFamilies` | List private folders without subfolders for moves in the `compact` layout. |

#### Defaults and precedence

- Boolean contracts default to `false`. Name and path lists default to empty.
- A dynamic URL scope applies when it matches at least one source resource.
- `keepIdentifiers` combines with **Keep identifiers**, `privateAssets` with **Selected files**, and `privateDirectoryFamilies` with **Selected folders**. Project builds deduplicate the combined values. Both saved lists retain their entries. If one list is empty, the other still applies.
- `privateAssets` and `privateDirectoryFamilies` require **File renaming**.

#### Example workspace settings

```json
{
  "crossminify.obfuscation.fileRenaming": true,
  "crossminify.obfuscation.layout": "compact",
  "crossminify.obfuscation.selectedFiles": ["assets/banner.svg", "styles/theme.css"],
  "crossminify.obfuscation.selectedFolders": ["media/tiles"],
  "crossminify.assets.renameFonts": false,
  "crossminify.options": {
    "privateDataAttributes": ["data-action"]
  }
}
```

### Build report

The **Output channel** ends with web-text minification, cross-file identifiers and changed paths. The detailed output adds exported file counts, changes, renamed identifiers, preserved candidates, excluded inputs and uncompressed bytes before and after the build.

#### How to read path counts

| JSON field | What it counts |
| --- | --- |
| `renamedFiles` | Files with a changed basename. |
| `movedFiles` | Files with a changed directory. |
| `changedPaths` | Files with either change, counted once. |

The breakdown separates renamed-only, moved-only and combined changes. Each exported file has one outcome: transformed, preserved by rule or otherwise unchanged. A transformation can affect bytes, the path or both. Disabled options are marked explicitly.

#### What the private JSON report contains

- Per-file measurements and original-to-output mappings.
- Recognized resource dependencies and evidence from automatic analysis.
- Reasons for skipped transformations, preserved candidates and excluded inputs.
- The package's source revision for CI packages.

The inventory covers dependencies observable by static analysis. Review warnings and omissions, then test the generated site. A preserved name often means the engine could not establish a safe supported rewrite.

#### What the size figures measure

The report measures **uncompressed file bytes** across three groups: web text, other resources and the entire export. Web text includes all exported HTML, PHP, CSS, JavaScript, JSON and SVG files, including preserved, disabled and unchanged files.

Large media or binary assets can dominate the whole-project total. Use the web-text breakdown to see the effect on source code. Measure network transfer and page speed separately.

### Scope and compatibility

#### Supported projects

CrossMinify targets local UTF-8 static sites and simple PHP templates. Use a deployment-only folder and review the exported files and exclusions. Unknown formats can be copied without conversion.

- **Static analysis limits.** Dynamic code, external libraries, templates, reflection, service workers, generated selectors and server routing can have effects that static analysis cannot prove.
- **Deployment.** Regenerate local Subresource Integrity hashes separately after minification. Source map directives are outside the supported scope of production output.
- **Obfuscation.** Identifier mangling makes source names harder to read. Encryption and access control are separate mechanisms.

#### Fidelity and source integrity

- **Colors.** Every profile disables CSS color conversions and numeric rounding, including with advanced engine options. CrossMinify compares the ordered tokens and contexts of recognized color-sensitive declarations. It restores exact source values when safe and reduces optimization or preserves formatting when the audit cannot establish equivalence. The report records these fallbacks. Runtime rendering outside recognized contexts still needs verification.
- **Original files.** Project builds verify SHA-256 hashes before and after export. Changes to content or file identity cancel the build. Timestamp-only updates are allowed. Processing stays local and leaves the original files intact. Static analysis runs without executing the website or adding a runtime decoder.

#### VS Code and platforms

| Requirement | Supported |
| --- | --- |
| VS Code | Desktop version 1.101.0 or later. |
| Platforms | Windows x64, Linux x64 and macOS on Intel or Apple Silicon. |
| Workspace | Trusted local folders. Browser and remote workspaces are outside the supported scope. |
| Engines | Included in the extension. A separate Node.js or npm installation is unnecessary. |

<a name="support"></a>

## 💬 Support

Report issues or ask for help through [GitHub Issues](https://github.com/mebiusagency/crossminify/issues). Include:

- CrossMinify and VS Code versions, and your operating system.
- Relevant settings and a small reproduction.

Remove private names and paths before sharing reports.

All features are free. [Support CrossMinify](https://buy.stripe.com/4gMdR80IO0CtbX5eQtfrW02) to contribute to development. CrossMinify runs locally, requires no account and sends no telemetry. Sponsorship is handled externally.

<a name="license"></a>

## 📄 License

CrossMinify is proprietary software with publicly viewable source code. You may use the official extension free of charge for personal and commercial projects, including client work. You can use and distribute your generated websites and files without royalties to MEBIUS Agency.

[CrossMinify Proprietary License](LICENSE) · [Third-party notices](THIRD-PARTY-NOTICES.md)

Copyright © 2026 MEBIUS Agency. All rights reserved.
