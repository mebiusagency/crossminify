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

function overview(data) {
  const c = chart(348, 'CrossMinify', 'Cross-file obfuscation and project-wide minification for VS Code. One class name changes in HTML, CSS and JavaScript.');
  c.strong(32, 113, 'Cross-file obfuscation & project-wide minification', { size: 28 });
  c.small(32, 143, 'For VS Code');
  c.line(32, 169, 808, 169);
  c.strong(32, 211, 'One identifier, three files', { size: 23 });
  c.code(32, 268, 'product-card', { color: muted, size: 23 });
  c.arrow(207, 259, 247, 259);
  c.code(264, 268, data.mapped, { color: accent, size: 28 });
  c.line(336, 201, 336, 315);
  const uses = [
    ['HTML', 'class="' + data.mapped + '"'],
    ['CSS', '.' + data.mapped + '{color:red}'],
    ['JS', 'querySelector(".' + data.mapped + '")'],
  ];
  uses.forEach(([label, use], i) => {
    const y = 221 + i * 44;
    c.small(366, y, label, { bold: true });
    c.code(451, y, use, { size: 21, color: accent });
    if (i < uses.length - 1) c.line(366, y + 15, 808, y + 15);
  });
  return c.svg();
}

function minification(data) {
  const c = chart(625, 'Minification', 'Before and after examples across six formats. The SVG row shows exact path compaction in project mode.');
  const pair = key => [data.single[key].before, data.single[key].after];
  const rows = [
    ['HTML', ...pair('index.html')],
    ['PHP', ...pair('entry.php')],
    ['CSS', ...pair('theme.css')],
    ['JavaScript', ...pair('app.js')],
    ['JSON', ...pair('text.json')],
    ['SVG (project)', data.drawing, data.compactDrawing],
  ];
  c.small(32, 111, 'SOURCE', { bold: true });
  c.small(444, 111, 'MINIFIED', { bold: true });
  rows.forEach(([format, before, after], index) => {
    const y = 138 + index * 75;
    c.small(32, y + 10, format, { bold: true });
    c.code(32, y + 44, before, { color: muted, size: 18 });
    c.arrow(392, y + 37, 425, y + 37);
    c.code(444, y + 44, after, { color: accent, size: 19 });
    if (index < rows.length - 1) c.line(32, y + 59, 808, y + 59);
  });
  return c.svg();
}

function obfuscation(data) {
  const c = chart(388, 'Cross-file obfuscation', 'The same private class name changes in HTML, CSS and a JavaScript DOM selector.');
  c.code(32, 121, 'product-card', { color: muted, size: 26 });
  c.arrow(238, 112, 279, 112);
  c.code(302, 121, data.mapped, { color: accent, size: 28 });
  c.small(165, 175, 'SOURCE', { bold: true });
  c.small(532, 175, 'EXPORTED', { bold: true });
  const uses = [
    ['HTML', 'class="product-card"', 'class="' + data.mapped + '"'],
    ['CSS', '.product-card{color:red}', '.' + data.mapped + '{color:red}'],
    ['JS', 'querySelector(".product-card")', 'querySelector(".' + data.mapped + '")'],
  ];
  uses.forEach(([format, before, after], i) => {
    const y = 222 + 61 * i;
    c.strong(32, y, format, { size: 20 });
    c.code(165, y, before, { size: 17, color: muted });
    c.arrow(491, y - 6, 513, y - 6);
    c.code(532, y, after, { size: 18, color: accent });
    if (i < uses.length - 1) c.line(32, y + 24, 808, y + 24);
  });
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
    const placement = name === 'Original' ? neutral : accent;
    c.line(x + 22, 224, x + 37, 224, placement);
    c.code(x + 45, 230, first, { size: 19, color: name === 'Original' ? text : accent });
    if (directory !== '.') {
      c.line(x + 48, 235, x + 48, 252, neutral);
      c.line(x + 48, 252, x + 64, 252, neutral);
      c.code(x + 73, 258, path.posix.basename(dest), { size: 19 });
    }
    c.line(x + 22, 276, x + 37, 276, neutral);
    c.code(x + 45, 282, 'public/', { size: 19, color: muted });
    c.line(x + 48, 289, x + 48, 305, neutral);
    c.line(x + 48, 305, x + 64, 305, neutral);
    c.code(x + 73, 311, 'badge.png', { size: 19, color: muted });
  });
  c.small(32, 371, 'Keep paths protects public/badge.png in all three layouts.');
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
  c.strong(32, 112, 'Exclusions in VS Code Settings');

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
  c.code(207, 436, 'product-card → ' + data.mapped, { size: 18, color: accent });
  c.code(207, 459, data.bannerPath + ' → ' + data.layouts.compact, { size: 18, color: accent });
  c.small(49, 487, 'Path changed', { bold: true });
  c.small(207, 487, r.changedPaths + ' file (' + r.renamedFiles + ' renamed and ' + r.movedFiles + ' moved)');
  c.small(49, 519, 'Rule outcomes', { bold: true });
  c.code(207, 519, 'robots.txt preserved  |  draft.txt omitted', { size: 18, color: kept });
  c.strong(32, 568, 'Deploy', { size: 19 });
  c.code(117, 568, 'site-crossminify-2026-12-20T10-30-00-000Z/', { color: accent, size: 19 });
  c.strong(32, 593, 'Keep private', { size: 19 });
  c.code(161, 593, 'site-crossminify-2026-12-20T10-30-00-000Z.report.json', { color: kept, size: 19 });
  return c.svg();
}

async function main() {
  const input = process.argv[2] ? JSON.parse(await fs.readFile(process.argv[2], 'utf8')) : await examples();
  const figures = {
    overview: overview(input),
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
