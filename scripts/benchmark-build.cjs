'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {performance} = require('node:perf_hooks');
const {brotliCompressSync, gzipSync} = require('node:zlib');
const {createReadStream} = require('node:fs');

const webText = /^(html?|php|css|[mc]?js|json|svg)$/;
const empty = () => ({raw: 0, gzip: 0, brotli: 0});
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

function measureBytes(total, data) {
  total.raw += data.length;
  total.gzip += gzipSync(data).length;
  total.brotli += brotliCompressSync(data).length;
}

async function main() {
  const [project, checkout = path.join(__dirname, '..'), settingFile] = process.argv.slice(2);
  if (!project) throw Error('Usage: node scripts/benchmark-build.cjs PROJECT [CHECKOUT] [SETTINGS_JSON]');
  const source = await fs.realpath(project);
  const root = path.resolve(checkout);
  const {build} = require(path.join(root, 'build.cjs'));
  const {readSettings} = require(path.join(root, 'settings.cjs'));
  const engines = require(path.join(root, 'engines.cjs'));
  const config = settingFile ? JSON.parse(await fs.readFile(settingFile, 'utf8')) : {};
  const settings = readSettings({get: (key, fallback) => config[key] ?? fallback});
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'crossminify-benchmark-'));
  try {
    const runs = [], formats = Object.create(null);
    let firstManifest, firstSources, firstEntries, summary;
    for (let iteration = 0; iteration < 4; iteration++) {
      const output = path.join(temp, String(iteration));
      const cpuStart = process.cpuUsage();
      const start = performance.now();
      const report = await build(source, output, engines, settings);
      const elapsedMs = performance.now() - start;
      const cpu = process.cpuUsage(cpuStart);
      runs.push({elapsedMs, cpuMs: (cpu.user + cpu.system) / 1000, peakRssKiB: process.resourceUsage().maxRSS});
      const manifest = [], sources = [];
      for (const entry of report.fileDetails) {
        // Stream large binaries so integrity checks do not inflate subsequent RSS samples.
        const [beforeHash, afterHash] = await Promise.all([
          digest(path.join(source, entry.source)),
          digest(path.join(output, entry.target))
        ]);
        sources.push([entry.source, beforeHash]);
        manifest.push([entry.target, afterHash]);
        if (!webText.test(entry.type)) {
          assert.equal(afterHash, beforeHash, 'A non-web-text resource changed bytes');
        }
      }
      if (iteration === 0) {
        firstManifest = manifest;
        firstSources = sources;
        firstEntries = report.fileDetails;
        // Compare older reports using the same basename/directory semantics.
        const renamedFiles=firstEntries.filter(({source,target})=>path.posix.basename(source)!==path.posix.basename(target)).length;
        const movedFiles=firstEntries.filter(({source,target})=>path.posix.dirname(source)!==path.posix.dirname(target)).length;
        summary = {files: report.files, identifiers: report.renamed, renamedFiles,
          changedPaths: report.summary.pathChanged, movedFiles,
          webText: report.summary.webText, total: report.summary.total};
      } else {
        assert.deepEqual(manifest, firstManifest, 'Export paths or bytes varied between runs');
        assert.deepEqual(sources, firstSources, 'Source paths or bytes varied between runs');
      }
      if (iteration !== 0) await fs.rm(output, {recursive: true});
    }
    // Measure compression after timing and RSS sampling so Brotli's working
    // memory and CPU cannot influence subsequent build measurements.
    for (const entry of firstEntries) {
      if (!webText.test(entry.type)) continue;
      const type = /^(?:mjs|cjs)$/.test(entry.type) ? 'js' : entry.type === 'htm' ? 'html' : entry.type;
      const sizes = formats[type] ??= {before: empty(), after: empty()};
      const [before, after] = await Promise.all([
        fs.readFile(path.join(source, entry.source)),
        fs.readFile(path.join(temp, '0', entry.target))
      ]);
      measureBytes(sizes.before, before);
      measureBytes(sizes.after, after);
    }
    const warm = runs.slice(1);
    console.log(JSON.stringify({
      version: require(path.join(root, 'package.json')).version,
      node: process.version, platform: process.platform + '-' + process.arch,
      ...summary, formats, cold: runs[0],
      warmMedian: {elapsedMs: median(warm.map(r => r.elapsedMs)), cpuMs: median(warm.map(r => r.cpuMs)),
        peakRssKiB: Math.max(...warm.map(r => r.peakRssKiB))},
      deterministic: true, sourceAndBinaryIntegrity: true
    }, null, 2));
  } finally {
    await fs.rm(temp, {recursive: true, force: true});
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
