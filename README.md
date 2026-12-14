# CrossMinify

**Project-wide minification and cross-file mangling for VS Code, with dependency-aware file renaming and directory restructuring.**

Developed by [MEBIUS Agency](https://mebius.cc). The extension identifier in VS Code is `mebiusagency.crossminify`.

CrossMinify creates a separate production build of a local static or simple PHP website. It analyzes supported relationships across project files, synchronizes private identifiers and resource paths, and minifies content with embedded engines. Both commands preserve the original source files. Project builds verify source files against their SHA-256 hashes before and after export; timestamp-only updates do not cancel a build, but actual content or file identity changes do. The extension does not execute your website or add a runtime decoder.

[Getting started](#getting-started) · [Technical documentation](#technical-documentation)

## Overview

![Two local workflows. Minify file writes a sibling .min file. Project builds analyze dependencies and write a separate production folder with a private report beside it.](media/readme/overview.png)

Run **CrossMinify: Minify file** for the selected file. Run **CrossMinify: Obfuscate & minify project** for coordinated transformations across the project. The settings below define which transformations each command applies.

## Minification

![Before and after examples for HTML, PHP, CSS, JavaScript, JSON and SVG. Separate examples show local JavaScript names and development code removal.](media/readme/minification.png)

Both commands support the same six formats. CSS rule merging is available in project mode with advanced CSS optimization. With SVG enabled, project builds can compact drawing commands. **Minify file** preserves them and keeps HTML text spacing.

## Cross-file obfuscation

![The class product-card becomes m0 in HTML, CSS and JavaScript. A public contact anchor keeps its name, and a selector computed at runtime can prevent a rewrite.](media/readme/cross-file-obfuscation.png)

A project build can rename a proven private identifier across its declarations and uses. In the example, HTML's class attribute, the CSS selector and the JavaScript DOM selector all share one mapping.

## File renaming

![The engine derives xz1q from assets/banner.png, writes assets/xz1q.png and rewrites the recognized image reference. An occupied name can extend the signature to xz1qg.](media/readme/file-renaming.png)

File renaming is opt-in. The engine starts with a four-character signature derived from the source path and checks it against the destination namespace. **Rename binary** can include eligible formats identified by their bytes, including formats whose internal references the engine cannot inspect.

## Directory restructuring

![The same xz1q.png file appears inside assets in Original, inside vv58 in Compact and at the root in Flat. public/badge.png keeps its path in all three.](media/readme/directory-restructuring.png)

The three layouts control folder placement. Public paths, PHP entry points and location-sensitive resources can keep their paths. Use **Keep paths** for URLs that must stay stable.

## High fidelity

![The before and after examples retain an OKLCH color, a large JSON number and an SVG outline. Both binary files have the same SHA-256 hash. Sources are preserved and processing is local.](media/readme/high-fidelity.png)

CrossMinify preserves authored precision and copies binary bytes unchanged. The source project stays intact. The fidelity checks cover supported syntax and recognized dependencies. Review and test generated sites before deployment.

## Transparency & control

![Native Settings include four exclusion controls. The synthetic report shows 10.7 percent less web text and 7.6 percent less for the whole project, with mappings and rule outcomes. The report stays outside the deployable folder.](media/readme/transparency-control.png)

Native VS Code Settings expose profiles and per-feature controls. The private report lists original and exported names, sizes, exclusions and reasons certain candidates were preserved. Keep that mapping file out of your deployment.

## Getting started

1. Install CrossMinify. No other extension is required.
2. Open a trusted local folder containing your website's deployment sources. Save all open changes.
3. Run **CrossMinify: Obfuscate & minify project** from the command palette (`Ctrl+Shift+P` / `Cmd+Shift+P`).
4. Review the build report and test the generated site before deploying it.

The build writes an output directory beside the source and a private JSON report beside that output. Use **Open folder** or **Open report** after the build. Keep the report out of your deployment because it contains original-to-output name mappings.

If VS Code closes during export, a directory containing `.crossminify-incomplete` still needs verification. Run a fresh build before deploying.

## Technical documentation

[Commands](#minify-a-file) · [Settings](#settings) · [Project layout](#project-layout) · [Exclusions](#exclusions) · [Advanced contracts](#advanced-contracts) · [Build report](#build-report) · [Compatibility](#scope-and-compatibility)

### Minify a file

Open a saved local file and run **CrossMinify: Minify file** from the command palette, the editor context menu or the file's Explorer menu. The command supports HTML, PHP, CSS, JavaScript, JSON and SVG. It writes a sibling such as `style.min.css` and offers **Open file** with the size change.

| Command | Output | Scope |
| --- | --- | --- |
| Minify file | Sibling `.min` file | Content of the selected file. JavaScript local names may be shortened. |
| Obfuscate & minify project | Separate build directory and private report | Project minification, coordinated identifiers and optional resource renaming and layout. |

Save edits first. Minify file rejects an existing destination, a `.min` input or a disabled language. The original source, its neighbors and resource paths stay intact. A later project build uses its normal rules for `.min` files, including the optional `regenerateMinAliases` contract.

Review filename-sensitive code and test the result with its original dependencies before substituting it. Compile constants apply to the selected file only. Verify that their values remain consistent with the rest of the site.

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

Choose `safe`, `balanced` (recommended), or `advanced` under **Optimization**. These are also the values accepted by `crossminify.profile` in JSON. HTML, CSS and JavaScript options set to `profile` inherit that choice. A specific language option overrides it, and custom JSON engine options take precedence. Test the export with any profile.

- **Minification:** enable or disable HTML, PHP, CSS, JavaScript, JSON and SVG minification.
- **CSS, JavaScript, HTML:** select optimization levels and common language options.
- **Obfuscation:** control cross-file identifier mangling and preserved names.
- **Files & folders:** opt in to file renaming, select files or folders manually, include automatically detected file candidates, and choose a layout.
- **Renaming:** choose which file types File renaming can rename or move. **Rename binary** covers eligible binary resources such as `.bin`, `.dat`, `.mesh`, `.glb` and `.wasm`.
- **Exclusions:** preserve files unchanged, skip minification, keep paths or omit files.
- **Advanced:** set custom Clean-CSS, Terser and HTML Minifier options or declare static-analysis contracts.

**Both commands** use the global profile, the language switches and options, the JavaScript controls, and compatible custom JSON engine options. **Minify file** reports an error when the selected file matches **Preserve files**, **Skip minification** or **Omit**. Workspace patterns still match paths relative to the project folder. Outside a workspace, patterns match the selected filename.

**Project builds** also use Obfuscation, Files & folders, Renaming, Keep paths and Advanced project contracts.

Minify file keeps HTML text spacing, compacts PHP tokens, preserves SVG drawing commands and skips CSS rule merging. It keeps global JavaScript names, module interfaces and object property names. Custom engine options that would exceed this scope are skipped and reported under **Show details**. Use **Minification › SVG** to enable standalone SVG minification.

Existing `crossminify.advanced.html` settings carry over from HTML Minifier Next. Embedded CSS and JavaScript use CrossMinify's configured engines. URL rewriting by the HTML minifier, inline SVG optimization, and script or stylesheet merging are disabled to preserve project dependencies and element boundaries.

In stylesheets, style elements and style attributes, supported custom-property math can be compacted across lines. Numeric spellings, units, operators and variable names are preserved. Spaces at the edges of a `var()` fallback can affect substitution, so a space is kept where one was present. This whitespace pass leaves values with comments, strings, escapes or unrecognized token sequences untouched.

HTML whitespace collapse respects recognized `white-space` and `white-space-collapse` declarations in local stylesheets, style elements and style attributes. Matching elements retain their text spacing, including content that inherits the property.

Custom JSON engine options take precedence over visual engine settings. Project integrity constraints still apply. Minification and cross-file renaming are independent. Disabling minification alone does not prevent necessary reference rewrites.

#### Development code removal

Remove development code during minification using configurable constants. With the default `window.PRODUCTION = true`, this block runs while the property is unset in development. CrossMinify substitutes `true` during minification and removes the block.

```js
if (!window.PRODUCTION) { debug(); }
```

The configured value is substituted during minification. The condition above is enough in development.

Under **Development code removal** in JavaScript settings, use **Add item** to enter `NAME = value` or `OBJECT.NAME = value`. Use a JSON string, finite number, boolean or `null`. For example, `__DEV__ = false` supplies a flag and `TIMEOUT = 80` supplies a number. The configured list replaces the defaults. An empty list disables constants. **Reset setting** restores the default.

Enable JavaScript minification for either command to apply the list. Terser substitutes constants in classic scripts, modules and supported scripts embedded in HTML or PHP. Local bindings keep their own values. A declaration, write or unresolved access that could change the flag can suppress a default. An explicit conflicting value produces an error. Preserved files and JavaScript interleaved with PHP instructions are protected. In project builds, the custom Terser option `compress.global_defs` takes precedence for the same key. Minify file checks the selected file and uses the native list.

Existing `crossminify.javascript.compileConstants` entries still work. Edit new configurations through `crossminify.javascript.developmentCodeRemoval`. Folder settings override workspace settings, which override user settings. If both keys are set at the same scope, the new key wins, including an explicit empty list. To make an existing list editable under the current control, move it to the new key in the same settings file.

VS Code generates some native labels from their configuration keys. The Settings editor displays **Development Code Removal** and may show **Crossminify** in key-derived category labels. The SVG setting uses `crossminify.minification.SVG` so its native label reads **SVG**. Existing lowercase `crossminify.minification.svg` entries still work under the same scope rules.

#### Automatic project analysis

CrossMinify inventories the project and builds a shared analysis of resource dependencies, PHP template output, dictionary consumers and JavaScript value flow before transforming files. Start with the normal visual settings; no project-specific declarations are required for supported patterns. It follows bounded constant expressions, simple DOM attribute flows, finite ID and fragment lookups, and recognized media-derived URL expressions. It can infer synchronized top-level JSON keys when a supported PHP loader and JavaScript dictionary consumer refer to the same local dictionaries. Advanced contracts remain optional.

JavaScript flow supports isolated documents and pages with compatible companion scripts. It follows local module chains, named reexports and compatible top-level fetch calls with bounded local URL expressions. Immutable imports and earlier parser-ordered classic scripts can resolve supported fetch URLs. Classic scripts can also assign bounded string values to shared lexical variables before a separate script issues top-level requests, provided every consuming document gives a consistent result. A shared script can prove root-relative paths across pages in different directories. Routes or script effects that leave the document base ambiguous preserve affected relative paths. PHP analysis recognizes supported assignments, finite branches, local JSON reads, literal-key output and static SVG inclusion. Local PHP includes in ordinary HTML containers can contribute identifiers, links and images from balanced partials. An entry template can select from a finite set of markup variants, and those variants can include other partials by literal local paths. Root-relative link and image paths can be rewritten as part of normal resource relocation. Include paths and resources reached by relative URLs from a partial stay in place. Unknown executable markup and unresolved dynamic resource paths can prevent transformations.

Supported DOM selector calls can follow identifier changes through bounded string concatenations and templates with a single conditional. The original predicate stays at its evaluation site.

Automatic cross-language dictionary inference requires one analyzed document and one local JavaScript consumer. Independent JavaScript readers can also obfuscate nested keys when they load the same local dictionaries and every modeled use is a static path to a scalar value. Key paths and reader bindings are checked separately. Names shared by distinct object branches are preserved, as are keys observed through an escaping container.

Classic scripts on an analyzed page can share private functions, variables and constants with other classic scripts, local modules and static HTML or PHP script blocks. CrossMinify renames their declarations, reads and writes together and keeps local shadows and object shorthand keys independent. Local module import and export interfaces stay intact. Public or explicitly exposed names, names used through ambiguous event handler scopes, and bindings whose page loads unknown executable code are retained. Add names used by consumers outside the exported project to **Keep identifiers**. The private report lists global mappings and reasons for preserving candidates.

JavaScript also shortens properties of local object literals when all object uses are known property reads. Separate bindings can receive different names for identical source properties. Escaped objects, reflective and dynamic access, and properties reserved by settings are preserved. Scoped mappings are recorded in the private report.

PHP can shorten local variables initialized by a direct assignment in a named function or method. Parameter names, including those used by named arguments, remain available. Functions with recognized reflection, dynamic variable names, includes or capturing closures keep their locals.

Associative array literals can also use shorter top-level keys when a local array is accessed only through known string offsets. Returned arrays, dynamic lookups and externally consumed keys keep their spelling.

An isolated PHP source can shorten private instance methods on final classes when all modeled calls are direct `$this` calls. Public methods, dynamic dispatch and recognized method introspection retain their names.

#### Project layout

| Mode | Result |
| --- | --- |
| `original` (default) | Keep the original folders. Eligible files can be renamed in place. |
| `compact` | Move eligible resources into short directory paths and update their references. |
| `flat` | Move eligible resources to the project root and update their references. |

File renaming is disabled by default. The `selected` scope considers files manually listed in **Selected files**. The `referenced` scope also considers files automatically detected through project references. File renaming generates the new names and applies them when recognized references can be safely updated. Eligible binary resources can be renamed independently of minification. Additional binary extensions are detected from their bytes, so a separate list is no longer needed. Existing `crossminify.assets.additionalBinaryExtensions` entries still supply a binary classification for eligible files. Inventory exclusions always apply. Use `referenced` if external scripts, websites or links do not depend on the old paths or can be updated.

The `compact` and `flat` layouts support eligible media, stylesheets and JavaScript with resolved references. PHP entry points, public routes, hidden files, paired assets, unresolved references and location-dependent scripts remain in place. Local server configuration and unknown consumers can block relocation. A proven relocation-only issue preserves the affected candidate instead of disabling independent paths. Finite root-relative DOM URL assignments on direct document lookups and static or conditional DOM selector strings can be rewritten without executing code. PHP output remains opaque unless supported bounded project analysis or a narrow finite plain-text or boolean-attribute expression establishes the relevant dependency. Finite PHP attribute values preserve only their possible identifier names and resource targets; the PHP instructions are not rewritten. Unbounded output remains protected.

The private report lists missing, excluded or differently cased local inputs found during supported static reference scans. A separate diagnostic records relocation attempts rejected by the export verifier. Server routes, external URLs and runtime-generated references can fall outside these checks. A file with an unrecognized format and no clear evidence of binary content is copied without renaming and can limit cross-file rewrites because its references are not understood. Internal references in opaque binary formats are not inspected. Use **Keep paths** for the files and any dependencies whose URLs must stay stable.

Use **Selected folders** to move folders as a unit in the `compact` layout and keep the filenames inside. Choose folders without subfolders that are referenced by supported dynamic absolute fetch expressions. Every generated URL must stay inside the folder. Check that external scripts, links and server rules can use the new path.

With `referenced` file renaming enabled, the `compact` and `flat` layouts can discover a complete leaf directory when a bounded absolute fetch expression resolves to every member. The directory moves as one group and basenames remain stable. Incomplete directories, conflicting dependencies and destination collisions retain their original paths.

The legacy `crossminify.obfuscation.privateAssets` and `crossminify.obfuscation.privateDirectoryFamilies` keys still work as aliases for `crossminify.obfuscation.selectedFiles` and `crossminify.obfuscation.selectedFolders`. Workspace folder settings take precedence over workspace settings, which take precedence over user settings. At the same level, the new key wins, including an explicit empty list. Saved configurations stay as entered.

Pages with isolated, compatible scripts can rename media and their binary companions together when a loader derives the companion path from `currentSrc`. The analysis combines verified DOM ancestry with literal `srcset` alternatives and assignments from an element's own `data-src` or `data-srcset` attribute. Load events, private function arguments, locally owned sequences of records, and private `Map` and `WeakMap` instances with a verified write site can carry the value. The analysis checks strict equality between tracked values, literal substring tests, and whether a fetch response is observed beyond reading its body. A verified fallback outside the replacement's extension family can move if its original path tests still give the same result. A bounded literal marker on native current-source URLs can be replaced in media filenames. The consumer recognizes the exact exported basenames as well as occurrences of the original substring in an incoming URL. Opaque consumers, public path reads, escaped state and unverified mutations preserve affected paths. Hooks supplied by code outside the scanned project are outside this scope. The build resolves the relationships again at the actual destinations. Original and Compact preserve companion directories relative to the media. Flat moves eligible groups to the root and updates the pathname replacements.

Local stylesheets and embedded styles can use attribute-presence selectors and compare unrelated attribute values. A selector comparing an asset URL attribute value, or CSS whose access to that value cannot be ruled out, preserves the derived media group.

A bounded image selector can also scope preservation for a derived resource the build cannot relocate. For example, `picture img` and `.gallery img` in supported static markup or bounded PHP may protect the selected images and their companions while allowing an unrelated logo to move. Unknown DOM reparenting and changes to a selector's ancestor class keep more candidates protected.

Bounded relative `fetch()` calls in a local script use the HTML document's URL base when rewriting eligible paths. Supported forms include literal paths, conditional alternatives, single-use local string initializers and string templates with a single bounded conditional. The original condition is evaluated once. Recognized navigation changes and URL introspection preserve affected resources.

Compact and Flat can relocate standalone SVG images with supported local references. The relocation pass checks outgoing paths against the destination. SVGs with an explicit XML base, executable markup or unsupported presentation URLs keep their original location.

Classic scripts can also move when a proven `new URL` expression uses `document.currentScript.src` solely as the base for a local directory. Its relative directory operand is adjusted to keep the resolved URL, including under a deployment subdirectory. A script that directly observes its own URL stays in place.

Compact and Flat can relocate and rename a complete private dictionary directory when its JavaScript and PHP readers have compatible paths. A finite selector is rewritten directly at the read. An open navigation selector can use a compact same-origin pathname lookup when the request uses the script's project root and the consumer only parses the JSON body. Known dictionaries use the exported paths. Unmatched inputs issue their original request, and other possible JSON targets keep their paths. Explicit directory contracts retain their basenames. Literal PHP reads of local JSON and inline SVG can follow the same relocation plan as JavaScript and markup references. Schema.org media URLs in JSON-LD can follow a relocation when a canonical page URL establishes the origin and the page or WebSite declaration establishes the mount. PHP canonicals using a proven request path require a matching WebSite declaration. Page URLs, JSON-LD identities, external URLs and URLs with ambiguous ownership retain their original references. Query strings and fragments are retained.

File stems and eligible Compact directory names use a SHA-256 signature of the original project-relative path with normalized separators. Four lowercase base-36 characters are used by default. A derived media group shares the source file's signature so its existing stem relation survives. Directories and basenames required by a shared pathname expression or explicit directory contract retain that relative structure.

Generated signatures are reserved in a deterministic order within the layout plan. Existing paths are checked case-insensitively, including occupied directory names and Windows device names. A conflict extends the signature one character at a time. The private report lists the original path, the conflicting signature or occupied path, and the final namespace allocation. Adding, removing or changing unrelated files leaves the signature stable. Adding or removing a conflicting candidate can change which path receives the shorter prefix, and changing a source path or a declared dependency group can change its destination. Changing layout can change the directory and the collisions considered.

#### Exclusions

Use project-relative patterns with `/` separators, such as `assets/**` or `**/*.min.js`.

| Control | Effect |
| --- | --- |
| Preserve files | Copy matching files unchanged at their original paths. Files they reference also keep their paths when CrossMinify can resolve the references. |
| Skip minification | Skip minification of matching files. Project builds may still update names and references. |
| Keep paths | Keep the original file path while allowing content changes. |
| Omit | Leave matching files out of the export. A recognized reference to an omitted file blocks the build. Check external scripts and links, as well as URLs built at runtime. |

If a file matches both Omit and Preserve files, Omit takes precedence.

Preserve files is prefilled in VS Code with `.htaccess`, `web.config`, `robots.txt`, `sitemap*.xml`, `manifest.json`, `*.webmanifest`, and `.well-known/**`. Editing the setting replaces the default list. Reset setting restores it. The Output channel and private report show the effective patterns and scope, separately from the list of matching source files. Common public metadata and supported static markup contribute their references without blocking the whole build. Opaque executable content and server rules can still require broader preservation.

Project builds include regular files by default. HTML, PHP, CSS, JavaScript, JSON and SVG can be minified. Other resources are copied as authored. Inclusion, minification and renaming are independent.

The inventory still excludes hidden inputs such as `.env`, recognized credentials and private keys, development files, unsupported executable and template sources, dependency directories, source maps and symlinks. Public exceptions such as `.htaccess` and `.well-known` remain. These safeguards cannot identify every confidential file. Start from a deployment-only folder and review the export before deploying.

#### Advanced contracts

Color fidelity is mandatory in every optimization profile. CSS color conversions and numeric rounding are disabled even for advanced engine options. CrossMinify compares the ordered tokens and contexts of recognized color-sensitive declarations, restores exact source values when safe, and reduces optimization or preserves formatting when the audit cannot establish equivalence. The report records these fallbacks. This is a conservative static check, not a proof of every possible runtime rendering.

Use these only when the project has been audited. They declare facts about your project rather than overriding the laws of HTML, CSS or JavaScript.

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

The default is false for boolean contracts and an empty list for name/path lists. A dynamic URL scope is used only when it matches at least one source resource. These contracts are explicit project assertions, not automatic guarantees: an incomplete list or incorrect template assertion may break the exported website. Use workspace-specific settings, review the private report, and test the resulting site.

For project builds, the lists in `crossminify.options` combine with their Settings counterparts without duplicates. `keepIdentifiers` combines with **Keep identifiers**, `privateAssets` with **Selected files**, and `privateDirectoryFamilies` with **Selected folders**. Both saved lists retain their original entries. An empty list in one place leaves the other list in effect. `privateAssets` and `privateDirectoryFamilies` require File renaming to be enabled.

Example:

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

The output channel ends with a compact success summary of web-text minification, cross-file identifiers and changed file paths. The detailed report counts basename changes in `renamedFiles`, directory changes in `movedFiles`, and their union in `changedPaths`. The breakdown separates renamed only, moved only, and both. Each exported file has one outcome, transformed, preserved by rule, or otherwise unchanged. A transformed file can have changed bytes, a changed path, or both. Disabled options are explicitly marked. The detailed output also summarizes exported file counts, changed content, changed paths, actual uncompressed bytes before/after for web text, other resources and the entire exported project, renamed identifiers, preserved candidates and excluded inputs. The separate JSON report contains per-file measurements, mappings, recognized resource dependencies, automatic analysis evidence and reasons why transformations were skipped. CI packages also record their source revision in the report. The analysis inventory is not an exhaustive runtime dependency graph.

Review every warning and omission, then validate the resulting website. A preserved name is not necessarily a failure: it often means the engine could not establish a safe supported rewrite.

The size summary separates all exported HTML, PHP, CSS, JavaScript, JSON and SVG files from other resources, with an additional whole-project total. Preserved, disabled and unchanged web text files remain included. Large media or binary assets can dominate the total without reflecting the reduction in source code. These metrics measure actual uncompressed file bytes, not network transfer or page speed.

### Scope and compatibility

CrossMinify targets local UTF-8 static sites and simple PHP templates, not an arbitrary application bundler. It cannot prove the behavior of dynamic code, external libraries, templates, reflection, service workers, generated selectors or server routing. Unknown formats can be copied without conversion. Use a deployment-only folder and review the exported files and exclusions. Local Subresource Integrity hashes must be regenerated separately after minification. Source map directives are not supported in production output.

Obfuscation increases resistance to reading and reverse engineering; it is not encryption or access control.

The extension embeds its own engines. No separate Node.js or npm installation is required to use it. The minimum desktop VS Code version is 1.101.0, with packages for Windows x64, Linux x64, and macOS Intel and Apple Silicon. Builds require a trusted local folder. Browser and remote workspaces are outside the supported scope.

## Support

Report problems or request help through [GitHub Issues](https://github.com/mebiusagency/crossminify/issues). Include the CrossMinify and VS Code versions, operating system, settings relevant to the problem and a small reproduction. Remove private names and paths before sharing reports.

All features are free. [Support CrossMinify](https://buy.stripe.com/4gMdR80IO0CtbX5eQtfrW02) if you would like to contribute to its development. CrossMinify runs locally and requires no account. The extension sends no telemetry and has no built-in payments.

## License

CrossMinify is proprietary software with publicly viewable source code. You may use the official extension free of charge for personal and commercial projects, including client work. You can use and distribute your generated websites and files without royalties to MEBIUS Agency.


[CrossMinify Proprietary License](LICENSE) · [Third-party notices](THIRD-PARTY-NOTICES.md)

Copyright © 2026 MEBIUS Agency. All rights reserved.
