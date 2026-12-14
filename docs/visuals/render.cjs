'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { examples } = require('./examples.cjs');

const width = 720;
const palette = {
  ground: '#f5f0fc', ink: '#211931', muted: '#524463', line: '#ad9ac4',
  accent: '#693eaa', lilac: '#b58cf2', mist: '#e8dbfa', kept: '#785322'
};
const { ground, ink, muted, line, accent, lilac, mist, kept } = palette;

const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function board(height, title, description) {
  const elements = [];
  function add(tag, attributes, body) {
    const attrs = Object.entries(attributes).map(([name, value]) => name + '="' + escape(value) + '"').join(' ');
    elements.push(body === undefined ? '<' + tag + ' ' + attrs + '/>' : '<' + tag + ' ' + attrs + '>' + escape(body) + '</' + tag + '>');
  }
  const route = (d, color = line, dashed = false) => add('path', {
    d, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linecap': 'round',
    ...(dashed ? { 'stroke-dasharray': '4 5' } : {})
  });
  const arrow = (x1, y1, x2, y2, color = accent) => {
    route('M' + x1 + ' ' + y1 + 'L' + x2 + ' ' + y2, color);
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const wings = [angle - .48, angle + .48].map(a =>
      (x2 - 9 * Math.cos(a)).toFixed(2) + ' ' + (y2 - 9 * Math.sin(a)).toFixed(2));
    route('M' + wings[0] + 'L' + x2 + ' ' + y2 + 'L' + wings[1], color);
  };
  const rect = (x, y, w, h, fill, rx = 6) => add('rect', { x, y, width: w, height: h, fill, rx });
  const dot = (cx, cy, r, fill = accent) => add('circle', { cx, cy, r, fill });
  function label(x, y, value, options = {}) {
    add('text', {
      x, y, fill: options.color ?? ink, 'font-size': options.size ?? 21,
      'font-family': options.mono ? 'Liberation Mono, Consolas, monospace' : 'Liberation Sans, Arial, sans-serif',
      'font-weight': options.bold ? 700 : 400, 'text-anchor': options.align ?? 'start'
    }, value);
  }
  const center = (x, y, value, options = {}) => label(x, y, value, { ...options, align: 'middle' });
  const code = (x, y, value, options = {}) => label(x, y, value, { ...options, mono: true });
  const codeCenter = (x, y, value, options = {}) => center(x, y, value, { ...options, mono: true });
  const svg = () => '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height +
    '" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-labelledby="title description">\n' +
    '<title id="title">' + escape(title) + '</title><desc id="description">' + escape(description) +
    '</desc>\n' + elements.map(item => '  ' + item).join('\n') + '\n</svg>\n';
  rect(0, 0, width, height, ground, 14);
  return { add, route, arrow, rect, dot, label, center, code, codeCenter, svg };
}

function overview() {
  const c = board(284, 'Two build paths', 'Minify file writes a sibling. A project build analyzes relationships, can update names and paths, and exports a separate project and report.');
  c.center(182, 38, 'Single file', { size: 25, bold: true });
  c.center(540, 38, 'Project folder', { size: 25, bold: true });
  c.arrow(182, 53, 182, 150);
  c.arrow(540, 53, 540, 73);
  c.center(540, 97, 'Analyze dependencies', { size: 23, bold: true });
  c.center(540, 124, 'Rewrite identifiers · optional paths', { color: muted, size: 18 });
  c.arrow(540, 132, 540, 150);
  c.rect(66, 154, 588, 40, mist);
  c.center(360, 181, 'Minify supported content', { size: 24, bold: true, color: accent });
  c.arrow(182, 194, 182, 222);
  c.arrow(540, 194, 540, 222);
  c.center(182, 251, 'Sibling .min file', { bold: true, size: 23 });
  c.center(540, 246, 'Deployable folder', { bold: true, size: 23 });
  c.center(540, 270, '+ private report', { color: muted, size: 18 });
  return c.svg();
}

function minifyFile(data) {
  const c = board(164, 'A sibling file', 'The original stylesheet stays in its folder. The minified stylesheet is added beside it.');
  const sample = data.single['theme.css'];
  c.code(37, 39, 'site/', { bold: true });
  c.code(431, 39, 'site/', { bold: true });
  c.route('M47 48V69H70');
  c.route('M441 48V103H464M441 69H464');
  c.code(78, 76, 'theme.css');
  c.code(472, 76, 'theme.css');
  c.code(472, 110, sample.output, { color: accent, bold: true });
  c.arrow(306, 73, 399, 73);
  c.code(36, 142, sample.before, { size: 18, color: muted });
  c.code(430, 142, sample.after, { size: 18, color: muted });
  return c.svg();
}

function fidelity(data) {
  const c = board(211, 'Exact color and geometry', 'The original color expression is unchanged. The two SVG command sequences draw an identical triangle.');
  c.label(38, 40, 'CSS color', { bold: true, size: 24 });
  c.label(382, 40, 'SVG geometry', { bold: true, size: 24 });
  c.route('M351 31V180');
  c.dot(90, 104, 35, data.color);
  c.dot(253, 104, 35, data.color);
  c.arrow(141, 104, 202, 104);
  c.code(39, 177, data.color, { size: 19, color: muted });
  c.add('path', { d: data.drawing, transform: 'translate(398 72) scale(7)', fill: lilac, stroke: ink, 'stroke-width': .28 });
  c.add('path', { d: data.compactDrawing, transform: 'translate(578 72) scale(7)', fill: lilac, stroke: ink, 'stroke-width': .28 });
  c.arrow(502, 104, 551, 104);
  const split = data.drawing.lastIndexOf(' L ');
  c.codeCenter(439, 161, data.drawing.slice(0, split), { size: 16, color: muted });
  c.codeCenter(439, 181, data.drawing.slice(split + 1), { size: 16, color: muted });
  c.codeCenter(620, 170, data.compactDrawing, { size: 17, color: accent });
  return c.svg();
}

function dependencyGraph(data) {
  const c = board(294, 'One mapping across the file graph', 'The HTML document links its CSS and JavaScript. Their class and selector uses follow the same private name mapping.');
  c.codeCenter(360, 45, 'index.html', { bold: true, size: 25 });
  c.arrow(311, 60, 170, 115);
  c.arrow(410, 60, 555, 115);
  c.center(201, 82, 'stylesheet', { color: muted, size: 18 });
  c.center(523, 82, 'script', { color: muted, size: 18 });
  c.codeCenter(151, 145, 'theme.css', { bold: true, size: 24 });
  c.codeCenter(568, 145, 'app.js', { bold: true, size: 24 });
  c.center(360, 113, 'class', { color: accent, size: 20 });
  c.center(151, 173, 'CSS selector', { color: accent, size: 20 });
  c.center(568, 173, 'DOM query', { color: accent, size: 20 });
  c.route('M360 125V224M151 184L271 224M568 184L449 224', accent, true);
  c.rect(187, 225, 346, 42, mist);
  c.codeCenter(310, 253, 'product-card', { bold: true, size: 23 });
  c.arrow(407, 245, 453, 245);
  c.codeCenter(481, 253, data.mapped, { bold: true, size: 23, color: accent });
  return c.svg();
}

function layout(data) {
  const c = board(276, 'Same short filename, three layouts', 'The original project-relative path supplies a stable signature. Layout controls which folder contains the renamed file and references use the resulting path.');
  const shortName = path.posix.basename(data.layouts.original);
  c.code(37, 43, data.bannerPath, { size: 21 });
  c.arrow(271, 36, 318, 36);
  c.center(381, 43, 'SHA-256', { bold: true });
  c.arrow(437, 36, 492, 36);
  c.code(515, 43, path.posix.parse(shortName).name, { color: accent, bold: true, size: 23 });
  c.route('M35 64H685');
  for (const [mode, x] of [['original', 42], ['compact', 275], ['flat', 514]]) {
    const folder = path.posix.dirname(data.layouts[mode]);
    c.label(x, 109, mode[0].toUpperCase() + mode.slice(1), { bold: true, size: 25 });
    c.code(x, 145, 'export/', { color: muted });
    if (folder !== '.') {
      c.route('M' + (x + 8) + ' 153v24h18m2 3v24h18');
      c.code(x + 33, 181, folder + '/');
      c.code(x + 51, 210, shortName, { color: accent, bold: true });
    } else {
      c.route('M' + (x + 8) + ' 153v51h18');
      c.code(x + 33, 210, shortName, { color: accent, bold: true });
    }
  }
  c.arrow(361, 218, 361, 235);
  c.codeCenter(361, 260, 'src="' + data.layoutReferences.compact + '"', { size: 19, color: muted });
  return c.svg();
}

function buildReport(data) {
  const c = board(245, 'Deployment and private report', 'A synthetic export creates adjacent deliverables. The private report gives the original and new paths and measures uncompressed web text bytes.');
  const { sourceBytes, outputBytes } = data.syntheticReport.summary.webText;
  c.route('M44 43V139M44 71H62M44 139H62');
  c.code(73, 76, 'site-export/', { size: 23, bold: true });
  c.label(74, 103, 'Deploy', { color: accent, size: 19 });
  c.code(73, 143, 'site-export.report.json', { size: 18, bold: true });
  c.label(74, 169, 'Private', { color: kept, size: 19 });
  c.label(381, 48, 'Web text', { size: 24, bold: true });
  c.label(381, 82, 'Source', { size: 16, color: muted });
  c.rect(381, 91, 220, 14, '#d2c4e7');
  c.code(615, 104, sourceBytes + ' B', { size: 19 });
  c.label(381, 137, 'Export', { size: 16, color: muted });
  c.rect(381, 146, 220 * outputBytes / sourceBytes, 14, accent);
  c.code(615, 160, outputBytes + ' B', { size: 19, color: accent });
  c.route('M37 190H683');
  c.code(38, 221, data.bannerPath, { size: 21 });
  c.arrow(291, 214, 347, 214);
  c.code(366, 221, data.syntheticReport.fileMap[data.bannerPath], { size: 21, color: accent });
  return c.svg();
}

async function render() {
  const data = await examples();
  const figures = new Map([
    ['overview', overview()], ['minify-file', minifyFile(data)], ['fidelity', fidelity(data)],
    ['dependency-graph', dependencyGraph(data)], ['directory-restructuring', layout(data)],
    ['build-report', buildReport(data)]
  ]);
  const output = path.join(__dirname, 'src');
  await fs.mkdir(output, { recursive: true });
  for (const [name, markup] of figures) {
    const file = path.join(output, name + '.svg');
    if (process.argv.includes('--check')) {
      const checkedIn = (await fs.readFile(file, 'utf8')).replaceAll('\r\n', '\n');
      assert.equal(checkedIn, markup, name + ' differs from the engine fixture');
    }
    else await fs.writeFile(file, markup);
  }
}

if (require.main === module) render().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
