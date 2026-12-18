import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const dist = path.resolve('dist');
const manifestPath = path.join(dist, '.vite', 'manifest.json');
if (!fs.existsSync(manifestPath)) {
  throw new Error(`Vite manifest not found at ${manifestPath}. Run the production build first.`);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const entryKey = Object.keys(manifest).find((key) => manifest[key].isEntry);
if (!entryKey) throw new Error('No entry chunk found in the Vite manifest.');

const initialJs = new Set();
const initialCss = new Set();
const visited = new Set();
function collectInitialAssets(key) {
  if (visited.has(key)) return;
  visited.add(key);
  const chunk = manifest[key];
  if (!chunk) return;
  initialJs.add(chunk.file);
  for (const file of chunk.css ?? []) initialCss.add(file);
  for (const importedKey of chunk.imports ?? []) collectInitialAssets(importedKey);
}
collectInitialAssets(entryKey);
if (fs.existsSync(path.join(dist, 'registerSW.js'))) initialJs.add('registerSW.js');

function gzipSize(relativePath) {
  return zlib.gzipSync(fs.readFileSync(path.join(dist, relativePath)), { level: 9 }).length;
}

function filesUnder(relativeDirectory, extension) {
  const directory = path.join(dist, relativeDirectory);
  if (!fs.existsSync(directory)) return [];
  return fs
    .readdirSync(directory, { recursive: true })
    .map(String)
    .filter((file) => file.endsWith(extension))
    .map((file) => path.posix.join(relativeDirectory, file.replaceAll(path.sep, '/')));
}

function totalGzip(files) {
  return files.reduce((total, file) => total + gzipSize(file), 0);
}

const jsBytes = totalGzip([...initialJs]);
const cssBytes = totalGzip([...initialCss]);
const audioFiles = [...filesUnder('wasm', '.wasm'), ...filesUnder('worklets', '.js')];
const audioBytes = totalGzip(audioFiles);

const budgets = [
  { label: 'Initial JavaScript', actual: jsBytes, limit: 200 * 1024 },
  { label: 'Initial CSS', actual: cssBytes, limit: 50 * 1024 },
  { label: 'AudioWorklet + WASM', actual: audioBytes, limit: 500 * 1024 },
];
const kib = (bytes) => `${(bytes / 1024).toFixed(2)} KiB`;
for (const budget of budgets) {
  const status = budget.actual <= budget.limit ? 'PASS' : 'FAIL';
  console.log(`${status} ${budget.label}: ${kib(budget.actual)} / ${kib(budget.limit)} gzipped`);
}

const failures = budgets.filter((budget) => budget.actual > budget.limit);
if (failures.length > 0) {
  throw new Error(
    `Production budget exceeded: ${failures.map((budget) => budget.label).join(', ')}`
  );
}
