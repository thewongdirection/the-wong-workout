// Copies the MediaPipe runtime and the web fonts from node_modules and downloads
// the pose models into public/vendor/, so the app loads nothing from third parties.
// Models are pinned to a version and checked against SHA-256 hashes.
//
// Usage: npm run vendor

import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR = path.join(ROOT, 'public', 'vendor');
const NODE_MODULES = path.join(ROOT, 'node_modules');

const MODEL_BASE = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker';
export const MODELS = [
  { name: 'pose_landmarker_full.task', url: `${MODEL_BASE}/pose_landmarker_full/float16/1/pose_landmarker_full.task`,
    sha256: '5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1' },
  { name: 'pose_landmarker_heavy.task', url: `${MODEL_BASE}/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task`,
    sha256: '64437af838a65d18e5ba7a0d39b465540069bc8aae8308de3e318aad31fcbc7b' },
];

/** [source in node_modules, destination in public/vendor] */
const COPIES = [
  ['@mediapipe/tasks-vision/vision_bundle.mjs', 'tasks-vision/vision_bundle.mjs'],
  ['@mediapipe/tasks-vision/wasm/vision_wasm_internal.js', 'wasm/vision_wasm_internal.js'],
  ['@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm', 'wasm/vision_wasm_internal.wasm'],
  // Only the Latin subsets and weights that styles.css declares.
  ...['400', '600', '800'].map((w) => [`@fontsource/archivo/files/archivo-latin-${w}-normal.woff2`, `fonts/archivo-latin-${w}-normal.woff2`]),
  ['@fontsource/archivo-black/files/archivo-black-latin-400-normal.woff2', 'fonts/archivo-black-latin-400-normal.woff2'],
];

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

async function ensureModel({ name, url, sha256: expected }) {
  const dest = path.join(VENDOR, 'models', name);
  const existing = await readFile(dest).catch(() => null);
  if (existing && sha256(existing) === expected) return console.log(`✓ ${name} (cached)`);

  console.log(`↓ ${name}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed for ${name}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const actual = sha256(buf);
  if (actual !== expected) throw new Error(`Checksum mismatch for ${name}: got ${actual}`);
  await writeFile(dest, buf);
  console.log(`✓ ${name}`);
}

async function main() {
  await Promise.all(['tasks-vision', 'wasm', 'models', 'fonts'].map((d) => mkdir(path.join(VENDOR, d), { recursive: true })));
  for (const [from, to] of COPIES) {
    await copyFile(path.join(NODE_MODULES, from), path.join(VENDOR, to));
    console.log(`✓ ${to}`);
  }
  for (const model of MODELS) await ensureModel(model);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
