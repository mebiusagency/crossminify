'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { examples } = require('./examples.cjs');

const width = 840;
const themes = {
  ground: '#181325', panel: '#211931', divider: '#423552', accent: '#B58CF2',
  text: '#ECE5F5', muted: '#C3B7D1', neutral: '#726183', kept: '#E8C388',
};
const { ground, panel, divider, accent, text, muted, neutral, kept } = themes;
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function chart(height, title, description) {
  const elements = [];
  const add = (tag, attributes, body) => {
    const attrs = Object.entries(attributes).map(([name, value]) => name + '="' + escape(value) + '"').join(' ');
    elements.push(body === undefined ? '<' + tag + ' ' + attrs + '/>' : '<' + tag + ' ' + attrs + '>' + escape(body) + '</' + tag + '>');
  };
  const rect = (x, y, w, h, fill = panel, stroke = 'none', rx = 10) =>
    add('rect', { x, y, width: w, height: h, fill, stroke, rx });
  const line = (x1, y1, x2, y2, stroke = divider, weight = 1.5) =>
    add('line', { x1, y1, x2, y2, stroke, 'stroke-width': weight });
  const label = (x, y, value, options = {}) =>
    add('text', { x, y, fill: options.color ?? text, 'font-size': options.size ?? 22,
      'font-family': options.mono ? 'Consolas' : 'Segoe UI',
      'font-weight': options.bold ? 700 : 400, 'text-anchor': options.align ?? 'start' }, value);
  const polygon = (points, fill, stroke = 'none', weight = 1) =>
    add('polygon', { points, fill, stroke, 'stroke-width': weight });
  const pathShape = (d, fill, stroke = 'none', weight = 1) =>
    add('path', { d, fill, stroke, 'stroke-width': weight });
  const circle = (cx, cy, r, fill, stroke = 'none') => add('circle', { cx, cy, r, fill, stroke });
  const arrow = (x1, y1, x2, y2, color = accent) => {
    line(x1, y1, x2, y2, color, 2);
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const backX = x2 - 8 * Math.cos(angle), backY = y2 - 8 * Math.sin(angle);
    const crossX = 4 * Math.sin(angle), crossY = -4 * Math.cos(angle);
    polygon([x2 + ',' + y2, (backX + crossX) + ',' + (backY + crossY), (backX - crossX) + ',' + (backY - crossY)].join(' '), color);
  };
  const code = (x, y, value, options = {}) => label(x, y, value, { mono: true, size: 20, ...options });
  const small = (x, y, value, options = {}) => label(x, y, value, { size: 19, color: muted, ...options });
  const strong = (x, y, value, options = {}) => label(x, y, value, { size: 23, bold: true, ...options });
  const center = (x, y, value, options = {}) => label(x, y, value, { align: 'middle', ...options });
  rect(0.5, 0.5, width - 1, height - 1, ground, divider, 20);
  // Two square brackets use the icon's four-to-one stroke proportions.
  pathShape('M32 29H48V34H37V55H48V60H32Z', text);
  pathShape('M68 29H52V34H63V55H52V60H68Z', accent);
  label(86, 54, title, { size: 30, bold: true });
  line(32, 75, 808, 75);
  const svg = () => '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height +
    '" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-labelledby="title description" xml:space="preserve">\n' +
    '<title id="title">' + escape(title) + '</title><desc id="description">' + escape(description) +
    '</desc>\n' + elements.map(item => '  ' + item).join('\n') + '\n</svg>\n';
  return { rect, line, label, arrow, polygon, pathShape, circle, code, small, strong, center, svg };
}

function overview() {
  const c = chart(520, 'Two ways to build', 'The standalone command writes a sibling .min file. A project build analyzes dependencies, transforms the project and writes a private report beside the deployable folder.');
  const columns = [
    { x: 32, title: 'Minify file', source: 'One source file', result: 'Sibling .min file', example: 'theme.min.css' },
    { x: 428, title: 'Project build', source: 'Source project', result: 'Production project + report', example: 'Report beside the build folder' },
  ];
  for (const lane of columns) {
    c.rect(lane.x, 100, 380, 389);
    c.strong(lane.x + 20, 133, lane.title);
    c.small(lane.x + 20, 165, lane.source);
    c.arrow(lane.x + 20, 390, lane.x + 20, 412);
    c.strong(lane.x + 20, 443, lane.result, { color: accent });
    c.small(lane.x + 20, 472, lane.example);
  }
  c.arrow(52, 177, 52, 233);
  c.arrow(448, 176, 448, 190);
  c.rect(448, 194, 340, 32, ground, accent, 6);
  c.small(463, 216, 'Analyze project dependencies', { color: text, bold: true });
  c.arrow(448, 226, 448, 233);
  c.rect(52, 238, 736, 72, ground, neutral);
  c.small(70, 265, 'Shared transformations, controlled by Settings', { bold: true, color: text });
  c.small(70, 292, 'Minification  /  Local JS mangling  /  Development code removal');
  c.line(52, 310, 52, 390, accent, 2);
  c.arrow(448, 311, 448, 323);
  c.rect(448, 328, 340, 55, ground, accent);
  c.small(463, 352, 'Cross-file obfuscation, file renaming', { color: text });
  c.small(463, 374, 'and layout with reference updates');
  return c.svg();
}

function minification(data) {
  const c = chart(746, 'Minification', 'Six supported formats. Examples distinguish whitespace, CSS rule merging, local JavaScript names, compile-time code removal and SVG geometry compaction.');
  const rows = [
    ['HTML', 'Text spacing kept in Minify file', '<p title = "Ready">A  B</p>', data.single['index.html'].after],
    ['PHP', 'String bytes and tokens kept', data.single['entry.php'].before, data.single['entry.php'].after],
    ['CSS', 'Rule merging in project mode', '.card{display:block}.card{color:red}', data.mergedCss],
    ['JavaScript', 'Local binding shortened', 'function(numberOfItems)', data.single['local.js'].after.match(/function\([a-z]\)/)[0]],
    ['JSON', 'Whitespace only', data.single['data.json'].before, data.single['data.json'].after],
    ['SVG', 'Project mode with SVG enabled', data.drawing, data.compactDrawing],
  ];
  rows.forEach(([format, effect, before, after], index) => {
    const y = 97 + index * 91;
    c.rect(32, y, 776, 81);
    c.strong(49, y + 26, format, { size: 20 });
    c.small(194, y + 26, effect);
    c.code(49, y + 50, before, { color: muted, size: 19 });
    c.arrow(53, y + 64, 77, y + 64);
    c.code(89, y + 71, after, { color: accent, size: 19 });
  });
  c.rect(32, 643, 776, 75, ground, neutral);
  c.strong(49, 669, 'Development code removal', { size: 20 });
  c.code(49, 698, data.single['dev.js'].before, { size: 17, color: muted });
  c.arrow(577, 692, 602, 692);
  c.code(614, 698, data.single['dev.js'].after, { size: 18, color: accent });
  return c.svg();
}

function obfuscation(data) {
  const c = chart(470, 'Cross-file obfuscation', 'A single class mapping rewrites HTML markup, a CSS selector and a JavaScript DOM selector. Public anchors and unresolved selectors can preserve names.');
  c.rect(32, 120, 776, 232);
  c.small(53, 147, 'File', { bold: true });
  c.small(183, 147, 'Source uses', { bold: true });
  c.small(529, 147, 'Exported uses', { bold: true });
  const uses = [
    ['HTML', ['class="product-card"'], ['class="' + data.mapped + '"']],
    ['CSS', ['.product-card{color:red}'], ['.' + data.mapped + '{color:red}']],
    ['JavaScript', ['document.querySelector(', '  ".product-card")'], ['document.querySelector(', '  ".' + data.mapped + '")']],
  ];
  c.line(488, 178, 488, 319, accent, 2);
  uses.forEach(([format, before, after], i) => {
    const y = 184 + 62 * i;
    if (i) c.line(52, y - 28, 784, y - 28);
    c.strong(53, y, format, { size: 20 });
    before.forEach((value, j) => c.code(183, y + j * 24, value, { size: 19, color: muted }));
    after.forEach((value, j) => c.code(529, y + j * 24, value, { size: 19, color: accent }));
    c.circle(488, y - 6, 4.5, ground, accent);
    c.arrow(495, y - 6, 513, y - 6);
  });
  c.rect(32, 372, 380, 70, ground, kept);
  c.rect(428, 372, 380, 70, ground, kept);
  c.strong(49, 398, 'Public name kept', { size: 20, color: kept });
  c.small(49, 426, 'A link still points to #contact');
  c.strong(445, 398, 'Unresolved use', { size: 20, color: kept });
  c.small(445, 426, 'A runtime selector can block renaming');
  c.code(420, 108, 'product-card  →  ' + data.mapped, { align: 'middle', color: accent, size: 21 });
  return c.svg();
}

function renaming(data) {
  const c = chart(452, 'File renaming', 'A signature derived from the original project-relative path names the exported file. Recognized references are updated. Collisions extend the signature.');
  const stages = [
    { x: 32, w: 240, label: 'Original path', code: data.bannerPath, color: text },
    { x: 300, w: 220, label: 'SHA-256 → base 36', code: 'xz1q', color: accent },
    { x: 548, w: 260, label: 'Renamed file', code: data.layouts.original, color: accent },
  ];
  for (const stage of stages) {
    c.rect(stage.x, 103, stage.w, 91);
    c.small(stage.x + 16, 133, stage.label, { bold: true });
    c.code(stage.x + 16, 169, stage.code, { color: stage.color });
  }
  c.arrow(273, 150, 296, 150);
  c.arrow(521, 150, 544, 150);
  c.rect(32, 218, 776, 102, panel, divider);
  c.strong(50, 250, 'Recognized reference in index.html');
  c.code(50, 290, 'src="./assets/banner.png"', { color: muted, size: 19 });
  c.arrow(352, 283, 390, 283);
  c.code(413, 290, 'src="./' + data.layouts.original + '"', { color: accent, size: 19 });
  c.small(32, 356, 'Four characters to start. File bytes do not enter the path hash.');
  c.small(32, 387, 'Collision example', { bold: true });
  c.code(203, 387, data.collisionPath, { color: accent, size: 19 });
  c.small(32, 419, 'Paths with unresolved or location-sensitive uses can stay in place.', { color: kept });
  return c.svg();
}

function restructuring(data) {
  const c = chart(398, 'Directory restructuring', 'The same renamed banner keeps its directory in Original, moves into a short directory in Compact, and moves to the root in Flat. A kept public path stays fixed.');
  const variants = [
    ['Original', 'Keep folders', data.layouts.original],
    ['Compact', 'Shorten folders', data.layouts.compact],
    ['Flat', 'Move to root', data.layouts.flat],
  ];
  variants.forEach(([name, short, dest], i) => {
    const x = 32 + 260 * i;
    const directory = path.posix.dirname(dest);
    c.rect(x, 101, 256, 238);
    c.strong(x + 16, 132, name);
    c.small(x + 16, 159, short);
    c.code(x + 16, 195, 'build/', { size: 19 });
    c.line(x + 22, 202, x + 22, 290, neutral);
    const first = directory === '.' ? dest : directory + '/';
    c.line(x + 22, 224, x + 37, 224, accent);
    c.code(x + 45, 230, first, { size: 19, color: accent });
    if (directory !== '.') {
      c.line(x + 48, 235, x + 48, 252, accent);
      c.line(x + 48, 252, x + 64, 252, accent);
      c.code(x + 73, 258, path.posix.basename(dest), { size: 19, color: accent });
    }
    c.line(x + 22, 276, x + 37, 276, kept);
    c.code(x + 45, 282, 'public/', { size: 19, color: kept });
    c.line(x + 48, 289, x + 48, 305, kept);
    c.line(x + 48, 305, x + 64, 305, kept);
    c.code(x + 73, 311, 'badge.png', { size: 19, color: kept });
  });
  c.small(32, 371, 'Same file stem in every layout. Keep paths protects public/badge.png.', { color: kept });
  return c.svg();
}

function fidelity(data) {
  const c = chart(547, 'High fidelity', 'Exact source and output examples for color, numeric precision, SVG geometry and binary bytes. Processing runs locally and writes separate output.');
  c.small(228, 107, 'Source', { bold: true });
  c.small(529, 107, 'Export', { bold: true });
  c.rect(32, 124, 776, 265);
  c.line(52, 188, 787, 188);
  c.line(52, 248, 787, 248);
  c.strong(50, 161, 'Color', { size: 21 });
  c.strong(50, 225, 'Exact number', { size: 21 });
  c.strong(50, 287, 'SVG geometry', { size: 21 });
  c.small(50, 315, 'Same outline');
  // Convert the exact CSS value to sRGB solely for drawing the raster swatch.
  const [, lightness, chroma, hue] = data.color.match(/oklch\(([\d.]+)% ([\d.]+) ([\d.]+)\)/).map(Number);
  const angle = hue * Math.PI / 180;
  const l = lightness / 100, a = chroma * Math.cos(angle), b = chroma * Math.sin(angle);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S];
  const srgb = channel => channel <= 0.0031308 ? 12.92 * channel : 1.055 * channel ** (1 / 2.4) - 0.055;
  const swatch = '#' + linear.map(channel => Math.round(255 * Math.max(0, Math.min(1, srgb(channel))))
    .toString(16).padStart(2, '0')).join('');
  for (const [i, x] of [228, 529].entries()) {
    c.rect(x, 139, 23, 23, swatch, 'none', 4);
    c.code(x + 33, 158, data.color, { size: 16 });
    c.code(x, 225, data.preciseNumber, { size: 20 });
    const px = x + 41, py = 267;
    c.rect(x, 262, 231, 70, ground, divider, 7);
    for (let grid = 1; grid <= 8; grid++) c.line(x + grid * 25, 265, x + grid * 25, 327);
    for (let grid = 1; grid <= 3; grid++) c.line(x + 4, 265 + grid * 15, x + 227, 265 + grid * 15);
    c.polygon([px + ',' + py, (px + 90) + ',' + py, (px + 90) + ',' + (py + 56)].join(' '), i ? accent : neutral);
    c.code(x, 365, i ? data.compactDrawing : data.drawing, { size: 18 });
  }
  c.rect(32, 403, 776, 65, ground, neutral);
  c.strong(50, 428, 'Binary integrity', { size: 20 });
  c.small(228, 427, 'Identical SHA-256 for both ' + data.binary.bytes + '-byte files');
  c.code(50, 455, data.binary.source, { size: 19, color: accent });
  c.strong(32, 504, 'Source integrity', { size: 20 });
  c.small(228, 504, 'Original files stay intact. Exports are written separately.');
  c.small(228, 529, 'All transformations run locally.');
  return c.svg();
}

function control(data) {
  const c = chart(614, 'Transparency & control', 'Four exclusion controls and a private report excerpt from the synthetic Compact build, including separate web-text and total size figures.');
  c.strong(32, 112, data.settingCount + ' native VS Code settings');
  c.small(32, 142, 'Safe, Balanced and Advanced profiles with per-feature options');
  const exclusions = [
    ['Preserve files', 'Keep bytes and path'],
    ['Skip minification', 'Skip the minifier'],
    ['Keep paths', 'Keep the original path'],
    ['Omit', 'Exclude from export'],
  ];
  exclusions.forEach(([name, effect], i) => {
    const x = 32 + i % 2 * 396, y = 159 + Math.floor(i / 2) * 58;
    c.rect(x, y, 380, 51);
    c.strong(x + 13, y + 31, name, { size: 19, color: kept });
    c.small(x + 178, y + 31, effect, { size: 18 });
  });
  const r = data.syntheticReport;
  const size = group => group.sourceBytes + ' → ' + group.outputBytes + ' B  (' + group.reductionPercent.toFixed(1) + '% less)';
  c.rect(32, 298, 776, 237, panel, neutral);
  c.strong(49, 330, 'Private build report');
  c.small(786, 330, 'Synthetic example', { align: 'end' });
  c.line(49, 343, 786, 343);
  c.small(49, 371, 'Web text', { bold: true });
  c.code(207, 372, size(r.summary.webText), { size: 19, color: accent });
  c.small(49, 403, 'Whole project', { bold: true });
  c.code(207, 404, size(r.summary), { size: 19 });
  c.small(49, 435, 'Mappings', { bold: true });
  c.code(207, 436, 'product-card → ' + data.mapped + '   |   banner.png → ' + data.layouts.compact, { size: 18, color: accent });
  c.small(49, 467, 'Path changed', { bold: true });
  c.small(207, 467, r.changedPaths + ' file (' + r.renamedFiles + ' renamed and ' + r.movedFiles + ' moved)');
  c.small(49, 497, 'Rule outcomes', { bold: true });
  c.code(207, 497, 'robots.txt preserved  |  draft.txt omitted', { size: 18, color: kept });
  c.small(49, 523, 'Reason kept', { bold: true });
  c.code(207, 523, '#contact', { size: 18, color: kept });
  c.small(311, 523, 'Public anchor');
  c.strong(32, 568, 'Deploy', { size: 19 });
  c.code(117, 568, 'site-crossminify/', { color: accent, size: 19 });
  c.strong(32, 593, 'Keep private', { size: 19 });
  c.code(161, 593, 'site-crossminify.report.json', { color: kept, size: 19 });
  return c.svg();
}

async function main() {
  const input = process.argv[2] ? JSON.parse(await fs.readFile(process.argv[2], 'utf8')) : await examples();
  const figures = {
    overview: overview(),
    minification: minification(input),
    'cross-file-obfuscation': obfuscation(input),
    'file-renaming': renaming(input),
    'directory-restructuring': restructuring(input),
    'high-fidelity': fidelity(input),
    'transparency-control': control(input),
  };
  const sources = path.join(__dirname, 'src');
  await fs.mkdir(sources, { recursive: true });
  await Promise.all(Object.entries(figures).map(([name, svg]) => fs.writeFile(path.join(sources, name + '.svg'), svg)));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
