'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { marked } = require('marked');

const root = path.resolve(__dirname, '../..');
const names = ['banner', 'overview', 'minify-file', 'fidelity', 'dependency-graph', 'directory-restructuring', 'build-report'];
const imageDir = path.join(root, 'media', 'readme');

async function figures(browser) {
  const page = await browser.newPage({ viewport: { width: 792, height: 300 }, deviceScaleFactor: 2 });
  await fs.mkdir(imageDir, { recursive: true });
  for (const name of names) {
    const source = await fs.readFile(path.join(__dirname, 'src', name + '.svg'), 'utf8');
    await page.setContent('<style>body{margin:0}svg{display:block}</style>' + source);
    await page.evaluate(() => document.fonts.ready);
    const errors = await page.locator('svg').evaluate(svg => {
      const { width, height } = svg.viewBox.baseVal;
      const labels = Array.from(svg.querySelectorAll('text'), node => ({ text: node.textContent, box: node.getBBox() }));
      const errors = [];
      for (const [i, first] of labels.entries()) {
        const { x, y, width: w, height: h } = first.box;
        if (x < 12 || y < 9 || x + w > width - 12 || y + h > height - 9) errors.push('clipped: ' + first.text);
        for (const { text, box } of labels.slice(i + 1)) {
          if (x < box.x + box.width - 1 && x + w > box.x + 1 && y < box.y + box.height - 1 && y + h > box.y + 1) {
            errors.push(first.text + ' overlaps ' + text);
          }
        }
      }
      return errors;
    });
    assert.deepEqual(errors, [], name);
    await page.locator('svg').screenshot({ path: path.join(imageDir, name + '.png'), omitBackground: true });
    console.log('Rendered figure ' + name);
  }
  await page.close();
}

async function readme(browser, output) {
  const source = await fs.readFile(path.join(root, 'README.md'), 'utf8');
  assert.match(source, /^# !\[[^\]]+]\(media\/readme\/banner\.png\)/);
  for (const [, target] of source.matchAll(/(?<!!)\[[^\]\n]+\]\(([^)\n]+)\)/g)) {
    if (!/^(?:https:\/\/|#)/.test(target)) await fs.access(path.resolve(root, target));
  }
  const links = [...source.matchAll(/!\[([^\]]+)\]\((media\/readme\/[^)]+\.png)\)/g)];
  assert.deepEqual(links.map(([, , src]) => path.basename(src, '.png')), names);
  const logo = (await fs.readFile(path.join(root, 'icon.png'))).toString('base64');
  const banner = await fs.readFile(path.join(__dirname, 'src', 'banner.svg'), 'utf8');
  assert(banner.includes('href="data:image/png;base64,' + logo + '"'), 'The banner must use the exact extension icon');
  const images = new Map();
  for (const [, , src] of links) images.set('/' + src, await fs.readFile(path.join(root, src)));
  if (output) await fs.mkdir(output, { recursive: true });

  for (const [theme, width] of [['light', 920], ['dark', 920], ['light', 390], ['dark', 390]]) {
    const page = await browser.newPage({ viewport: { width, height: 880 }, colorScheme: theme });
    const markup = marked.parse(source, { gfm: true });
    const styles = '<style>html{color-scheme:light dark}body{font:16px/1.60 system-ui;margin:0;background:#fff;color:#252633}' +
      'article{max-width:760px;margin:auto;padding:20px;overflow-wrap:anywhere}img{max-width:100%;height:auto}' +
      'table{border-collapse:collapse;display:block;max-width:100%;overflow:auto}td,th{padding:7px 10px;border:1px solid #9c94ab}' +
      'code{font:0.88em monospace}pre{padding:12px;overflow:auto;background:#ede8f3}a{color:#6947ab}' +
      '@media(prefers-color-scheme:dark){body{background:#171523;color:#ebe7f2}pre{background:#272136}a{color:#cab4ff}}</style>';
    await page.route('https://readme.test/**', async route => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8">' + styles + '<article>' + markup + '</article>' });
      const asset = images.get(pathname);
      return asset ? route.fulfill({ contentType: 'image/png', body: asset }) : route.abort();
    });
    await page.goto('https://readme.test/');
    const results = await page.evaluate(async () => {
      const imgs = [...document.querySelectorAll('article img')];
      await Promise.all(imgs.map(img => img.decode()));
      const bounds = document.querySelector('article').getBoundingClientRect();
      return {
        count: imgs.length, overflow: document.documentElement.scrollWidth > innerWidth,
        invalid: imgs.filter(img => {
          const box = img.getBoundingClientRect();
          const expectedWidth = img.src.endsWith('/banner.png') ? 1584 : 1440;
          return !img.alt || img.naturalWidth !== expectedWidth || box.left < bounds.left || box.right > bounds.right || box.height <= 0;
        }).map(img => img.getAttribute('src'))
      };
    });
    assert.deepEqual(results, { count: names.length, overflow: false, invalid: [] }, theme + ' ' + width);
    if (output) {
      await page.screenshot({ fullPage: true, path: path.join(output, 'readme-' + theme + '-' + width + '.png') });
    }
    await page.close();
    console.log('Verified complete README at ' + width + ' CSS px in ' + theme + ' theme');
  }
}

async function main() {
  const browser = await chromium.launch();
  try {
    if (process.argv.includes('--export')) await figures(browser);
    await readme(browser, process.env.CROSSMINIFY_README_CAPTURES);
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
