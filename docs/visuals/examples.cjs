'use strict';

const assert = require('node:assert/strict');
const { hash } = require('node:crypto');
const { crc32 } = require('node:zlib');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { build } = require('../../build.cjs');
const engines = require('../../engines.cjs');
const { minifyFile } = require('../../single-file.cjs');
const { readSettings } = require('../../settings.cjs');
const { signatureAllocator } = require('../../signatures.cjs');
const { contributes } = require('../../package.json');

const settings = (overrides = {}) => readSettings({ get: (name, fallback) => overrides[name] ?? fallback });
const digest = value => hash('sha256', value);
const bannerPath = 'assets/banner.png';
const banner = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
const drawing = 'M 0 0 L 12 0 L 12 8 Z';
const preciseNumber = '9007199254740993123';
const color = 'oklch(62.35% .193 293.4)';
const sourceFiles = {
  'index.html': '<!doctype html>\n<link rel="stylesheet" href="theme.css">\n<a href="#contact">Contact</a>\n<p class="product-card">Product</p>\n<p id="contact">Write to us</p>\n<img src="./assets/banner.png" alt="Product image">\n<img src="public/badge.png" alt="Public badge">\n<script src="app.js"></script>\n',
  'theme.css': '.product-card { color: red; }\n',
  'app.js': 'document.querySelector(".product-card");\n',
  [bannerPath]: banner,
  'public/badge.png': banner,
  'robots.txt': 'User-agent: *\nDisallow:\n',
  'metadata.json': '{ "title" : "Product" }\n',
  'draft.txt': 'Internal draft\n',
};
const projectSettings = {
  'obfuscation.fileRenaming': true,
  'obfuscation.selectedFiles': [bannerPath],
  'exclusions.keepPaths': ['public/**'],
  'exclusions.skipMinification': ['metadata.json'],
  'exclusions.omit': ['draft.txt'],
};

async function writeProject(root, files) {
  for (const [file, contents] of Object.entries(files)) {
    const target = path.join(root, file);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, contents);
  }
}

async function examples() {
  // Verify every chunk of the synthetic PNG before checking binary fidelity.
  for (let offset = 8; offset < banner.length;) {
    const end = offset + 8 + banner.readUInt32BE(offset);
    assert.equal(banner.readUInt32BE(end), crc32(banner.subarray(offset + 4, end)));
    offset = end + 4;
  }
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'crossminify-docs-'));
  try {
    let count = 0;
    const project = async (files, options) => {
      const root = path.join(temp, 'source-' + ++count);
      const out = root + '-export';
      await writeProject(root, files);
      const report = await build(root, out, engines, settings(options));
      for (const [file, original] of Object.entries(files)) {
        const contents = await fs.readFile(path.join(root, file));
        assert.deepEqual(contents, Buffer.isBuffer(original) ? original : Buffer.from(original), file);
      }
      return { read: file => fs.readFile(path.join(out, file), 'utf8'), bytes: file => fs.readFile(path.join(out, file)), report };
    };
    const source = path.join(temp, 'single');
    const originals = {
      'index.html': '<p title = "Ready">A  B</p>',
      'entry.php': '<?php echo "A  B" ; ?>',
      'theme.css': '.card { color: red; }',
      'app.js': 'window.showNotice ( "Ready" ) ;',
      'data.json': '{ "count" : ' + preciseNumber + ', "text" : "A  B" }',
      'shape.svg': '<svg xmlns="http://www.w3.org/2000/svg"><path d="' + drawing + '"/></svg>',
      'local.js': 'window.render = function(numberOfItems){ return showItems(numberOfItems); };',
      'dev.js': 'if (!window.PRODUCTION) { debug(); } startShop();',
      'fidelity.css': 'p { color: ' + color + '; }',
      'merge.css': '.card { display: block; } .card { color: red; }',
    };
    await writeProject(source, originals);
    const single = {};
    for (const [file, before] of Object.entries(originals)) {
      const result = await minifyFile(path.join(source, file), source, engines, settings({ profile: 'advanced', 'html.attributeQuotes': 'keep', 'minification.SVG': true }));
      const after = await fs.readFile(result.output, 'utf8');
      assert.equal(await fs.readFile(path.join(source, file), 'utf8'), before);
      single[file] = { before, after, output: path.basename(result.output) };
    }
    assert.equal(single['index.html'].after, '<p title="Ready">A  B</p>');
    assert.equal(single['entry.php'].after, '<?php echo"A  B";?>');
    assert.equal(single['theme.css'].after, '.card{color:red}');
    assert.match(single['app.js'].after, /^window\.showNotice\("Ready"\);?$/);
    assert.equal(single['data.json'].after, '{"count":' + preciseNumber + ',"text":"A  B"}');
    assert(single['shape.svg'].after.includes(drawing));
    assert.match(single['local.js'].after, /function\(n\)\{return showItems\(n\)\}/);
    assert.equal(single['dev.js'].after, 'startShop();');
    assert(single['fidelity.css'].after.includes(color));
    assert.equal(single['merge.css'].after, '.card{display:block}.card{color:red}');

    const compactExamples = await project(
      { 'index.html': '<link rel="stylesheet" href="merge.css"><img src="shape.svg" alt="Shape">', 'merge.css': originals['merge.css'], 'shape.svg': originals['shape.svg'] },
      { profile: 'advanced', 'minification.SVG': true, 'obfuscation.identifiers': false },
    );
    const mergedCss = await compactExamples.read('merge.css');
    assert.equal(mergedCss, '.card{display:block;color:red}');
    const compactDrawing = (await compactExamples.read('shape.svg')).match(/d="([^"]+)"/)[1];
    assert.equal(compactDrawing, 'M0 0H12V8Z');

    const crossFiles = {
      'index.html': '<!doctype html><link rel="stylesheet" href="theme.css"><p class="product-card">Product</p><a href="#contact">Contact</a><p id="contact"></p><script src="app.js"></script>',
      'theme.css': '.product-card{color:red}',
      'app.js': 'document.querySelector(".product-card")',
    };
    const noMinify = { 'minification.html': false, 'minification.css': false, 'minification.javascript': false };
    const cross = await project(crossFiles, noMinify);
    const graph = cross.report.resourceDependencies;
    for (const target of ['theme.css', 'app.js']) {
      assert(graph.some(edge => edge.from === 'index.html' && edge.target === target), target);
    }
    const mapped = cross.report.map['product-card'];
    assert.equal(mapped, 'm0');
    assert.match(await cross.read('index.html'), /class="m0".*id="contact"/);
    assert.equal(await cross.read('theme.css'), '.m0{color:red}');
    assert.equal(await cross.read('app.js'), 'document.querySelector(".m0")');
    const unknown = await project({ ...crossFiles, 'app.js': 'document.querySelector(getSelector())' }, noMinify);
    assert.equal(unknown.report.map['product-card'], undefined);
    assert.match(await unknown.read('index.html'), /class="product-card"/);

    const layouts = {}, layoutReferences = {};
    let syntheticReport;
    let binary;
    for (const [layout, expected] of Object.entries({ original: 'assets/xz1q.png', compact: 'vv58/xz1q.png', flat: 'xz1q.png' })) {
      const result = await project(sourceFiles, { ...projectSettings, 'obfuscation.layout': layout });
      const { report } = result;
      assert.equal(report.fileMap[bannerPath], expected, JSON.stringify(report.skippedFiles));
      const html = await result.read('index.html');
      const reference = html.match(/<img src="([^"]+)" alt="Product image"/)?.[1];
      assert.equal(reference, './' + expected);
      layoutReferences[layout] = reference;
      assert.deepEqual(await result.bytes(expected), banner);
      assert.deepEqual(await result.bytes('public/badge.png'), banner);
      assert.equal(await result.read('robots.txt'), sourceFiles['robots.txt']);
      assert.equal(await result.read('metadata.json'), sourceFiles['metadata.json']);
      assert(report.keepPaths.some(file => file.replaceAll(path.sep, '/') === 'public/badge.png'));
      assert(report.preserved.includes('robots.txt'));
      assert(report.omitted.includes('draft.txt'));
      await assert.rejects(result.bytes('draft.txt'), { code: 'ENOENT' });
      layouts[layout] = expected;
      if (layout === 'compact') {
        syntheticReport = report;
        binary = { source: digest(banner), output: digest(await result.bytes(expected)), bytes: banner.length };
      }
    }
    assert.equal(syntheticReport.map['product-card'], 'm0');
    const { fileDetails, summary } = syntheticReport;
    for (const field of ['sourceBytes', 'outputBytes']) {
      assert.equal(summary[field], fileDetails.reduce((sum, file) => sum + file[field], 0));
      assert.equal(summary[field], summary.webText[field] + summary.otherFiles[field]);
    }
    assert.equal(syntheticReport.changedPaths, 1);
    assert.equal(syntheticReport.renamedFiles, 1);
    assert.equal(syntheticReport.movedFiles, 1);

    const allocator = signatureAllocator(new Set(['assets/xz1q.png']));
    const [collisionPath] = allocator.allocate(bannerPath, 'file', stem => ['assets/' + stem + '.png']);
    assert.match(collisionPath, /^assets\/xz1q[a-z0-9]\.png$/);
    const moreBinary = await project(
      { 'index.html': '<script src="loader.js"></script>', 'loader.js': 'fetch("assets/model.payload")', 'assets/model.payload': Buffer.from([0, 3, 10, 255]), 'notes.txt': 'Regular text' },
      { 'obfuscation.fileRenaming': true, 'obfuscation.fileRenamingScope': 'referenced' },
    );
    const renamedBinary = moreBinary.report.fileMap['assets/model.payload'];
    assert(renamedBinary && renamedBinary.endsWith('.payload'));
    assert.deepEqual(await moreBinary.bytes(renamedBinary), Buffer.from([0, 3, 10, 255]));
    assert.equal(await moreBinary.read('notes.txt'), 'Regular text');

    const settingCount = contributes.configuration.flatMap(group => Object.values(group.properties))
      .filter(setting => setting.included !== false).length;
    assert.equal(settingCount, 36);
    return {
      single, mergedCss, drawing, compactDrawing, preciseNumber, color, mapped,
      bannerPath, layouts, layoutReferences, binary, collisionPath, syntheticReport, graph,
      settingCount,
    };
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}

module.exports = { examples, sourceFiles, projectSettings };

if (require.main === module) {
  examples().then(result => console.log(JSON.stringify(result, null, 2))).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
