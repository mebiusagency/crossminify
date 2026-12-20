'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

const source = path.join(__dirname, 'src');
const output = path.join(__dirname, '../../media/readme');

async function exportFigures() {
  const browser = await chromium.launch({
    ...(process.env.CROSSMINIFY_DOC_CHROMIUM ? { executablePath: process.env.CROSSMINIFY_DOC_CHROMIUM } : {}),
  });
  try {
    const page = await browser.newPage({ viewport: { width: 840, height: 900 }, deviceScaleFactor: 2 });
    await fs.mkdir(output, { recursive: true });
    const files = (await fs.readdir(source)).filter(file => file.endsWith('.svg')).sort();
    for (const file of files) {
      const vector = await fs.readFile(path.join(source, file), 'utf8');
      await page.setContent('<!doctype html><meta charset="utf-8"><style>' +
        'body{margin:0}svg{display:block}text{white-space:pre}' +
        'text[font-family="Segoe UI"]{font-family:Inter,"Segoe UI",sans-serif}' +
        'text[font-family="Consolas"]{font-family:"Liberation Mono",Consolas,monospace}' +
        '</style>' + vector);
      await page.evaluate(() => document.fonts.ready);
      const chart = page.locator('svg');
      const overflow = await chart.evaluate(svg => {
        const { width, height } = svg.viewBox.baseVal;
        return Array.from(svg.querySelectorAll('text')).filter(label => {
          const box = label.getBBox();
          return box.x < 12 || box.x + box.width > width - 12 || box.y < 0 || box.y + box.height > height;
        }).map(label => label.textContent);
      });
      assert.deepEqual(overflow, [], file + ': labels must fit the canvas');
      await chart.screenshot({ path: path.join(output, file.replace(/\.svg$/, '.png')), omitBackground: true });
      console.log('Exported ' + file);
    }
  } finally {
    await browser.close();
  }
}

exportFigures().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
