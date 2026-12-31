// The pose models: the single description used both by scripts/vendor.mjs (which
// downloads, verifies and writes them into public/vendor/models/) and by
// model-download.js (which downloads them in the browser), so the two cannot disagree on file names.
//
// Some hosts cap the size of one static file (Cloudflare: 25 MiB), so a model
// larger than MAX_PART_BYTES is stored as numbered parts that the browser joins.

/** Largest file any host must serve: Cloudflare Workers' per-asset limit. */
export const MAX_ASSET_BYTES = 25 * 1024 * 1024;
/** Size of each model part except the last; comfortably under MAX_ASSET_BYTES. */
export const MAX_PART_BYTES = 20 * 1024 * 1024;

const MODEL_BASE = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker';

export const MODELS = Object.freeze({
  full: Object.freeze({
    name: 'pose_landmarker_full.task',
    url: `${MODEL_BASE}/pose_landmarker_full/float16/1/pose_landmarker_full.task`,
    sha256: '5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1',
    bytes: 9398198,
  }),
  heavy: Object.freeze({
    name: 'pose_landmarker_heavy.task',
    url: `${MODEL_BASE}/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task`,
    sha256: '64437af838a65d18e5ba7a0d39b465540069bc8aae8308de3e318aad31fcbc7b',
    bytes: 30664242,
  }),
});

/** The tracking choices: which model, and how many frames a second it sees. */
export const QUALITY = Object.freeze({
  best: { model: MODELS.heavy, fps: 30 },
  fast: { model: MODELS.full, fps: 15 },
});

/**
 * The files a model is stored as, in order, each with its byte range in the
 * whole model: [{file, start, end}]. Names carry the start of the model's hash,
 * because browsers keep these files for a year: a new model needs a new name.
 * A model larger than one part becomes ….part1.task, ….part2.task, … (the .task
 * extension is kept so every host serves the parts like the whole model).
 */
export function modelParts({ name, bytes, sha256 }, partBytes = MAX_PART_BYTES) {
  const count = Math.max(1, Math.ceil(bytes / partBytes));
  const stem = `${name.replace(/\.task$/, '')}.${sha256.slice(0, 8)}`;
  if (count === 1) return [{ file: `${stem}.task`, start: 0, end: bytes }];
  return Array.from({ length: count }, (_, i) => ({
    file: `${stem}.part${i + 1}.task`,
    start: i * partBytes,
    end: Math.min(bytes, (i + 1) * partBytes),
  }));
}
