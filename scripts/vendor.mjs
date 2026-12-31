// Copies the MediaPipe runtime and the web fonts from node_modules and downloads
// the pose models into public/vendor/, so the app loads nothing from third parties.
// Models are pinned to a version and checked against SHA-256 hashes, then written
// as the parts public/js/models.js describes (no file over Cloudflare's 25 MiB cap).
//
// Usage: npm run vendor

import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_ASSET_BYTES, MODELS, modelParts } from '../public/js/models.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const VENDOR = path.join(PUBLIC, 'vendor');
const MODELS_DIR = path.join(VENDOR, 'models');
const NODE_MODULES = path.join(ROOT, 'node_modules');

const { dependencies } = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
/**
 * Folders in public/vendor. Browsers keep these files for a year, so the names carry
 * the version: an upgrade must also update the paths in detector.js and styles.css.
 */
export const RUNTIME_DIR = `mediapipe-${dependencies['@mediapipe/tasks-vision']}`;
export const FONTS_DIR = `archivo-${dependencies['@fontsource/archivo']}`;

/** [source in node_modules, destination in public/vendor] */
const COPIES = [
  ['@mediapipe/tasks-vision/vision_bundle.mjs', `${RUNTIME_DIR}/vision_bundle.mjs`],
  // The runtime twice: the page needs it as a plain script, a module worker as a module.
  ...['vision_wasm_internal', 'vision_wasm_module_internal'].flatMap((name) =>
    ['js', 'wasm'].map((type) => [`@mediapipe/tasks-vision/wasm/${name}.${type}`, `${RUNTIME_DIR}/${name}.${type}`])),
  // Only the Latin subsets and weights that styles.css declares.
  ...['400', '600', '800'].map((w) => [`@fontsource/archivo/files/archivo-latin-${w}-normal.woff2`, `${FONTS_DIR}/archivo-latin-${w}-normal.woff2`]),
];

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** Split a whole model into its part files: [{file, data}]. */
export function splitModel(model, buf) {
  return modelParts(model).map(({ file, start, end }) => ({ file, data: buf.subarray(start, end) }));
}

/**
 * The model as already stored in dir: its parts joined, else the whole file an
 * older layout kept (so updating does not download it again), else null.
 */
async function readStoredModel(model, dir) {
  const read = (file) => readFile(path.join(dir, file)).catch(() => null);
  const parts = await Promise.all(modelParts(model).map(({ file }) => read(file)));
  return parts.every(Boolean) ? Buffer.concat(parts) : read(model.name);
}

/** Files under dir that are not one of the expected names (e.g. an unsplit model from an older layout). */
export async function staleModelFiles(dir, models = Object.values(MODELS)) {
  const expected = new Set(models.flatMap((m) => modelParts(m).map(({ file }) => file)));
  return (await readdir(dir)).filter((f) => !expected.has(f));
}

async function ensureModel(model, dir = MODELS_DIR) {
  const { name, url, sha256: expected } = model;
  const count = modelParts(model).length;
  const label = count > 1 ? `${name} (${count} parts)` : name;
  let buf = await readStoredModel(model, dir);
  if (buf && sha256(buf) === expected) {
    console.log(`✓ ${label} (cached)`);
  } else {
    console.log(`↓ ${name}`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Download failed for ${name}: HTTP ${res.status}`);
    buf = Buffer.from(await res.arrayBuffer());
    const actual = sha256(buf);
    if (actual !== expected) throw new Error(`Checksum mismatch for ${name}: got ${actual}`);
    console.log(`✓ ${label}`);
  }
  // (Re)write the parts: cheap, and it turns an older single-file layout into parts.
  for (const { file, data } of splitModel(model, buf)) await writeFile(path.join(dir, file), data);
}

/** Every file under dir larger than maxBytes: [{file, size}]. */
export async function oversizedFiles(dir, maxBytes = MAX_ASSET_BYTES) {
  const found = [];
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath ?? entry.path, entry.name); // .path before Node 20.12
    const { size } = await stat(file);
    if (size > maxBytes) found.push({ file, size });
  }
  return found;
}

async function main() {
  const folders = [RUNTIME_DIR, FONTS_DIR, 'models'];
  await Promise.all(folders.map((d) => mkdir(path.join(VENDOR, d), { recursive: true })));
  for (const old of (await readdir(VENDOR)).filter((d) => !folders.includes(d))) {
    await rm(path.join(VENDOR, old), { recursive: true, force: true });
    console.log(`✗ removed ${old}`);
  }
  for (const [from, to] of COPIES) {
    await copyFile(path.join(NODE_MODULES, from), path.join(VENDOR, to));
    console.log(`✓ ${to}`);
  }
  for (const model of Object.values(MODELS)) await ensureModel(model);
  for (const file of await staleModelFiles(MODELS_DIR)) {
    await rm(path.join(MODELS_DIR, file), { force: true });
    console.log(`✗ removed models/${file}`);
  }
  const tooBig = await oversizedFiles(PUBLIC);
  if (tooBig.length) {
    const list = tooBig.map(({ file, size }) => `${path.relative(ROOT, file)} (${size} bytes)`).join(', ');
    throw new Error(`Files over the ${MAX_ASSET_BYTES}-byte static asset limit: ${list}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
