# CrossMinify

<a name="overview"></a>

![CrossMinify, cross-file obfuscation and project-wide minification for Visual Studio Code](media/readme/v1/overview.png)

CrossMinify creates smaller production exports of static and PHP websites directly in Visual Studio Code. Minify HTML, PHP, CSS, JavaScript, JSON and SVG, obfuscate eligible private identifiers across files and rename eligible resources while keeping recognized references consistent. Your original files remain untouched.

<p>
  <a href="https://marketplace.visualstudio.com/items?itemName=mebiusagency.crossminify"><img src="media/readme/v1/button-marketplace.png" width="204" alt="VS Code extension"></a>&nbsp;&nbsp;
  <a href="https://buy.stripe.com/4gMdR80IO0CtbX5eQtfrW02"><img src="media/readme/v1/button-support.png" width="218" alt="Support CrossMinify"></a>&nbsp;&nbsp;
  <a href="https://mebius.cc"><img src="media/readme/v1/button-agency.png" width="184" alt="MEBIUS Agency, creator of CrossMinify"></a>
</p>

<br>

## 📖 Table of contents

<details>
<summary><a href="#features">✨ Features</a></summary>

- [Minification](#minification)
- [Cross-file obfuscation](#cross-file-obfuscation)
  - [Shared JSON keys](#shared-json-keys)
  - [Shared JavaScript variables](#shared-javascript-variables)
- [File renaming](#file-renaming)
- [Directory restructuring](#directory-restructuring)
- [JavaScript optimization](#javascript-optimization)
  - [Local binding mangling](#local-binding-mangling)
  - [Development-only code](#development-only-code)
- [High fidelity](#high-fidelity)
- [Controls and the private report](#controls-and-the-private-report)
  - [Exclusion examples](#exclusion-examples)
  - [Build output](#build-output)

</details>

<details>
<summary><a href="#getting-started">🚀 Getting started</a></summary>

- [Install](#install)
- [Commands](#commands)
- [Build a website](#build-a-website)
- [Minify a file](#minify-a-file)

</details>

<details>
<summary><a href="#how-to-guides">🛠 How-to guides</a></summary>

- [Development code removal](#development-code-removal)
- [Cross-file example](#cross-file-example)
- [File and directory guides](#file-and-directory-guides)
  - [Rename a resource and move it](#rename-a-resource-and-move-it)
  - [Compare layouts without changing the filename](#compare-layouts-without-changing-the-filename)
- [Exclusions](#exclusions)

</details>

<details>
<summary><a href="#settings-reference">⚙ Settings reference</a></summary>

- [Optimization profiles](#optimization-profiles)
- [Minification and language options](#minification-and-language-options)
  - [Format switches](#format-switches)
  - [HTML options](#html-options)
  - [CSS optimization](#css-optimization)
  - [JavaScript options](#javascript-options)
- [Identifier and file options](#identifier-and-file-options)
  - [Obfuscation settings](#obfuscation-settings)
  - [Files and folders](#files-and-folders)
  - [Renaming by file type](#renaming-by-file-type)
- [Exclusion settings](#exclusion-settings)
  - [Default preservation rules](#default-preservation-rules)
- [Advanced engine options](#advanced-engine-options)
- [Existing settings keys](#existing-settings-keys)

</details>

<details>
<summary><a href="#transformation-reference">🔎 Transformation reference</a></summary>

- [What CrossMinify does](#what-crossminify-does)
- [Automatic project analysis](#automatic-project-analysis)
  - [JavaScript and DOM references](#javascript-and-dom-references)
  - [JavaScript names and properties](#javascript-names-and-properties)
  - [PHP templates and partials](#php-templates-and-partials)
  - [Private PHP names](#private-php-names)
  - [Dictionary keys](#dictionary-keys)
- [Project layout](#project-layout)
  - [File renaming scope](#file-renaming-scope)
  - [What can move?](#what-can-move)
  - [Moving folders together](#moving-folders-together)
  - [Media and companion files](#media-and-companion-files)
  - [Other supported relocations](#other-supported-relocations)
  - [Stable names and collisions](#stable-names-and-collisions)
- [Advanced contracts](#advanced-contracts)
  - [Names and selectors](#names-and-selectors)
  - [Dictionary contracts](#dictionary-contracts)
  - [Templates and runtime URLs](#templates-and-runtime-urls)
  - [Files and engine options](#files-and-engine-options)
  - [Defaults and precedence](#defaults-and-precedence)
  - [Example workspace settings](#example-workspace-settings)
- [Scope and compatibility](#scope-and-compatibility)
  - [Supported projects](#supported-projects)
  - [Fidelity and source integrity](#fidelity-and-source-integrity)

</details>

<details>
<summary><a href="#build-report-and-troubleshooting">📋 Build report and troubleshooting</a></summary>

- [Build report](#build-report)
- [Troubleshooting](#troubleshooting)

</details>

<a href="#support">💬 Support</a>

<details>
<summary><a href="#license">📄 License</a></summary>

- [Third-party components](#third-party-components)

</details>

<br>

<a name="features"></a>

## ✨ Features

### Minification

CrossMinify compacts HTML, PHP, CSS, JavaScript, JSON and SVG. The CSS merge below uses Advanced CSS optimization in a project build. The SVG path example uses a project build with [SVG minification](#format-switches) enabled.

<img src="media/readme/v1/minification.png" width="800" alt="Before and after minification for HTML, PHP, CSS, JavaScript, JSON and SVG">

<br>

### Cross-file obfuscation

With **Obfuscation › Identifiers** enabled (the default), a project build gives eligible private identifiers shorter names and updates their recognized uses. In this example, `product-card` becomes `m0` in HTML, CSS and JavaScript. The [copyable example](#cross-file-example) also shows the same class in a PHP template.

<img src="media/readme/v1/cross-file-obfuscation.png" width="800" alt="The product-card class becomes m0 in HTML, CSS and JavaScript">

<br>

#### Shared JSON keys

When a supported PHP loader and a JavaScript consumer read the same local dictionary, CrossMinify can shorten a key across all three files. Here, both readers get the same value through the new key. See [dictionary keys](#dictionary-keys) for supported patterns.

<img src="media/readme/v1/shared-json-keys.png" width="800" alt="The key welcomeTitle becomes m0 in JSON, PHP and JavaScript while its value stays Welcome">

<br>

#### Shared JavaScript variables

CrossMinify can shorten a private variable shared by compatible scripts. It updates the declaration and its recognized uses together. See [JavaScript names and properties](#javascript-names-and-properties).

<img src="media/readme/v1/cross-script-mangling.png" width="800" alt="The shared variable privateTotal becomes a in both state.js and view.js">

<br>

<a name="file-renaming-and-layout"></a>
<a name="stable-filenames"></a>

### File renaming

**File renaming** (disabled by default) derives a short SHA-256-based signature from the **path from the project root**, including the folder, filename and extension. In this **Original** layout build, the image and its recognized HTML, CSS and JavaScript references all use the new filename.

<img src="media/readme/v1/file-renaming.png" width="800" alt="CrossMinify derives xz1q from the path assets/banner.png. The export uses assets/xz1q.png for the file and its HTML, CSS and JavaScript references. Editing the image keeps the name when the source path and naming conditions stay the same.">

Replacing the image keeps the name when its source path and naming conditions stay the same. A move, a rename or a change in competing paths can affect the result. See [stable names and collisions](#stable-names-and-collisions).

<br>

### Directory restructuring

Choose **Original**, **Compact** or **Flat** to control where eligible resources land. This example moves `hero.png` while **Keep paths** protects `brand/logo.png` in every layout.

<img src="media/readme/v1/directory-restructuring.png" width="800" alt="Original uses images/hero.png, Compact uses xymt/hero.png, and Flat puts hero.png at the root. brand/logo.png stays protected.">

See [file and directory guides](#file-and-directory-guides) for the settings and source.

<br>

### JavaScript optimization

#### Local binding mangling

**JavaScript › Rename local variables** shortens eligible parameters and local variables during minification, independently of **Obfuscation › Identifiers**. In this project build, the local helper also receives a shorter name. The output is formatted in the figure for readability.

<img src="media/readme/v1/local-binding-mangling.png" width="800" alt="The project build shortens local names inside window.render, including the helper function, parameters and labels variable">

<details>
<summary>Copy the JavaScript example</summary>

```js
window.render = (prices, fee) => {
  function format(price) {
    return "$" + price.toFixed(2);
  }
  const labels = prices.map(format);
  showPrices(labels, format(fee));
  return labels;
};
```

In the project export, the same code becomes:

```js
window.render=(n,r)=>{function e(n){return"$"+n.toFixed(2)}const o=n.map(e);return showPrices(o,e(r)),o};
```

</details>

<br>

#### Development-only code

**Development Code Removal** lets the minifier remove branches disabled by configured constants. In this example, `window.PRODUCTION = true` disables the debug branch and `startShop()` still runs. See [how to configure the constants](#development-code-removal).

<img src="media/readme/v1/development-code-removal.png" width="800" alt="The production build removes the console.log debug branch and keeps startShop">

<br>

<a name="fidelity-and-the-private-report"></a>

### High fidelity

Supported transformations preserve exact CSS values, JSON numbers and SVG geometry. A binary copy keeps the original bytes. See [fidelity and source integrity](#fidelity-and-source-integrity) for the checks and limits.

<img src="media/readme/v1/high-fidelity.png" width="800" alt="Matching RGBA values, exact JSON integers, SVG outlines with different path syntax, and identical sample bytes from a copied image">

<br>

<a name="transparency--control"></a>

### Controls and the private report

#### Exclusion examples

**Skip minification** targets files by path or pattern. **Keep identifiers** targets exact names across the project. **Omit** leaves matching files out of the export. The [exclusion guide](#exclusions) also covers **Preserve files** and **Keep paths**.

<img src="media/readme/v1/exclusions.png" width="800" alt="extras.css is exported with its formatting, the class cta keeps its name in minified styles.css, and draft.txt is omitted">

<br>

#### Build output

The source folder, deployable folder and private JSON report sit beside each other. Use the [build report guide](#build-report) to read the mappings, warnings and size figures.

<img src="media/readme/v1/build-report.png" width="800" alt="A source folder named site, a timestamped deployable folder, and a sibling JSON report">

An example from an anonymized local website validation using the Flat layout:

```text
✅ Successfully CrossMinified
📉 46.5% minification (PHP 24%, CSS 50%, JS 80%, JSON 22%, SVG 1%)
🔒 269 identifiers obfuscated
🏷️ 49 file paths changed
52 files exported
```

The minification percentage measures uncompressed web text, not the entire project or page speed. Results depend on the source, settings and supported references.

<br>

<a name="getting-started"></a>

## 🚀 Getting started

### Install

In VS Code Desktop (1.101.0 or later), open Extensions and search for `mebiusagency.crossminify` to install the published release. If you have a platform-specific VSIX package, select **Extensions: Install from VSIX** in the Command Palette and choose the downloaded file.

<br>

### Commands

| VS Code command | Result |
| --- | --- |
| **CrossMinify: Minify file** | A minified sibling file, such as `theme.min.css`. |
| **CrossMinify: Obfuscate & minify project** | A deployable folder and a private JSON report beside the source folder. |
| **CrossMinify: Open settings** | The extension's native VS Code Settings. |

<br>

### Build a website

1. Open a trusted local folder in [desktop VS Code](#scope-and-compatibility). Use the folder that contains your deployment sources and save your changes.
2. Open the Command Palette with `Ctrl+Shift+P` or `Cmd+Shift+P`. Run **CrossMinify: Obfuscate & minify project** and choose the source folder if prompted.
3. Select **Open folder** to open the export in VS Code, or **Open report** to see what changed.
4. Serve the exported folder locally at the intended deployment base path. Use a PHP-capable server for PHP projects. Test pages, links, scripts and resources before deploying.

Deploy the generated folder. Keep the report private because it contains original-to-output mappings. If you see `.crossminify-incomplete` in the export, run a fresh build before deploying.

> Opening an HTML file directly in a browser (`file://`) is not equivalent to serving it over HTTP. Root-relative paths, module imports and fetch requests may behave differently.

<br>

### Minify a file

Select a saved HTML, PHP, CSS, JS, JSON or SVG file. Run **CrossMinify: Minify file** from the Command Palette, editor context menu or Explorer. Enable **Minification › SVG** to minify an SVG.

For example, `theme.css` produces `theme.min.css` beside it. The notification shows the size change and offers **Open file**.

<details>
<summary>Destination conflicts and file rules</summary>

- The output path must be free. CrossMinify rejects `.min` inputs, disabled formats and files matched by **Preserve files**, **Skip minification** or **Omit**.
- Test filename-sensitive code with its original dependencies before substituting the file. Compile constants apply only to the selected file. Use consistent values across the site.
- Project builds apply the normal rules to existing `.min` files. [`regenerateMinAliases`](#advanced-contracts) can regenerate eligible aliases from their original counterparts.

</details>

<br>

<a name="how-to-guides"></a>

## 🛠 How-to guides

### Development code removal

The default constant is `window.PRODUCTION = true`. CrossMinify substitutes it during minification. With the default, the example in [JavaScript optimization](#javascript-optimization) reduces to `startShop();`.

1. Enable **Minification › JavaScript**.
2. Under **JavaScript › Development Code Removal**, use the default or select **Add item** for a project constant.
3. Enter `NAME = value` or `OBJECT.NAME = value`. The saved list replaces the defaults. An empty list disables substitution.

The equivalent workspace setting uses a list:

```json
{
  "crossminify.javascript.developmentCodeRemoval": ["window.PRODUCTION = true"]
}
```

<details>
<summary>Accepted values, conflicts and precedence</summary>

Values can be JSON strings, finite numbers, booleans or `null`. Examples include `__DEV__ = false` and `TIMEOUT = 80`. **Reset Setting** restores the default.

- **Where substitution applies.** Terser handles classic scripts, modules and supported scripts embedded in HTML or PHP. Local bindings retain their own values. Preserved files and JavaScript interleaved with PHP instructions are protected.
- **Conflicts.** A declaration, write or unresolved access that could change the flag can suppress a default. An explicit conflicting value produces an error.
- **Precedence.** For project builds, Terser’s custom `compress.global_defs` takes precedence for the same key. **Minify file** checks the selected file and uses the native list.

See [existing settings keys](#existing-settings-keys) for the legacy key.

</details>

<br>

### Cross-file example

With **Obfuscation › Identifiers** enabled, the example build gives `product-card` the same new name in markup, a PHP template, a stylesheet and a DOM selector.

```diff
  index.html
- <p class="product-card">Product</p>
+ <p class="m0">Product</p>

  card.php
- <article class="product-card"><?php echo "Product"; ?></article>
+ <article class="m0"><?php echo "Product"; ?></article>

  theme.css
- .product-card{color:red}
+ .m0{color:red}

  app.js
- document.querySelector(".product-card")
+ document.querySelector(".m0")
```

CrossMinify preserves public anchors, such as `#contact`, and can preserve a class if it cannot resolve a selector such as `document.querySelector(getSelector())`. Use [**Keep identifiers**](#obfuscation-settings) when code outside the export depends on a name. Enter `product-card` for `.product-card`.

<br>

### File and directory guides

#### Rename a resource and move it

Enable **File renaming** and add `assets/banner.png` under **Selected files**.

```json
{
  "crossminify.obfuscation.fileRenaming": true,
  "crossminify.obfuscation.selectedFiles": ["assets/banner.png"],
  "crossminify.obfuscation.layout": "compact",
  "crossminify.exclusions.keepPaths": ["public/**"]
}
```

| Layout | Image path in this build | Protected badge |
| --- | --- | --- |
| **Original** (default) | `assets/xz1q.png` | `public/badge.png` |
| **Compact** | `vv58/xz1q.png` | `public/badge.png` |
| **Flat** | `xz1q.png` | `public/badge.png` |

In the Compact build, `src="./assets/banner.png"` becomes `src="./vv58/xz1q.png"`. Select the `referenced` scope to include candidates found through project references. Check external URLs before changing the scope. See [eligible resources and stable names](#project-layout).

<br>

#### Compare layouts without changing the filename

In the [directory figure](#directory-restructuring), CrossMinify resolves the members of an image group and moves them together. The filename `hero.png` is the same in all three exports.

<details>
<summary>Source and settings for the directory figure</summary>

Create `images/hero.png`, `images/detail.png` and `brand/logo.png`. On the first page, use:

```html
<p id="entryNode" data-file-key="hero">Ready</p>
<img src="/brand/logo.png" alt="Logo">
<script src="/logic/entry.js"></script>
```

On the second page, use `data-file-key="detail"`. Both pages load `logic/entry.js`:

```js
const node = document.getElementById("entryNode");
fetch(`/images/${node.dataset.fileKey}.png`);
```

```json
{
  "crossminify.obfuscation.fileRenaming": true,
  "crossminify.obfuscation.fileRenamingScope": "referenced",
  "crossminify.obfuscation.layout": "compact",
  "crossminify.obfuscation.identifiers": false,
  "crossminify.minification.javascript": false,
  "crossminify.exclusions.keepPaths": ["brand/logo.png"]
}
```

| Layout | Location of `hero.png` |
| --- | --- |
| Original | `images/hero.png` |
| Compact | `xymt/hero.png` |
| Flat | `hero.png` |

`brand/logo.png` keeps its path in every export. Group moves require a supported dependency pattern and a resolved reference for each member.

</details>

<br>

### Exclusions

| Goal | Setting | Effect in a project build |
| --- | --- | --- |
| Keep a name such as `.cta` | **Keep identifiers** | Preserves the exact identifier across the project. The file can still be minified and other eligible names can change. |
| Keep a file as authored | **Preserve files** | Keeps its bytes and path. Resolved dependencies also keep their paths. |
| Keep a file out of the minifier | **Skip minification** | Skips minification of the entire matched file. The build can still update references or change its path. |
| Keep a URL stable | **Keep paths** | Preserves the original path and allows changes to the contents. |
| Exclude a file from the build | **Omit** | Leaves it out of the export. A recognized reference to it blocks the build. |

Use exact names for **Keep identifiers**, for example `cta` for `.cta`. File rules match case-sensitive paths relative to the project root, using `/` separators.

| Pattern | Matches |
| --- | --- |
| `extras.css` | That file at the project root. |
| `*.js` | JavaScript files at the root only. |
| `**/*.js` | JavaScript files at any depth, including the root. |
| `public/**` | Files under `public/` at any depth. |

`?` matches one character within a path segment. Character classes, brace expansions and negation are not supported.

```json
{
  "crossminify.obfuscation.keepIdentifiers": ["cta"],
  "crossminify.exclusions.skipMinification": ["extras.css"],
  "crossminify.exclusions.keepPaths": ["brand/logo.png"],
  "crossminify.exclusions.omit": ["draft.txt"]
}
```

<a name="what-enters-the-export"></a>

<details>
<summary>What enters the export?</summary>

- **Regular files** are included by default. CrossMinify can minify the six supported formats and copies other resources as authored. Inclusion, minification and renaming are independent.
- **Inventory exclusions** cover hidden inputs, recognized credentials and private keys, development files, unsupported executable and template sources, dependency directories, source maps and symlinks. Public exceptions such as `.htaccess` and `.well-known` remain eligible.

Start with a deployment-only folder and review the export for confidential files. See [default preservation rules](#default-preservation-rules) for the preset list and reset behavior.

</details>

<br>

<a name="settings-reference"></a>

## ⚙ Settings reference

Run **CrossMinify: Open settings**, or search VS Code Settings for `@ext:mebiusagency.crossminify`. Use workspace settings for one project and folder settings for a specific folder in a multi-root workspace.

In `settings.json`, add the `crossminify.` prefix to any abbreviated key below. For example, `minification.SVG` becomes `crossminify.minification.SVG`.

[Optimization profiles](#optimization-profiles) · [Minification and language options](#minification-and-language-options) · [Identifier and file options](#identifier-and-file-options) · [Exclusion settings](#exclusion-settings) · [Advanced engine options](#advanced-engine-options) · [Existing settings keys](#existing-settings-keys)

<br>

<a name="settings"></a>

### Optimization profiles

`crossminify.profile` defaults to `balanced`. Think of it as a starting point. Explicit language settings take precedence, followed by compatible advanced engine options.

| Profile | HTML defaults | CSS and JavaScript defaults |
| --- | --- | --- |
| `safe` | Keep whitespace and comments, quoted attributes and full boolean attributes. | Standard CSS and JavaScript. |
| `balanced` (default) | Collapse eligible whitespace and boolean attributes, remove ordinary comments and keep attribute quotes. | Standard CSS and JavaScript. |
| `advanced` | Balanced behavior with eligible attribute quotes removed. | Advanced CSS and thorough JavaScript compression. |

Profiles set minification defaults. They do not turn off project-wide identifier obfuscation or change the file renaming setting. To isolate either transformation, use its own switch under **Obfuscation**. Test the export with its dependencies after changing a profile.

<br>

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

<br>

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

<br>

#### CSS optimization

| Key | Default | Effect |
| --- | --- | --- |
| `css.optimization` | `profile` | `profile` inherits the profile. `standard` applies basic minification. `advanced` can also merge compatible rules in a project build. |

For example, given two compatible `.card` rules, Standard keeps the rules separate and Advanced can combine them.

```diff
- .card{display:block}.card{color:red}
+ .card{display:block;color:red}
```

<br>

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

<br>

### Identifier and file options

These options apply to project builds.

<br>

#### Obfuscation settings

| Key | Default | Effect |
| --- | --- | --- |
| `obfuscation.identifiers` | `true` | Mangle eligible private project identifiers and update their recognized references. |
| `obfuscation.keepIdentifiers` | `[]` | Preserve exact identifier names across the project. Enter `cta` for `.cta` or `--brand-color` for a custom property. |

<br>

#### Files and folders

Enable **File renaming** before configuring which paths may change and where they land.

| Key | Default | Effect |
| --- | --- | --- |
| `obfuscation.fileRenaming` | `false` | Rename eligible paths and update recognized references. |
| `obfuscation.fileRenamingScope` | `selected` | `selected` considers explicitly selected files. `referenced` also finds candidates through recognized project references. |
| `obfuscation.selectedFiles` | `[]` | List project-relative files, for example `assets/banner.png`. |
| `obfuscation.layout` | `original` | `original` keeps folders, `compact` shortens eligible folders and `flat` moves eligible files to the export root. |
| `obfuscation.selectedFolders` | `[]` | Select eligible folders without subfolders for Compact, for example `media/tiles`. Files in a moved group keep their names. |

The [file and directory guide](#file-and-directory-guides) shows the path and reference before and after the build.

<br>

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

<br>

### Exclusion settings

| Key | Default | Effect |
| --- | --- | --- |
| `exclusions.preserve` | [Default patterns](#default-preservation-rules) | Copy matching files with their original bytes and paths. Resolved dependencies also keep their paths. |
| `exclusions.skipMinification` | `[]` | Skip the minifier for each matching file. Project builds can still rename paths or rewrite references. |
| `exclusions.keepPaths` | `[]` | Keep matching files at their original paths and allow content changes. |
| `exclusions.omit` | `[]` | Leave matching files out of the export. This rule takes precedence over Preserve files. |

See the [exclusion guide](#exclusions) for example glob patterns and a workspace configuration.

<br>

#### Default preservation rules

VS Code prefills **Preserve files** with `.htaccess`, `web.config`, `robots.txt`, `sitemap*.xml`, `manifest.json`, `*.webmanifest` and `.well-known/**`.

Editing the setting replaces the list. **Reset Setting** restores it. The Output channel and private report list the effective patterns, their scope and the matching files.

CrossMinify follows recognized references in public metadata and supported static markup. Unknown executable content or server rules can require broader preservation.

<br>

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

URL and color protections apply with advanced options enabled. The standalone command limits overrides to preserve external dependencies. **Show details** lists any skipped options.

<details>
<summary>Command scope and protection limits</summary>

- **Both commands** use the global profile, language switches and options, JavaScript controls and compatible custom JSON engine options.
- **Minify file** reports an error for a file matched by **Preserve files**, **Skip minification** or **Omit**. In a workspace, patterns match paths relative to the project folder. Outside a workspace, they match the filename.
- **Project builds** also use Obfuscation, Files & folders, Renaming, Keep paths and Advanced project contracts.

**Minify file** keeps HTML text spacing and SVG drawing commands. It compacts PHP tokens and keeps CSS rules separate. For JavaScript it preserves global names, module interfaces, function and class names, and object property names. Enable standalone SVG minification under **Minification › SVG**.

> **Minification and renaming are independent.** A project build can still rewrite references in files with minification disabled.

</details>

<details>
<summary>Embedded scripts, CSS math and text spacing</summary>

- **Embedded styles and scripts.** Existing `crossminify.advanced.html` settings carry over from HTML Minifier Next. Embedded CSS and JavaScript use CrossMinify's configured engines. The HTML minifier disables URL rewriting, inline SVG optimization, and script or stylesheet merging to preserve dependencies and element boundaries.
- **CSS math.** CrossMinify can compact supported multiline custom-property math in stylesheets, style elements and style attributes. It preserves numeric spellings, units, operators and variable names, and keeps a space at each edge of a `var()` fallback where one was present. Values with comments, strings, escapes or unrecognized tokens stay untouched by this pass.
- **HTML text spacing.** Whitespace collapse respects recognized `white-space` and `white-space-collapse` declarations in local stylesheets, style elements and style attributes, including where the property is inherited.

</details>

<br>

### Existing settings keys

| Older key | Default | Current key or behavior |
| --- | --- | --- |
| `crossminify.javascript.compileConstants` | `["window.PRODUCTION = true"]` | `crossminify.javascript.developmentCodeRemoval` |
| `crossminify.minification.svg` | `false` | `crossminify.minification.SVG` |
| `crossminify.obfuscation.privateAssets` | `[]` | `crossminify.obfuscation.selectedFiles` |
| `crossminify.obfuscation.privateDirectoryFamilies` | `[]` | `crossminify.obfuscation.selectedFolders` |
| `crossminify.assets.additionalBinaryExtensions` | `[]` | Still classifies eligible files. CrossMinify can also detect binary content from bytes. |

Folder settings override workspace settings, which override user settings. At the same scope the current key wins, including an explicit empty list. Move legacy entries to the current key in the same `settings.json` to edit them through VS Code's current control.

VS Code derives some labels from key names. It displays **Development Code Removal** and may show **Crossminify** in key-derived categories. The SVG key uses uppercase letters so its label reads **SVG**.

<br>

<a name="transformation-reference"></a>
<a name="technical-documentation"></a>

## 🔎 Transformation reference

Check which transformations apply to your site and which dependencies can keep a name or path in place.

[What CrossMinify does](#what-crossminify-does) · [Automatic project analysis](#automatic-project-analysis) · [Project layout](#project-layout) · [Advanced contracts](#advanced-contracts) · [Scope and compatibility](#scope-and-compatibility)

<br>

### What CrossMinify does

| Feature | Behavior |
| --- | --- |
| HTML | Compact markup with configurable comments and attribute quotes. |
| PHP | Compact token spacing and minify HTML in complete PHP pages while preserving significant PHP tokens. |
| CSS | Compress styles while preserving relative URLs and exact recognized colors, including in custom properties and embedded styles. |
| JavaScript | Compress with Terser, shorten eligible bindings, and remove branches disabled by configured constants. |
| JSON | Remove whitespace while preserving exact numbers, strings and key order. |
| SVG | Optionally compact XML formatting and shorten supported path commands without changing the geometry. |
| Cross-file identifiers | Synchronize supported classes, IDs, custom properties, keyframes, DOM selectors, ARIA references and dictionary keys. [Advanced contracts](#advanced-contracts) cover additional names such as private attributes and font families. |
| Resource paths | Rename or relocate eligible resources, update recognized references, and check for collisions. |
| Media | Copy binary files byte for byte, with optional path renaming. |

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

<br>

### Automatic project analysis

CrossMinify checks supported relationships across markup, scripts, PHP templates and resource paths. It preserves a name or path when it cannot coordinate the references safely.

<details>
<summary>JavaScript, DOM selectors and shared bindings</summary>

#### JavaScript and DOM references

- **Script relationships.** CrossMinify follows local module chains, named reexports and compatible companion scripts in analyzed documents.
- **Fetch URLs.** Supported top-level calls can resolve finite local URLs through immutable imports, earlier classic scripts loaded in parser order or shared variables assigned before the request. Shared assignments must resolve consistently across consuming pages.
- **Document paths.** Root-relative paths can resolve consistently across pages in different directories. An ambiguous document base preserves affected relative paths.
- **Selectors.** Supported DOM selector calls can follow bounded concatenations and templates with one conditional. CrossMinify keeps the original condition at its evaluation site.

<br>

#### JavaScript names and properties

- **Shared private globals.** Classic scripts can share functions, variables and constants with other classic scripts, local modules and static HTML or PHP script blocks. Eligible declarations, reads and writes change together. Local shadows and shorthand property keys are handled separately.
- **Preserved names.** Imports and exports, public or exposed names, names used through ambiguous event handler scopes, and bindings on pages that load unknown executable code stay intact. Use **Keep identifiers** for names that consumers outside the export depend on.
- **Local object properties.** Shorter names are possible when every use of a local object literal is a known property read. Two bindings can receive different names for identical source properties. Escaped objects, reflective and dynamic access, and properties reserved by settings are preserved.

The private report records global and scoped mappings and explains preserved candidates.

</details>

<details>
<summary>PHP templates, partials and private PHP names</summary>

#### PHP templates and partials

- **Recognized output.** Analysis covers supported assignments, finite branches, local JSON reads, literal-key output and static SVG inclusion.
- **Local partials.** Includes in ordinary HTML containers can contribute identifiers, links and images from balanced partials. Entry templates can choose from a finite set of markup variants and include further partials by literal local paths.
- **Resource paths.** Root-relative links and images can follow relocation. Include paths and resources read through relative URLs in a partial stay in place. Unknown executable markup or unresolved resource paths can prevent a rewrite.

<br>

#### Private PHP names

- **Local variables.** Direct assignments in named functions or methods can receive shorter names. CrossMinify keeps parameter names for named arguments. Reflection, dynamic variables, includes and capturing closures preserve the function's locals.
- **Associative arrays.** Top-level keys in local array literals can change when all accesses use known string offsets. Returned arrays, dynamic lookups and external consumers preserve those keys.
- **Private instance methods.** In an isolated PHP source, private methods on final classes can change when all tracked calls use direct `$this` dispatch. Public methods, dynamic dispatch and method introspection preserve names.

</details>

<br>

#### Dictionary keys

**PHP and JavaScript.** CrossMinify can infer shared top-level keys when a supported PHP loader and a JavaScript reader use the same local dictionaries. Automatic inference for this case requires one analyzed document and one local JavaScript consumer.

**Independent JavaScript readers.** Nested keys can change when readers load the same dictionaries and each tracked read follows a static path to a scalar value. CrossMinify checks each reader and key path. It preserves names shared across distinct object branches and keys read through a container whose uses it cannot trace.

<br>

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

<br>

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

The build checks these relationships again at the output paths. Original and Compact keep companion directories relative to their media. Flat moves eligible groups to the root and updates the relative paths.

**CSS and selector checks.** Local or embedded CSS can test attribute presence and unrelated values. A selector comparing an asset URL attribute value, or CSS that could access it in an unresolved way, preserves the derived media group.

A bounded image selector can preserve only the images it reaches and their companions. For example, `picture img` or `.gallery img` in supported static markup or bounded PHP can protect those images while an unrelated logo moves. Unknown DOM reparenting and changes to a selector's ancestor class protect more candidates.

<br>

#### Other supported relocations

- **Relative fetch requests.** Bounded `fetch()` calls in local scripts use the HTML document's URL base. Eligible forms include literals, conditional alternatives, single-use local string initializers and templates with one bounded conditional. The original condition is evaluated once. Recognized navigation changes and URL introspection preserve affected resources.
- **Standalone SVG.** Compact and Flat can move an SVG with supported local references and verify outgoing paths against its destination. An explicit XML base, executable markup or unsupported presentation URLs keeps the image at its original location.
- **Classic scripts.** A proven `new URL` expression can use `document.currentScript.src` solely as the base for a local directory. CrossMinify adjusts the relative directory operand to retain the resolved URL, including under a deployment subdirectory. A script that directly observes its own URL stays in place.
- **Private dictionaries.** Compact and Flat can move and rename a complete private dictionary directory with compatible JavaScript and PHP readers. Finite selectors are rewritten at the read. An open navigation selector can use a compact same-origin pathname lookup when the request uses the script's project root and the consumer only parses the JSON body. Known dictionaries use the exported paths. Unmatched inputs issue their original request, and other possible JSON targets keep their paths. Explicit directory contracts retain basenames.
- **PHP literals and structured data.** Literal PHP reads of local JSON and inline SVG can follow the same relocation plan as JavaScript and markup. Schema.org media URLs in JSON-LD can follow relocation when a canonical page URL and a page or WebSite declaration establish the origin and mount. PHP canonicals using a proven request path require a matching WebSite declaration. Page URLs, JSON-LD identities, external URLs and ambiguous URLs keep their original references. Query strings and fragments are retained.
- **Social sharing metadata.** Open Graph image, video and audio URLs (including URL and secure URL variants) and supported Twitter Card media URLs can follow file renaming and directory relocation when a canonical page URL or Open Graph page identity establishes the site origin and mount. CrossMinify preserves query strings and fragments, external URLs, page identities, unknown metadata and assets whose references cannot be safely updated.

</details>

<details>
<summary>Deterministic signatures and collisions</summary>

#### Stable names and collisions

File stems and eligible Compact folders use a SHA-256 signature of the original project-relative path with normalized separators. The default signature uses four lowercase base-36 characters. Derived media share the source file's signature to preserve the stem relationship. Pathname expressions and explicit directory contracts can require the original relative structure.

- **Collisions.** CrossMinify allocates signatures in deterministic order and checks existing paths case-insensitively, including occupied directories and Windows device names. A conflict extends the signature one character at a time. The report lists the original path, the conflict and the final allocation.
- **Stability.** Unrelated file additions, removals and content changes keep the signature stable. Adding or removing a conflicting candidate can change who gets the shorter prefix. A new source path, dependency group or layout can change the destination or the collisions considered.

</details>

<br>

### Advanced contracts

Use `crossminify.options` to declare an audited project relationship that CrossMinify cannot infer. Boolean options default to `false` and lists default to `[]`. Check the paths and consumers when declaring relationships manually.

<br>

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

<br>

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

<br>

#### Templates and runtime URLs

| Contract | Effect |
| --- | --- |
| `assumeClosedWorld` | Declare that excluded templates, opaque PHP and unsupported markup introduce no hidden references. This relaxes conservative checks. |
| `trustedPhpTemplates` | Apply that PHP assumption to specific audited files or project-relative patterns, for example `views/**/*.php`. Dynamic class and ID attributes and other unsupported markup stay protected. |
| `dynamicAssetPaths` | List every local path unresolved runtime URLs may use, for example `media/**`. Matching paths and the locations of dynamic consumers are protected. Other static candidates still undergo the normal graph checks. Unknown modules, external code and unaudited PHP remain blockers. |
| `assetUrlAttributes` | Declare extra attributes containing resource URLs, such as `data-image`. Names ending in `srcset` can contain image URLs with descriptors. |

<br>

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

<br>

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

<br>

### Scope and compatibility

| Requirement | Supported |
| --- | --- |
| Sites | Local UTF-8 static sites and PHP projects with supported templates and references. |
| VS Code | Desktop version 1.101.0 or later. |
| OS | Windows x64, Linux x64 and macOS on Intel or Apple Silicon. |
| Workspace | Trusted local folders. |
| Engines | Included in the extension. A separate Node.js or npm installation is unnecessary. |

<details>
<summary>Static-analysis limits and source integrity</summary>

#### Supported projects

CrossMinify analyzes local UTF-8 static sites and PHP projects, including standalone JSON or SVG folders with no HTML entry page. PHP support depends on the [template patterns](#php-templates-and-partials) and references that static analysis can resolve. Use a deployment-only folder and review the exported files and exclusions. Unknown formats can be copied without conversion.

- **Static analysis limits.** Dynamic code, external libraries, templates, reflection, service workers, generated selectors and server routing can have effects that static analysis cannot prove.
- **Deployment.** Local Subresource Integrity attributes require an unmodified target; a project build stops if it cannot establish that the referenced file is preserved. Source maps and surviving source map directives are not supported in production output. See [troubleshooting](#troubleshooting).
- **Obfuscation.** Identifier mangling makes source names harder to read. Encryption and access control are separate mechanisms.

<br>

#### Fidelity and source integrity

- **Colors.** Every profile disables CSS color conversions and numeric rounding, including with advanced engine options. CrossMinify compares the ordered tokens and contexts of recognized color-sensitive declarations. It restores exact source values when safe and reduces optimization or preserves formatting when the audit cannot establish equivalence. The report records these fallbacks. Runtime rendering outside recognized contexts still needs verification.
- **Original files.** Project builds verify SHA-256 hashes before and after export. Changes to content or file identity cancel the build. Timestamp-only updates are allowed. Processing stays local and leaves the original files intact. Static analysis runs without executing the website or adding a runtime decoder.

</details>

<br>

<a name="build-report-and-troubleshooting"></a>

## 📋 Build report and troubleshooting

### Build report

After a build, open **View › Output** and select **CrossMinify** for the summary. Use **Open report** in the build notification for the mappings and per-file details.

The [build output](#build-output) shows a real website validation. The private JSON report explains the summary file by file. These selected fields come from the separate, reproducible [Compact build example](#rename-a-resource-and-move-it):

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

**Path changes** count each file once in `changedPaths`. The same file can appear in both `renamedFiles` (basename changed) and `movedFiles` (directory changed).

**Size figures** measure uncompressed bytes. The headline minification percentage covers **web text**, including every exported HTML, PHP, CSS, JS, JSON and SVG file, even if preserved or unchanged. The project total also includes media and other resources. In the Compact example, the web-text reduction is 10.7%, while the entire export is 7.6% smaller. Network transfer and page speed are separate measurements.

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

<br>

### Troubleshooting

| What you see | Where to look |
| --- | --- |
| A class or path stayed unchanged | Review preserved identifiers or preserved file candidates in the report. An unresolved selector, external consumer or public route can preserve a candidate. |
| A reference is flagged | Check `dependencyIssues` for missing, excluded or differently cased inputs, or for a relocation rejected during export. Check external URLs and runtime paths separately. |
| Output looks or behaves differently | Serve the export with its intended dependencies and paths. Try the **safe** profile for minification, or use the separate [identifier, file and exclusion settings](#identifier-and-file-options) to isolate another transformation. |
| Subresource Integrity error | Add the referenced local file to **Preserve files** to keep its original bytes and path. If the file needs to change, handle its integrity hashes separately in your deployment workflow. |
| Source map error | Use production inputs without source map directives and disable any source-map generation options. Preserve files and Skip minification do not bypass this check. |
| The command will not run | Trust the folder, save changes and check the Output channel. For Minify file, check the selected format, exclusions and existing sibling destination. |
| The export has an incomplete marker | Run a fresh build. Deploy only the completed export. |

<br>

<a name="support"></a>

## 💬 Support

Report issues or ask for help through [GitHub Issues](https://github.com/mebiusagency/crossminify/issues). Include:

- CrossMinify and VS Code versions, and your operating system.
- Relevant settings and a small reproduction.

Remove private names and paths before sharing reports. Report suspected security vulnerabilities privately through [MEBIUS Agency](https://mebius.cc/), not through public issues. Do not send sensitive project data.

CrossMinify runs locally, requires no account and sends no telemetry. VS Code, distribution platforms and optional external support or payment services have their own privacy terms.

<br>

<a name="license"></a>

## 📄 License

CrossMinify is proprietary software with publicly viewable source code. Personal and commercial use is free for everyone, without a revenue threshold.

| Use | License |
| --- | --- |
| Personal, educational and non-profit use | Free |
| Professional use, including internal workflows and paid client work | Free |
| Use, sale and distribution of your generated websites and files | Free |
| Redistribution or reuse of the CrossMinify engine, or offering its functionality as a third-party product, service, API or white-label solution | [Separate written authorization](https://mebius.cc/) |

All authorized users have the same features, with no activation keys, accounts, telemetry or usage quotas. Donations are voluntary and grant no additional rights unless separately agreed.

You retain your rights in your websites and files. CrossMinify claims no ownership of your input or output. Third-party licenses, mandatory rights and GitHub's platform terms remain unaffected.

[Read the complete license](LICENSE).

<br>

### Third-party components

CrossMinify runs these libraries locally. The VSIX ships the required production dependencies with their own licenses.

| Area | Main libraries |
| --- | --- |
| HTML and PHP | HTML Minifier, parse5 and php-parser |
| CSS | Clean-CSS, PostCSS, postcss-selector-parser and postcss-value-parser |
| JavaScript | Terser, Acorn and eslint-scope |
| JSON and SVG | jsonc-parser and Saxes |

See the exact versions in the [dependency lockfile](package-lock.json) and the bundled license information in the [third-party notices](THIRD-PARTY-NOTICES.md).

Visual Studio Code and VS Code are trademarks of Microsoft Corporation. CrossMinify is an independent extension by MEBIUS Agency.

Copyright © 2026 MEBIUS Agency. All rights reserved.
