# CrossMinify

**Cross-file obfuscation & project-wide minification for VS Code.**

CrossMinify creates a separate production build of a local static or simple PHP website. It can minify six formats, mangle private identifiers across files and rename or move resources with their recognized references.

[MEBIUS Agency](https://mebius.cc) · VS Code extension ID: `mebiusagency.crossminify`

| I want to… | Go to |
| --- | --- |
| Run my first build or minify one file | [Getting started](#-getting-started) |
| See what changes in the output | [Visual overview](#-features) |
| Remove debug code or understand a renamed variable | [Development code removal](#development-code-removal) · [JavaScript optimization](#javascript-optimization) |
| Rename assets, move folders or protect paths | [File and directory guides](#file-and-directory-guides) |
| Look up a setting, a default or an old key | [Settings reference](#-settings-reference) |
| Check whether a pattern can be transformed | [Transformation reference](#-transformation-reference) |
| Understand a warning, unchanged name or build result | [Build report and troubleshooting](#-build-report-and-troubleshooting) |

---

<a name="getting-started"></a>

## 🚀 Getting started

| Command | What it creates |
| --- | --- |
| **CrossMinify: Minify file** | A sibling file, for example `theme.min.css`. |
| **CrossMinify: Obfuscate & minify project** | A deployable folder beside the source and a private JSON report beside that folder. |
| **CrossMinify: Open settings** | The extension's native VS Code Settings. |

### Build a website

1. Install CrossMinify in [desktop VS Code](#scope-and-compatibility).
2. Open a trusted local folder containing your site's deployment sources. Save your changes.
3. Press `Ctrl+Shift+P` or `Cmd+Shift+P` and run **CrossMinify: Obfuscate & minify project**. Choose the source folder if prompted.
4. Use **Open folder** to inspect and test the export. Use **Open report** to check what changed and what was preserved.

Here is the output layout for a build of a folder named `site`:

```text
parent/
├── site/
├── site-crossminify-2026-12-20T10-30-00-000Z/
└── site-crossminify-2026-12-20T10-30-00-000Z.report.json
```

> **Before deploying.** Deploy the generated folder only. Keep the report private because it contains original-to-output mappings. If the folder contains `.crossminify-incomplete`, run a fresh build before deploying.

### Minify a file

Open or select a saved HTML, PHP, CSS, JS, JSON or SVG file. Run **CrossMinify: Minify file** from the command palette, editor context menu or Explorer. Enable **Minification › SVG** for SVG files.

**Before · `theme.css`**

```css
.card { color: red; }
```

**After · `theme.min.css`**

```css
.card{color:red}
```

The notification shows the size change and offers **Open file**. The source and its neighbors stay intact.

<details>
<summary>Destination conflicts, exclusions and safe substitution</summary>

- The destination must be new. A `.min` input, a disabled language or a match in **Preserve files**, **Skip minification** or **Omit** produces an error.
- Test filename-sensitive code with the original dependencies before substituting the file. Compile constants apply only to the selected file. Keep their values consistent with the rest of the site.
- Subsequent project builds apply the normal rules for `.min` files. [`regenerateMinAliases`](#advanced-contracts) can regenerate eligible aliases from their original counterparts.

</details>

---

## ✨ Features

<a name="overview"></a>

![CrossMinify for VS Code. One private class, product-card, becomes m0 in HTML, CSS and JavaScript.](media/readme/overview.png)

[Minification](#minification) · [Cross-file obfuscation](#cross-file-obfuscation) · [File renaming](#file-renaming) · [Directory restructuring](#directory-restructuring) · [Fidelity](#high-fidelity) · [Controls and report](#transparency--control)

### Minification

Minify HTML, PHP, CSS, JavaScript, JSON and SVG. JavaScript also supports [local binding mangling and development code removal](#javascript-optimization).

![Source and minified code for all six formats. In project mode the SVG path M 0 0 L 12 0 L 12 8 Z becomes M0 0H12V8Z.](media/readme/minification.png)

Try it with [Minify a file](#minify-a-file), or check the [format switches](#format-switches).

### Cross-file obfuscation

A project build can mangle a private class and update the selectors that use it. Here the same class becomes `m0` in three files.

![The HTML class, CSS selector and JavaScript DOM selector all use m0 after CrossMinify rewrites product-card.](media/readme/cross-file-obfuscation.png)

See the [copyable cross-file example](#cross-file-example) and when a public or unresolved name is preserved.

<a name="file-renaming-and-layout"></a>

### File renaming

Turn on **File renaming** to give eligible files shorter names and update their recognized references. This build changes `assets/banner.png` to `assets/xz1q.png`.

![The path signature xz1q replaces the filename banner. The HTML reference follows the new path.](media/readme/file-renaming.png)

### Directory restructuring

Choose where eligible files land. The filename stays the same across Original, Compact and Flat. **Keep paths** protects URLs that must stay stable.

![Original uses assets/xz1q.png, Compact uses vv58/xz1q.png and Flat uses xz1q.png. public/badge.png is identical in each layout.](media/readme/directory-restructuring.png)

Follow the [file and directory guide](#file-and-directory-guides) to reproduce the three outputs.

<a name="fidelity-and-the-private-report"></a>

### High fidelity

CrossMinify preserves authored precision in supported transformations and copies binary bytes unchanged.

![The original and exported examples share the same OKLCH expression, exact JSON integer, SVG outline and binary hash.](media/readme/high-fidelity.png)

See [supported projects and integrity checks](#scope-and-compatibility).

<a name="transparency--control"></a>

### Controls and the private report

Choose whether a file can change, move or enter the export. After a build, the private report shows the decisions, mappings and size changes.

![The example report shows web text at 382 to 341 bytes and the whole export at 542 to 501 bytes. The JSON report stays outside the deployable folder.](media/readme/transparency-control.png)

Choose an [exclusion rule](#exclusions) or learn to [read the build report](#build-report).


---

## 🛠 How-to guides

### JavaScript optimization

| Transformation | Scope | Example |
| --- | --- | --- |
| Local binding mangling | One script or module | `numberOfItems` becomes `n`. |
| Development code removal | A branch disabled by a configured constant | `debug()` is removed when `window.PRODUCTION` is substituted with `true`. |
| Cross-file identifier mangling | Supported private bindings or identifiers across a project | A declaration and its references receive the same new name. |

**Local binding mangling · source**

```js
window.render = function (numberOfItems) {
  return showItems(numberOfItems);
};
```

**Minified result**

```js
window.render=function(n){return showItems(n)};
```

**JavaScript › Rename local variables** controls local mangling. `window.render` remains the public property in this example.

### Development code removal

In this example, `window.PRODUCTION` is unset when you run the source in development. CrossMinify's default setting substitutes `true` at build time. The minifier can then remove the disabled branch.

**Source**

```js
if (!window.PRODUCTION) {
  debug();
}
startShop();
```

**Minified result**

```js
startShop();
```

1. Enable **Minification › JavaScript**.
2. In **JavaScript › Development Code Removal**, select **Add item**.
3. Enter a constant such as `window.PRODUCTION = true`. The list replaces the defaults. An empty list disables substitution.

The equivalent workspace setting is:

```json
{
  "crossminify.javascript.developmentCodeRemoval": ["window.PRODUCTION = true"]
}
```

<details>
<summary>Accepted values, conflicts and precedence</summary>

Use `NAME = value` or `OBJECT.NAME = value` with a JSON string, finite number, boolean or `null`. Examples include `__DEV__ = false` and `TIMEOUT = 80`. **Reset Setting** restores the default.

- **Supported scripts.** Terser substitutes constants in classic scripts, modules and supported scripts embedded in HTML or PHP. Local bindings keep their own values. Preserved files and JavaScript interleaved with PHP instructions are protected.
- **Conflicts.** A declaration, write or unresolved access that could change the flag can suppress a default. An explicit conflicting value produces an error.
- **Precedence.** For project builds, the custom Terser option `compress.global_defs` takes precedence for the same key. Minify file checks the selected file and uses the native list.

For older configuration files, see [existing settings keys](#existing-settings-keys).

</details>

### Cross-file example

**Obfuscate & minify project** coordinates recognized declarations and references. When **Obfuscation › Identifiers** is enabled, this fixture maps `product-card` to `m0`.

```diff
  index.html
- <p class="product-card">Product</p>
+ <p class="m0">Product</p>

  theme.css
- .product-card{color:red}
+ .m0{color:red}

  app.js
- document.querySelector(".product-card")
+ document.querySelector(".m0")
```

The same fixture leaves `#contact` alone because it is a public anchor. Replacing the explicit selector with `document.querySelector(getSelector())` can also keep the class unchanged when the selector cannot be resolved.

Use **Keep identifiers** for names that consumers outside the export rely on. For supported PHP, JavaScript, DOM and dictionary patterns, see [automatic project analysis](#automatic-project-analysis).

### File and directory guides

#### Rename a resource and move it

Enable **File renaming** and add `assets/banner.png` under **Selected files**. Start with **Original** to keep the current folder structure, or choose **Compact** or **Flat** to relocate eligible resources.

```json
{
  "crossminify.obfuscation.fileRenaming": true,
  "crossminify.obfuscation.selectedFiles": ["assets/banner.png"],
  "crossminify.obfuscation.layout": "compact",
  "crossminify.exclusions.keepPaths": ["public/**"]
}
```

| Layout | Image path in this build | Public badge |
| --- | --- | --- |
| `original` (default) | `assets/xz1q.png` | `public/badge.png` |
| `compact` | `vv58/xz1q.png` | `public/badge.png` |
| `flat` | `xz1q.png` | `public/badge.png` |

**Compact example · `index.html`**

```diff
- <img src="./assets/banner.png" alt="Product image">
+ <img src="./vv58/xz1q.png" alt="Product image">
```

Use scope `referenced` to include automatically detected candidates. Check existing external URLs before changing the scope. See [eligibility and name stability](#project-layout).

### Exclusions

| I want to… | Setting | Effect |
| --- | --- | --- |
| Copy a file as authored | **Preserve files** | Keeps the original bytes and path. Resolved dependencies also keep their paths. |
| Leave formatting as authored where possible | **Skip minification** | Skips minification. A project build can still update content references or rename the path. |
| Keep a URL stable | **Keep paths** | Keeps the original path and allows content transformations. |
| Leave a file out of the export | **Omit** | Removes it from the export. A recognized reference to it blocks the build. |

Use project-relative patterns with `/` separators. For example, `public/**` matches paths under that folder and `**/*.min.js` matches minified scripts.

```json
{
  "crossminify.exclusions.skipMinification": ["metadata.json"],
  "crossminify.exclusions.keepPaths": ["public/**"],
  "crossminify.exclusions.omit": ["draft.txt"]
}
```

<details>
<summary>Export inventory and safeguards</summary>

Default preservation patterns and how to reset them are listed under [Exclusion settings](#default-preservation-rules).

#### What enters the export?

- **Included by default.** Regular files are exported. HTML, PHP, CSS, JavaScript, JSON and SVG can be minified. Other resources are copied as authored. Inclusion, minification and renaming are independent.
- **Excluded by the inventory.** Hidden inputs such as `.env`, recognized credentials and private keys, development files, unsupported executable and template sources, dependency directories, source maps and symlinks are excluded. Public exceptions such as `.htaccess` and `.well-known` remain eligible.

> **Review the export.** Start from a deployment-only folder and check for confidential files before deploying. Inventory rules cover recognized inputs.

</details>

---

## ⚙ Settings reference

Run **CrossMinify: Open settings**, or enter `@ext:mebiusagency.crossminify` in VS Code Settings. Use workspace or folder settings for project-specific choices.

The keys below match VS Code's groups. Add the `crossminify.` prefix when editing `settings.json`.

| If you are configuring… | Reference |
| --- | --- |
| Overall optimization | [Profiles](#optimization-profiles) |
| A language or file format | [Formats](#format-switches) · [HTML](#html-options) · [CSS](#css-optimization) · [JavaScript](#javascript-options) |
| Identifier mangling or output paths | [Obfuscation](#obfuscation-settings) · [Files and folders](#files-and-folders) · [Renaming by file type](#renaming-by-file-type) |
| What to preserve, skip or omit | [Exclusion settings](#exclusion-settings) |
| Custom options or an older workspace | [Engine options](#advanced-engine-options) · [Advanced contracts](#advanced-contracts) · [Legacy keys](#existing-settings-keys) |

<a name="settings"></a>

### Optimization profiles

`crossminify.profile` defaults to `balanced`. An explicit language setting overrides the profile. Compatible expert engine options override both.

| Profile | HTML defaults | CSS and JavaScript defaults |
| --- | --- | --- |
| `safe` | Keep whitespace and comments, quoted attributes and full boolean attributes. | Standard CSS and JavaScript. |
| `balanced` (default) | Collapse eligible whitespace and boolean attributes, remove ordinary comments and keep attribute quotes. | Standard CSS and JavaScript. |
| `advanced` | Balanced behavior with eligible attribute quotes removed. | Advanced CSS and thorough JavaScript compression. |

Start with **Balanced**. After changing a profile, inspect the export and test it with its dependencies.

### Minification and language options

#### Format switches

| Key | Default | Effect |
| --- | --- | --- |
| `minification.html` | `true` | Minify markup. Minify file keeps text spacing. |
| `minification.php` | `true` | Compact PHP whitespace while keeping strings and significant tokens. Project builds can also minify HTML in complete PHP pages. |
| `minification.css` | `true` | Minify stylesheets and embedded styles with color and precision protections. |
| `minification.javascript` | `true` | Minify scripts and supported embedded JavaScript. |
| `minification.json` | `true` | Remove formatting while keeping strings, exact numbers and key order. Invalid JSON is copied as-is in a project build and rejected in Minify file. |
| `minification.SVG` | `false` | Opt in to SVG minification. Project builds can compact supported path commands. Minify file retains SVG drawing commands. |

#### HTML options

| Key | Default | Effect |
| --- | --- | --- |
| `html.comments` | `profile` | `profile`, `keep` or `remove`. Removal applies to ordinary comments. Protected comments can remain. |
| `html.attributeQuotes` | `profile` | `profile`, `keep` or `remove`. Removal applies only to optional quotes. |

With both options set to `remove`, the ordinary comment and the quotes around `card` are removed. `Product card` still needs quotes.

```diff
- <!-- Build notes --><p class="card" title="Product card">Ready</p>
+ <p class=card title="Product card">Ready</p>
```

#### CSS optimization

| Key | Default | Effect |
| --- | --- | --- |
| `css.optimization` | `profile` | `profile` inherits the profile. `standard` applies basic minification. `advanced` can also merge compatible rules in a project build. |

For example, given two compatible `.card` rules, Standard keeps the rules separate and Advanced can combine them.

```diff
- .card{display:block}.card{color:red}
+ .card{display:block;color:red}
```

#### JavaScript options

| Key | Default | Effect |
| --- | --- | --- |
| `javascript.compression` | `profile` | `profile`, `standard` or `thorough`. Thorough uses up to three compression passes with additional variable analysis. |
| `javascript.renameLocalVariables` | `true` | Mangle eligible parameters and local variables. See the [local binding example](#javascript-optimization). |
| `javascript.removeConsole` | `false` | Drop supported console calls during minification. A console argument can have side effects that disappear with the call. |
| `javascript.developmentCodeRemoval` | `["window.PRODUCTION = true"]` | Substitute configured constants during minification. See [settings, source and output](#development-code-removal). |

With **Remove Console** enabled, this example keeps the startup call.

```diff
- console.log("Loaded"); startShop();
+ startShop();
```

### Identifier and file options

These options apply to project builds.

#### Obfuscation settings

| Key | Default | Effect |
| --- | --- | --- |
| `obfuscation.identifiers` | `true` | Mangle eligible private project identifiers and update their recognized references. |
| `obfuscation.keepIdentifiers` | `[]` | Preserve exact names. Use `card` for `.card` or `--brand-color` for a custom property. |

#### Files and folders

Enable **File renaming** before configuring which paths may change and where they land.

| Key | Default | Effect |
| --- | --- | --- |
| `obfuscation.fileRenaming` | `false` | Rename eligible paths and update recognized references. |
| `obfuscation.fileRenamingScope` | `selected` | `selected` considers explicitly selected files. `referenced` also finds candidates through recognized project references. |
| `obfuscation.selectedFiles` | `[]` | List project-relative files, for example `assets/banner.png`. |
| `obfuscation.layout` | `original` | `original` keeps folders, `compact` shortens eligible folders and `flat` moves eligible files to the export root. |
| `obfuscation.selectedFolders` | `[]` | List leaf folders for eligible Compact moves, for example `media/tiles`. Filenames inside a moved group stay stable. |

The [file and directory guide](#file-and-directory-guides) shows the path and reference before and after the build.

#### Renaming by file type

These switches affect eligible output paths when **File renaming** is enabled. Content minification has [separate switches](#format-switches).

| Key | Default | Effect |
| --- | --- | --- |
| `assets.renameImages` | `true` | Image paths, for example `.svg`, `.png`, `.jpg`, `.webp` and `.avif`. Raster bytes stay intact. |
| `assets.renameFonts` | `true` | Font paths, for example `.woff`, `.woff2`, `.ttf` and `.otf`. |
| `assets.renameVideo` | `true` | Video paths, for example `.mp4`, `.webm` and `.ogv`. |
| `assets.renameAudio` | `true` | Audio paths, for example `.mp3`, `.ogg` and `.wav`. |
| `assets.renameBinary` | `true` | Binary paths, for example `.bin`, `.dat`, `.mesh`, `.glb` and `.wasm`. Binary bytes stay intact. |
| `assets.renameCode` | `true` | CSS and JavaScript paths, including `.css`, `.js`, `.mjs` and `.cjs`. |
| `assets.renameData` | `true` | Data and document paths, for example `.json`, `.xml`, `.txt` and `.pdf`. |

### Exclusion settings

| Key | Default | Effect |
| --- | --- | --- |
| `exclusions.preserve` | [Default patterns](#default-preservation-rules) | Keep both bytes and path. Resolved dependencies also keep their paths. |
| `exclusions.skipMinification` | `[]` | Skip the minifier. Project builds can still rename paths or rewrite references. |
| `exclusions.keepPaths` | `[]` | Keep the original path and allow content transformations. |
| `exclusions.omit` | `[]` | Leave the file out of the export. Takes precedence over Preserve files. |

See the [exclusion guide](#exclusions) for example glob patterns and a workspace configuration.

#### Default preservation rules

VS Code prefills **Preserve files** with `.htaccess`, `web.config`, `robots.txt`, `sitemap*.xml`, `manifest.json`, `*.webmanifest` and `.well-known/**`.

Editing the setting replaces the list. **Reset Setting** restores it. The Output channel and private report show effective patterns and scope separately from matching source files. Common public metadata and supported static markup contribute their references without blocking the whole build. Opaque executable content and server rules can require broader preservation.

### Advanced engine options

Use a JSON object for each override. All four settings default to `{}`.

| Full key | Options |
| --- | --- |
| `crossminify.advanced.css` | [Clean-CSS options](https://github.com/clean-css/clean-css#minify-method) for CSS. |
| `crossminify.advanced.javascript` | [Terser options](https://terser.org/docs/options/) for JavaScript. |
| `crossminify.advanced.html` | [HTML Minifier options](https://github.com/j9t/html-minifier) for HTML. |
| `crossminify.options` | [Advanced contracts](#advanced-contracts) for audited project relationships. |

For example, set two Terser compression passes in a workspace:

```json
{
  "crossminify.advanced.javascript": {
    "compress": { "passes": 2 }
  }
}
```

CrossMinify keeps protections around URL and color fidelity. The standalone command applies a narrower set of options to preserve external dependencies. Check **Show details** for skipped overrides.

<details>
<summary>Command scope and protection limits</summary>

- **Both commands** use the global profile, language switches and options, JavaScript controls and compatible custom JSON engine options.
- **Minify file** reports an error for a file matched by **Preserve files**, **Skip minification** or **Omit**. In a workspace, patterns match paths relative to the project folder. Outside a workspace, they match the filename.
- **Project builds** also use Obfuscation, Files & folders, Renaming, Keep paths and Advanced project contracts.

Minify file keeps HTML text spacing, compacts PHP tokens, preserves SVG drawing commands and skips CSS rule merging. It keeps global JavaScript names, module interfaces and object property names. **Show details** reports any skipped engine options that exceed this scope. Enable standalone SVG minification under **Minification › SVG**.

> **Minification and renaming are independent.** A project build can still rewrite references in files with minification disabled.

</details>

<details>
<summary>Embedded scripts, CSS math and text spacing</summary>

- **Embedded styles and scripts.** Existing `crossminify.advanced.html` settings carry over from HTML Minifier Next. Embedded CSS and JavaScript use CrossMinify's configured engines. The HTML minifier disables URL rewriting, inline SVG optimization, and script or stylesheet merging to preserve dependencies and element boundaries.
- **CSS math.** CrossMinify can compact supported multiline custom-property math in stylesheets, style elements and style attributes. It preserves numeric spellings, units, operators and variable names, and keeps a space at each edge of a `var()` fallback where one was present. Values with comments, strings, escapes or unrecognized tokens stay untouched by this pass.
- **HTML text spacing.** Whitespace collapse respects recognized `white-space` and `white-space-collapse` declarations in local stylesheets, style elements and style attributes, including where the property is inherited.

</details>

### Existing Settings keys

| Older key | Default | Current key or behavior |
| --- | --- | --- |
| `crossminify.javascript.compileConstants` | `["window.PRODUCTION = true"]` | `crossminify.javascript.developmentCodeRemoval` |
| `crossminify.minification.svg` | `false` | `crossminify.minification.SVG` |
| `crossminify.obfuscation.privateAssets` | `[]` | `crossminify.obfuscation.selectedFiles` |
| `crossminify.obfuscation.privateDirectoryFamilies` | `[]` | `crossminify.obfuscation.selectedFolders` |
| `crossminify.assets.additionalBinaryExtensions` | `[]` | Still classifies eligible files. CrossMinify can also detect binary content from bytes. |

Folder settings override workspace settings, which override user settings. For each alias pair, the current key wins at the same scope, even when its value is an empty list. Move entries from an old key to the current key in the same file to edit them through the current VS Code control.

VS Code derives some labels from key names. It displays **Development Code Removal** and may show **Crossminify** in key-derived categories. The SVG key uses uppercase letters so its label reads **SVG**.


---

<a name="technical-documentation"></a>

## 🔎 Transformation reference

Use this section to check what the engine can prove from the source and what can cause it to preserve a candidate.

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

<details>
<summary>Copy before-and-after examples for PHP, JSON and SVG</summary>

**PHP · Minify file.** The token spacing changes and the double space inside the string stays.

```diff
- <?php echo "A  B" ; ?>
+ <?php echo"A  B";?>
```

**JSON · Minify file.** The original integer and string are kept byte-for-byte.

```diff
- { "count" : 9007199254740993123, "text" : "A  B" }
+ {"count":9007199254740993123,"text":"A  B"}
```

**SVG · project build with SVG enabled.** The path syntax gets shorter and the outline stays the same.

```diff
- d="M 0 0 L 12 0 L 12 8 Z"
+ d="M0 0H12V8Z"
```

</details>

### Automatic project analysis

CrossMinify analyzes supported relationships across static markup, scripts, PHP templates and resource paths before changing a project. A candidate is preserved if its references cannot be safely coordinated.

<details>
<summary>JavaScript, DOM selectors and shared bindings</summary>

#### JavaScript and DOM references

- **Script relationships.** CrossMinify follows local module chains, named reexports and compatible companion scripts in analyzed documents.
- **Fetch URLs.** Supported top-level calls can resolve bounded local URLs through immutable imports, earlier parser-ordered classic scripts and shared lexical variables assigned before the request. A shared assignment must resolve consistently in every consuming document.
- **Document paths.** Shared scripts can resolve root-relative paths across pages in different directories. Routes or script effects that leave the document base ambiguous preserve affected relative paths.
- **Selectors.** Supported DOM selector calls can follow identifier changes through bounded string concatenations and templates with a single conditional. The original predicate stays at its evaluation site.

#### JavaScript names and properties

- **Shared private globals.** Classic scripts can share functions, variables and constants with other classic scripts, local modules and static HTML or PHP script blocks. CrossMinify mangles eligible declarations, reads and writes together and keeps local shadows and object shorthand keys independent.
- **Preserved names.** Imports and exports, public or exposed names, names used through ambiguous event handler scopes, and bindings on pages that load unknown executable code stay intact. Use **Keep identifiers** for names that consumers outside the export depend on.
- **Local object properties.** Shorter names are possible when every use of a local object literal is a known property read. Two bindings can receive different names for identical source properties. Escaped objects, reflective and dynamic access, and properties reserved by settings are preserved.

The private report records global and scoped mappings and explains preserved candidates.

</details>

<details>
<summary>PHP templates, partials and private PHP names</summary>

#### PHP templates and partials

- **Recognized output.** Analysis covers supported assignments, finite branches, local JSON reads, literal-key output and static SVG inclusion.
- **Local partials.** Includes in ordinary HTML containers can contribute identifiers, links and images from balanced partials. Entry templates can choose from a finite set of markup variants and include further partials by literal local paths.
- **Resource paths.** Root-relative links and images can follow relocation. Include paths and resources reached by relative URLs from a partial stay in place. Unknown executable markup and unresolved dynamic resource paths can prevent transformations.

#### Private PHP names

- **Local variables.** Direct assignments in named functions or methods can receive shorter names. Parameters, including named arguments, stay available. Recognized reflection, dynamic variable names, includes and capturing closures preserve the function's locals.
- **Associative arrays.** Top-level keys in local array literals can receive shorter names when all accesses use known string offsets. Returned arrays, dynamic lookups and externally consumed keys keep their spelling.
- **Private instance methods.** An isolated PHP source can shorten private methods on final classes when every modeled call uses direct `$this` dispatch. Public methods, dynamic dispatch and recognized method introspection retain their names.

</details>

<details>
<summary>JSON dictionaries used from JavaScript and PHP</summary>

#### Dictionary keys

- **PHP and JavaScript.** CrossMinify can infer synchronized top-level JSON keys when a supported PHP loader and a JavaScript consumer use the same local dictionaries. This automatic cross-language inference requires one analyzed document and one local JavaScript consumer.
- **Independent JavaScript readers.** Nested keys can be mangled when readers load the same dictionaries and every modeled use is a static path to a scalar value. CrossMinify checks key paths and reader bindings separately. Names shared across distinct object branches and keys observed through an escaping container stay intact.

</details>

### Project layout

Renaming derives names from the project-relative path. Editing file contents leaves this signature unchanged. A four-character signature is the starting point. When signatures collide, the allocator extends them one character at a time.

<details>
<summary>Selected and referenced candidates</summary>

#### File renaming scope

**File renaming** is disabled by default. When enabled, it generates names for eligible files and applies them when recognized references can be safely updated.

| Scope | Candidates |
| --- | --- |
| `selected` | Files manually listed in **Selected files**. |
| `referenced` | Selected files and files automatically found through project references. Use it when external scripts, sites and links can use the generated paths or are independent of them. |

Eligible binary resources can be renamed independently of minification. CrossMinify detects additional binary extensions from their bytes. Existing `crossminify.assets.additionalBinaryExtensions` entries can still classify eligible files. Inventory exclusions always apply.

</details>

<details>
<summary>Eligible resources, preserved paths and folder groups</summary>

#### What can move?

`compact` and `flat` can move eligible media, stylesheets and JavaScript with resolved references. PHP entry points, public routes, hidden files, paired assets, unresolved references and location-dependent scripts stay in place. Local server configuration and unknown consumers can also block relocation. A proven relocation issue preserves the affected candidate while independent paths can still change.

- **DOM references.** CrossMinify can rewrite finite root-relative URL assignments on direct document lookups and static or conditional DOM selector strings without executing code.
- **PHP output.** Bounded project analysis or narrow finite plain-text and boolean-attribute expressions can establish dependencies. Finite PHP attribute values preserve their possible identifier names and targets. The PHP instructions and unbounded output remain protected.
- **Unknown formats.** An unrecognized file without clear binary evidence is copied at its original path and can limit cross-file rewrites. Internal references in opaque binary formats are outside inspection scope.

Use **Keep paths** for files and dependencies whose URLs must stay stable. The private report lists missing, excluded and differently cased local inputs found by supported scans. A separate diagnostic lists relocations rejected by export verification. Server routes, external URLs and runtime-generated references can fall outside these checks.

#### Moving folders together

- **Selected folders.** In `compact`, choose folders without subfolders whose members are referenced by supported dynamic absolute fetch expressions. Every generated URL must stay inside the folder. The folder moves as a unit and keeps the original filenames. Check external scripts, links and server rules against the new path.
- **Automatic discovery.** With `referenced` enabled, `compact` and `flat` can move a complete leaf directory when a bounded absolute fetch expression resolves to every member. Basenames stay stable. Incomplete directories, conflicting dependencies and destination collisions retain their original paths.

</details>

<details>
<summary>Media, fetch, SVG, script and dictionary paths</summary>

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

</details>

<details>
<summary>Deterministic signatures and collisions</summary>

#### Stable names and collisions

File stems and eligible Compact folders use a SHA-256 signature of the original project-relative path with normalized separators. The default signature uses four lowercase base-36 characters. Derived media share the source file's signature to preserve the stem relationship. Pathname expressions and explicit directory contracts can require the original relative structure.

- **Collisions.** CrossMinify allocates signatures in deterministic order and checks existing paths case-insensitively, including occupied directories and Windows device names. A conflict extends the signature one character at a time. The report lists the original path, the conflict and the final allocation.
- **Stability.** Unrelated file additions, removals and content changes keep the signature stable. Adding or removing a conflicting candidate can change who gets the shorter prefix. A new source path, dependency group or layout can change the destination or the collisions considered.

</details>

### Advanced contracts

Use `crossminify.options` when a project relationship needs to be declared explicitly. Boolean options default to `false` and lists default to `[]`. Use these settings for audited relationships. Incomplete paths or inaccurate assumptions can break an export.

[Names and selectors](#names-and-selectors) · [Dictionaries](#dictionary-contracts) · [Templates and runtime URLs](#templates-and-runtime-urls) · [Files and engine options](#files-and-engine-options)

#### Names and selectors

| Contract | Effect |
| --- | --- |
| `keepIdentifiers` | Keep exact names such as `checkoutButton` or `--brand-color`. Combines with **Keep identifiers**. |
| `renamePublicIds` | Allow semantic anchor and standalone SVG IDs to change. Check inbound links before enabling it. |
| `privateDataAttributes` | Declare private data attribute names, for example `data-action`, and synchronize their recognized uses. |
| `privateFontFamilies` | Declare private CSS font family names, for example `Studio Display`. Font file paths use a separate renaming switch. |
| `idValueAttributes` | Declare attributes whose values are IDs, for example `data-target`. |
| `privateIdBindings` | Declare JavaScript bindings dedicated to ID values already synchronized with the markup. |
| `privateIdKeyObjects` | Declare JavaScript object literal names whose keys are private IDs, for example `panelMap`. |
| `trustedSelectorBindings` | Declare audited JavaScript bindings containing selectors derived from already rewritten markup. |

#### Dictionary contracts

Use the keys, source files and dedicated bindings together when declaring a private dictionary.

| Contract | Effect |
| --- | --- |
| `privateJsonKeys` | Select exact keys, for example `headingCopy`. |
| `privateJsonFiles` | List source JSON files, for example `data/strings.json`. |
| `privateJsonBindings` | List dedicated JavaScript bindings, for example `dictionary` in `dictionary.headingCopy`. Give each binding one role. |
| `privatePhpJsonBindings` | List dedicated PHP variable names without `$`, for example `messages`. |
| `jsonKeyAttributes` | Declare attributes whose values are dictionary keys, for example `data-copy`. Supported references change together. |
| `privateNestedJsonKeys` | Allow static nested JavaScript property chains and array indices. Escaping containers, mutations and unknown paths prevent mangling. Nested mode supports JavaScript bindings. PHP and dynamic attribute bindings stay outside this mode. |

#### Templates and runtime URLs

| Contract | Effect |
| --- | --- |
| `assumeClosedWorld` | Declare that excluded templates, opaque PHP and unsupported markup introduce no hidden references. This relaxes conservative checks. |
| `trustedPhpTemplates` | Apply that PHP assumption to specific audited files or project-relative patterns, for example `views/**/*.php`. Dynamic class and ID attributes and other unsupported markup stay protected. |
| `dynamicAssetPaths` | List every local path unresolved runtime URLs may use, for example `media/**`. Matching paths and the locations of dynamic consumers are protected. Other static candidates still undergo the normal graph checks. Unknown modules, external code and unaudited PHP remain blockers. |
| `assetUrlAttributes` | Declare extra attributes containing resource URLs, such as `data-image`. Names ending in `srcset` can contain image URLs with descriptors. |

#### Files and engine options

| Contract | Effect |
| --- | --- |
| `regenerateMinAliases` | Regenerate eligible paired `.min` files from their original counterparts. Use it for intentionally equivalent pairs. |
| `allowTopLevelMangle` | Allow configured Terser options to mangle top-level names and properties in project builds. Terser processes scripts separately. Check the consumers of those names. |
| `privateAssets` | List project-relative files to consider for renaming. Combines with **Selected files**. |
| `privateDirectoryFamilies` | List private folders without subfolders to move as a unit in Compact while keeping their filenames. Combines with **Selected folders**. |

<details>
<summary>List merging and a workspace example</summary>

#### Defaults and precedence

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

</details>

### Scope and compatibility

| Requirement | Supported |
| --- | --- |
| Sites | Local UTF-8 static sites and simple PHP templates. |
| VS Code | Desktop version 1.101.0 or later. |
| OS | Windows x64, Linux x64 and macOS on Intel or Apple Silicon. |
| Workspace | Trusted local folders. |
| Engines | Included in the extension. A separate Node.js or npm installation is unnecessary. |

<details>
<summary>Static-analysis limits and source integrity</summary>

#### Supported projects

CrossMinify targets local UTF-8 static sites and simple PHP templates. Use a deployment-only folder and review the exported files and exclusions. Unknown formats can be copied without conversion.

- **Static analysis limits.** Dynamic code, external libraries, templates, reflection, service workers, generated selectors and server routing can have effects that static analysis cannot prove.
- **Deployment.** Regenerate local Subresource Integrity hashes separately after minification. Source map directives are outside the supported scope of production output.
- **Obfuscation.** Identifier mangling makes source names harder to read. Encryption and access control are separate mechanisms.

#### Fidelity and source integrity

- **Colors.** Every profile disables CSS color conversions and numeric rounding, including with advanced engine options. CrossMinify compares the ordered tokens and contexts of recognized color-sensitive declarations. It restores exact source values when safe and reduces optimization or preserves formatting when the audit cannot establish equivalence. The report records these fallbacks. Runtime rendering outside recognized contexts still needs verification.
- **Original files.** Project builds verify SHA-256 hashes before and after export. Changes to content or file identity cancel the build. Timestamp-only updates are allowed. Processing stays local and leaves the original files intact. Static analysis runs without executing the website or adding a runtime decoder.

</details>

---

## 📋 Build report and troubleshooting

### Build report

The **CrossMinify** Output channel shows the result. For the sample Compact build above, the engine prints:

```text
Successfully CrossMinified ✓
10.7% minification (HTML 5%, CSS 53%, JS 27%, JSON 0%)
1 identifiers obfuscated
1 file path changed
7 files exported
```

The private JSON report contains the mappings that explain this summary. Selected fields from the same build:

```json
{
  "layout": "compact",
  "renamedFiles": 1,
  "movedFiles": 1,
  "changedPaths": 1,
  "map": {
    "product-card": "m0"
  },
  "fileMap": {
    "assets/banner.png": "vv58/xz1q.png"
  }
}
```

- **`renamedFiles`** counts basename changes. **`movedFiles`** counts directory changes. **`changedPaths`** counts each affected file once.
- **Web text** includes every exported file in the six supported formats, including preserved, disabled and unchanged files.
- Size figures measure **uncompressed bytes**. Large media can dominate the whole-project total. Measure transfer size and page speed separately.

<details>
<summary>Per-file outcomes, diagnostics and source revision</summary>

Each exported file has one outcome: transformed, preserved by rule or otherwise unchanged. A transformation can affect bytes, the path or both. Disabled options are marked explicitly. The path breakdown separates renamed-only, moved-only and combined changes.

- Per-file measurements and original-to-output mappings.
- Recognized resource dependencies and evidence from automatic analysis.
- Reasons for skipped transformations, preserved candidates and excluded inputs.
- The package's source revision for CI packages.

The inventory covers dependencies observable by static analysis. Review warnings and omissions, then test the generated site. A preserved name often means the engine could not establish a safe supported rewrite.

The detailed Output view adds per-format bytes, exported and changed file counts, exclusions, preserved candidates and recognized dependencies.

</details>

### Troubleshooting

| What you see | Where to look |
| --- | --- |
| A class or path stayed unchanged | Review preserved identifiers or preserved file candidates in the report. An unresolved selector, external consumer or public route can preserve a candidate. |
| A reference is flagged | Check `dependencyIssues` for missing, excluded or differently cased inputs, or for a relocation rejected during export. Check external URLs and runtime paths separately. |
| Output looks or behaves differently | Test with the source dependencies. Try the **safe** profile, or use the relevant [exclusion](#exclusions) to isolate a transformation. |
| The command will not run | Trust the folder, save changes and check the Output channel. For Minify file, check the selected format, exclusions and existing sibling destination. |
| The export has an incomplete marker | Run a fresh build. Deploy only the completed export. |

---

## Support

Report issues or ask for help through [GitHub Issues](https://github.com/mebiusagency/crossminify/issues). Include:

- CrossMinify and VS Code versions, and your operating system.
- Relevant settings and a small reproduction.

Remove private names and paths before sharing reports.

All features are free. [Support CrossMinify](https://buy.stripe.com/4gMdR80IO0CtbX5eQtfrW02) to contribute to development. CrossMinify runs locally, requires no account and sends no telemetry. Sponsorship is handled externally.

## License

CrossMinify is proprietary software with publicly viewable source code. You may use the official extension free of charge for personal and commercial projects, including client work. You can use and distribute your generated websites and files without royalties to MEBIUS Agency.

[CrossMinify Proprietary License](LICENSE) · [Third-party notices](THIRD-PARTY-NOTICES.md)

Copyright © 2026 MEBIUS Agency. All rights reserved.
