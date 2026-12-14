'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { examples } = require('./examples.cjs');

const ink = '#211931', muted = '#524463', line = '#ad9ac4';
const accent = '#693eaa', lilac = '#b58cf2', mist = '#e8dbfa';
const paper = '#fffaff', gold = '#ffc986', mint = '#a5efd9';

const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function board(height, title, description, options = {}) {
  const width = options.width ?? 720;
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
  function group(transform, draw) {
    elements.push('<g transform="' + escape(transform) + '">');
    draw();
    elements.push('</g>');
  }
  function gradient(id, a, b) {
    elements.push('<defs><linearGradient id="' + id + '" x2="1" y2="1" gradientUnits="objectBoundingBox">' +
      '<stop stop-color="' + a + '"/><stop offset="1" stop-color="' + b + '"/></linearGradient></defs>');
  }
  const svg = () => '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height +
    '" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-labelledby="title description">\n' +
    '<title id="title">' + escape(title) + '</title><desc id="description">' + escape(description) +
    '</desc>\n' + elements.map(item => '  ' + item).join('\n') + '\n</svg>\n';
  if (!options.noGround) rect(0, 0, width, height, options.fill ?? '#f5f0fc', 14);
  return { add, route, arrow, rect, dot, label, center, code, codeCenter, group, gradient, svg };
}

// Sheets and folders use their own scales so jobs can be recognized by shape.
function sheet(c, x, y, scale = 1, options = {}) {
  const { color = accent, compact = false, pictogram = 'code' } = options;
  c.group('translate(' + x + ' ' + y + ') scale(' + scale + ')', () => {
    c.add('path', { d: 'M6 6h38l22 21v53q0 7-7 7H12q-7 0-7-7Z', fill: '#2a1846', opacity: .14, transform: 'translate(3 5)' });
    c.add('path', { d: 'M6 6h38l22 21v53q0 7-7 7H12q-7 0-7-7Z', fill: paper, stroke: color, 'stroke-width': 2 });
    c.add('path', { d: 'M44 6v16q0 5 5 5h17Z', fill: color, opacity: .28 });
    if (pictogram === 'picture') {
      c.rect(16, 39, 39, 31, mist, 4);
      c.dot(44, 49, 3.5, color);
      c.add('path', { d: 'M18 67l11-12 8 8 6-7 10 11Z', fill: color });
    } else if (pictogram === 'lock') {
      c.add('path', { d: 'M26 50v-5a9 9 0 0 1 18 0v5', fill: 'none', stroke: color, 'stroke-width': 4 });
      c.rect(21, 48, 28, 21, color, 4);
      c.dot(35, 57, 2.7, paper);
    } else if (compact) {
      c.rect(16, 43, 40, 4, color, 2);
      c.rect(16, 52, 33, 4, color, 2);
      c.rect(16, 65, 20, 3, '#d6c6ee', 1.5);
    } else {
      c.rect(16, 40, 23, 3, color, 1.5);
      c.rect(22, 50, 33, 3, '#b8a1db', 1.5);
      c.rect(16, 60, 25, 3, color, 1.5);
      c.rect(22, 70, 28, 3, '#b8a1db', 1.5);
    }
  });
}

function folder(c, x, y, scale = 1, options = {}) {
  const { color = '#b58cf2', dark = '#7451b2', content = true } = options;
  c.group('translate(' + x + ' ' + y + ') scale(' + scale + ')', () => {
    c.add('path', { d: 'M5 24q0-9 10-9h29l13 11h49q8 0 8 8v55q0 7-8 7H14q-9 0-9-9Z', fill: '#301d4b', opacity: .16, transform: 'translate(4 5)' });
    c.add('path', { d: 'M5 24q0-9 10-9h29l13 11h49q8 0 8 8v55q0 7-8 7H14q-9 0-9-9Z', fill: dark });
    if (content) {
      c.group('rotate(-10 41 35)', () => sheet(c, 21, 0, .61, { color: dark }));
      c.group('rotate(10 75 37)', () => sheet(c, 62, 9, .52, { color: dark, pictogram: 'picture' }));
    }
    c.add('path', { d: 'M17 49h91q8 0 7 8l-7 32q-2 7-10 7H15q-9 0-9-9l4-31q1-7 7-7Z', fill: color });
    c.route('M18 55h86', paper);
  });
}

function product(c, x, y, scale = 1, dark = false) {
  c.group('translate(' + x + ' ' + y + ') scale(' + scale + ')', () => {
    c.rect(4, 7, 136, 99, '#180d32', 9);
    c.rect(0, 0, 136, 99, dark ? '#3d2961' : '#fff', 9);
    c.rect(8, 24, 67, 65, dark ? '#7356ac' : '#e8ddfb', 7);
    c.dot(46, 55, 22, dark ? '#9a7ce3' : '#d8c6f7');
    c.add('path', { d: 'M25 67l4-23 32 0 5 23q0 5-6 5H31q-6 0-6-5Z', fill: dark ? mint : '#8760c8' });
    c.add('path', { d: 'M38 46v-6a7 7 0 1 1 14 0v6', fill: 'none', stroke: dark ? mint : '#8760c8', 'stroke-width': 3 });
    c.route('M8 17h120', dark ? '#8b71b7' : '#ded3f1');
    for (const i of [0, 1, 2]) c.dot(12 + i * 7, 9, 2, i === 0 ? lilac : '#bea9db');
    c.rect(84, 36, 36, 5, dark ? '#ddd0ff' : '#6a479b', 2);
    c.rect(84, 48, 28, 3, dark ? '#9681c3' : '#b9a2d8', 1);
    c.rect(84, 56, 32, 3, dark ? '#9681c3' : '#b9a2d8', 1);
    c.rect(84, 69, 37, 11, dark ? mint : '#cfb9f4', 4);
  });
}

function banner(logo) {
  const c = board(198, 'CrossMinify. Ship a lighter site.', 'Minify files and build sites in VS Code.', { width: 792, noGround: true });
  c.gradient('hero', '#181325', '#342057');
  c.rect(0, 0, 792, 198, 'url(#hero)', 0);
  c.add('circle', { cx: 678, cy: 117, r: 113, fill: '#664398', opacity: .23 });
  c.add('circle', { cx: 678, cy: 117, r: 88, fill: 'none', stroke: '#c4a4fd', 'stroke-width': 1, opacity: .31 });
  c.add('circle', { cx: 678, cy: 117, r: 69, fill: 'none', stroke: '#c4a4fd', 'stroke-width': 1, opacity: .21 });
  for (const [x, y, r] of [[506, 64, 3], [718, 34, 3], [748, 102, 3], [583, 154, 2], [761, 156, 2]]) c.dot(x, y, r, lilac);
  c.rect(39, 40, 89, 89, '#34274b', 12);
  c.add('image', { x: 43, y: 44, width: 81, height: 81, href: 'data:image/png;base64,' + logo });
  c.label(152, 82, 'CrossMinify', { color: '#fbf7ff', size: 53, bold: true });
  c.label(154, 123, 'Ship a lighter site.', { color: '#d8bfff', size: 30, bold: true });
  c.label(155, 155, 'Minify files and build sites in VS Code.', { color: '#e8def5', size: 19 });
  c.group('rotate(-8 569 86)', () => product(c, 511, 42, .88, true));
  c.arrow(628, 68, 660, 78, mint);
  c.group('rotate(10 693 109)', () => {
    folder(c, 635, 85, .96, { color: '#a27beb', dark: '#68449a', content: false });
    sheet(c, 687, 69, .62, { color: '#7871c7', pictogram: 'picture' });
    c.add('path', { d: 'M649 135h90l-5 24q-2 9-9 9h-72q-8 0-8-8Z', fill: '#a27beb' });
    c.route('M652 140h76', '#ede4fc');
  });
  c.add('path', { d: 'M463 174h56m-34 7h66m180-132h23m-17 8h29', fill: 'none', stroke: '#a881e5', opacity: .37 });
  return c.svg();
}

function overview() {
  const c = board(255, 'A file or a whole site', 'One file gains a minified sibling. A project folder gains an adjacent deployable folder and a private report.');
  c.rect(16, 15, 334, 224, '#eee3fc', 16);
  c.rect(370, 15, 334, 224, '#e5f4f0', 16);
  c.center(183, 52, 'One file', { size: 25, bold: true });
  c.center(537, 52, 'Whole site', { size: 25, bold: true });
  sheet(c, 67, 74, 1.06);
  c.arrow(153, 126, 202, 126);
  sheet(c, 211, 76, .93);
  sheet(c, 253, 104, .72, { color: '#117866', compact: true });
  c.rect(248, 175, 66, 26, '#0f6c60', 7);
  c.codeCenter(281, 194, '.min', { color: '#fff', size: 18, bold: true });
  c.center(181, 222, 'In the same folder', { size: 19, color: muted });
  folder(c, 386, 81, .79);
  c.arrow(489, 129, 532, 129, '#236c63');
  folder(c, 534, 82, .91, { color: '#9adeca', dark: '#367a6e' });
  sheet(c, 651, 119, .55, { pictogram: 'lock', color: '#815735' });
  c.center(547, 222, 'Next to the source folder', { size: 19, color: muted });
  return c.svg();
}

function minifyFile(data) {
  const c = board(255, 'Two files in the same folder', 'The source stylesheet stays intact. CrossMinify writes its shorter sibling next to it in the same folder.');
  // The folder tab and front panel enclose both file objects.
  c.add('path', { d: 'M38 65q0-13 13-13h101l31 20h503q10 0 10 12v149H38Z', fill: '#e6d8fa' });
  c.add('path', { d: 'M31 99q0-10 12-10h641q10 0 10 13v131q0 10-13 10H42q-10 0-10-10Z', fill: '#fffaff' });
  c.label(57, 78, 'Same folder', { size: 19, bold: true, color: accent });
  sheet(c, 143, 102, 1.18);
  sheet(c, 472, 112, 1.05, { color: '#117866', compact: true });
  c.arrow(291, 151, 416, 151);
  c.codeCenter(343, 138, 'Minify file', { size: 16, color: muted });
  c.codeCenter(183, 230, 'theme.css', { bold: true, size: 22 });
  c.codeCenter(515, 230, data.single['theme.css'].output, { bold: true, size: 22, color: '#087460' });
  return c.svg();
}

function dependencyGraph(data) {
  const c = board(282, 'Three files agree on the new name', 'An illustrated product card remains the same. HTML, CSS and JavaScript switch together from product-card to the verified shorter name.');
  c.rect(16, 15, 305, 252, '#efe5fb', 18);
  c.rect(399, 15, 305, 252, '#e7f3ef', 18);
  c.arrow(336, 145, 384, 145);
  for (const [x, name, shade] of [[169, 'product-card', accent], [551, data.mapped, '#126f61']]) {
    product(c, x - 73, 24, 1.06);
    c.route('M' + x + ' 130V149', shade);
    c.rect(x - 100, 147, 200, 30, shade, 8);
    c.codeCenter(x, 168, name, { size: 21, bold: true, color: '#fff' });
    c.route('M' + x + ' 177v14m-83 0h166m-166 0v10m83-10v10m83-10v10', shade);
    for (const [i, role] of ['HTML', 'CSS', 'JS'].entries()) {
      const fx = x + (i - 1) * 83;
      sheet(c, fx - 17, 200, .49, { color: shade, compact: true });
      c.center(fx, 259, role, { bold: true, size: 16, color: shade });
    }
  }
  return c.svg();
}

function layout(data) {
  const c = board(250, 'Three ways to place the same file', 'Original keeps the folder, Compact shortens the folder name and Flat places the image at the root.');
  for (const [i, mode] of ['original', 'compact', 'flat'].entries()) {
    const x = 20 + i * 233;
    const dir = path.posix.dirname(data.layouts[mode]);
    c.rect(x, 15, 213, 220, i === 1 ? '#e5f4f0' : '#eee4fa', 15);
    c.center(x + 106, 52, mode[0].toUpperCase() + mode.slice(1), { bold: true, size: 25 });
    folder(c, x + 24, 69, .65, { color: '#c7a8ef', dark: '#7f53bb', content: false });
    c.route('M' + (x + 74) + ' 137v26h' + (i === 2 ? '32' : '71'), accent);
    if (dir !== '.') folder(c, x + 80, 105, .61, { color: '#a0e2ce', dark: '#307b6b', content: false });
    sheet(c, x + (i === 2 ? 103 : 134), 113, .75, { pictogram: 'picture', color: '#117866' });
    c.codeCenter(x + 106, 216, data.layouts[mode], { bold: true, size: 16 });
  }
  return c.svg();
}

function buildReport(data) {
  const c = board(277, 'The export and report sit beside the source folder', 'The original project, deployable folder and private report are siblings. The report measures the actual synthetic build.');
  c.label(32, 42, 'Parent folder', { size: 23, bold: true });
  c.route('M34 59H674M115 59v22M358 59v22M596 59v22');
  folder(c, 58, 76, 1);
  folder(c, 301, 76, 1, { color: '#9adeca', dark: '#367a6e' });
  sheet(c, 564, 77, 1.05, { pictogram: 'lock', color: '#815735' });
  c.codeCenter(115, 206, 'site/', { bold: true, size: 22 });
  c.center(115, 233, 'Source', { size: 19, color: muted });
  c.codeCenter(358, 206, 'site-crossminify-…/', { bold: true, size: 18, color: '#0a705e' });
  c.center(358, 233, 'Deploy', { size: 19, color: '#0a705e' });
  c.codeCenter(596, 206, '…report.json', { bold: true, size: 20, color: '#76512d' });
  c.center(596, 233, 'Private', { size: 19, color: '#76512d' });
  const { sourceBytes, outputBytes } = data.syntheticReport.summary.webText;
  c.codeCenter(596, 256, 'Web text · ' + sourceBytes + ' B → ' + outputBytes + ' B', { size: 14, color: muted });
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

async function render() {
  const data = await examples();
  const logo = (await fs.readFile(path.join(__dirname, '../../icon.png'))).toString('base64');
  const figures = new Map([
    ['banner', banner(logo)], ['overview', overview()], ['minify-file', minifyFile(data)],
    ['fidelity', fidelity(data)], ['dependency-graph', dependencyGraph(data)],
    ['directory-restructuring', layout(data)], ['build-report', buildReport(data)]
  ]);
  const output = path.join(__dirname, 'src');
  await fs.mkdir(output, { recursive: true });
  for (const [name, markup] of figures) {
    const file = path.join(output, name + '.svg');
    if (process.argv.includes('--check')) {
      const checkedIn = (await fs.readFile(file, 'utf8')).replaceAll('\r\n', '\n');
      assert.equal(checkedIn, markup, name + ' differs from the engine fixture');
    } else await fs.writeFile(file, markup);
  }
}

if (require.main === module) render().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
