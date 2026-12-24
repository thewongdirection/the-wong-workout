// MediaPipe Pose Landmarker wrapper: loads the model (with download progress)
// and tracks a video frame by frame. Everything runs locally in the browser.

import { FilesetResolver, PoseLandmarker } from '../vendor/tasks-vision/vision_bundle.mjs';
import { MODELS, modelParts } from './models.js';
import { abortError, loadVideo, readDuration, seek, VideoTimeoutError } from './video.js';

const VENDOR = new URL('../vendor/', import.meta.url);

export const QUALITY = Object.freeze({
  best: { model: MODELS.heavy, fps: 30 },
  fast: { model: MODELS.full, fps: 15 },
});

export const MAX_VIDEO_SECONDS = 60;

/** URLs of a model's files under public/vendor/models/, in order. */
export function modelUrls(model, base = VENDOR) {
  return modelParts(model).map(({ file }) => new URL(`models/${file}`, base).href);
}

/**
 * Total size of a download for progress: the expected size if the caller knows
 * it, else the sum of the Content-Lengths, else 0 (unknown). A compressed
 * response's Content-Length counts compressed bytes, not the bytes read, so it
 * is only used for uncompressed responses (Cloudflare compresses .task files).
 */
function progressTotal(responses, expected) {
  if (expected) return expected;
  const usable = responses.every((res) => res.headers.get('Content-Length') && !res.headers.get('Content-Encoding'));
  return usable ? responses.reduce((sum, res) => sum + Number(res.headers.get('Content-Length')), 0) : 0;
}

/**
 * Download files and join them in order, reporting bytes received across all of
 * them as onProgress(received, total). The requests go out together, so the
 * total is known before the first byte is counted (see progressTotal).
 */
export async function fetchWithProgress(urls, { onProgress, signal, expectedBytes, fetchImpl = fetch } = {}) {
  const responses = await Promise.all(urls.map((url) => fetchImpl(url, { signal })));
  const failed = responses.find((res) => !res.ok || !res.body);
  if (failed) {
    for (const res of responses) res.body?.cancel().catch(() => {});
    throw new Error(`Could not download the AI model (${failed.status}).`);
  }
  const total = progressTotal(responses, expectedBytes);
  let received = 0;
  const parts = await Promise.all(
    responses.map(async (res) => {
      const reader = res.body.getReader();
      const chunks = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return chunks;
        chunks.push(value);
        received += value.length;
        onProgress?.(received, total);
      }
    }),
  );
  return concatBytes(parts.flat());
}

/** Join byte arrays into one. */
export function concatBytes(chunks) {
  const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.length;
  }
  return bytes;
}

async function sha256Hex(bytes, subtle) {
  const digest = new Uint8Array(await subtle.digest('SHA-256', bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Download a model (all its parts) and check it is complete and is the pinned file.
 * Browsers only provide `crypto.subtle` on HTTPS and localhost. On plain HTTP the hash
 * is skipped: anyone able to alter the model there could alter this script as well.
 */
export async function fetchModel(model, { onProgress, signal, fetchImpl, subtle = globalThis.crypto?.subtle } = {}) {
  const bytes = await fetchWithProgress(modelUrls(model), { onProgress, signal, expectedBytes: model.bytes, fetchImpl });
  if (bytes.length !== model.bytes) throw new Error('The AI model download was incomplete. Please try again.');
  if (subtle && (await sha256Hex(bytes, subtle)) !== model.sha256) {
    throw new Error('The AI model download was damaged. Please try again.');
  }
  return bytes;
}

/** Past this share of a clip, a seek that gets no answer means the pictures have run out. */
const CLIP_END_SHARE = 0.9;
const CLIP_END_TIMEOUT_MS = 4000;

/**
 * Seek to time t; false when the clip has no more frames. A phone's recording often
 * claims to last longer than its last frame (the sound runs on), and Android then never
 * answers a seek past it. That video element may be stuck, so it is loaded afresh.
 */
async function reachFrame(video, t, duration, signal) {
  const nearEnd = t >= duration * CLIP_END_SHARE;
  try {
    await seek(video, t, nearEnd ? { signal, timeoutMs: CLIP_END_TIMEOUT_MS } : { signal });
    return true;
  } catch (err) {
    if (!nearEnd || !(err instanceof VideoTimeoutError)) throw err;
    await loadVideo(video, video.src, { signal });
    return false;
  }
}

export class PoseTracker {
  static #cache = new Map();

  /** Load (once per quality) a landmarker; GPU when available, else CPU. */
  static load(quality, onProgress, signal) {
    if (!PoseTracker.#cache.has(quality)) {
      const promise = PoseTracker.#create(quality, onProgress, signal);
      PoseTracker.#cache.set(quality, promise);
      promise.catch(() => PoseTracker.#cache.delete(quality));
    }
    return PoseTracker.#cache.get(quality);
  }

  static async #create(quality, onProgress, signal) {
    const { model } = QUALITY[quality];
    const [fileset, modelBytes] = await Promise.all([
      FilesetResolver.forVisionTasks(new URL('wasm', VENDOR).href),
      fetchModel(model, { onProgress, signal }),
    ]);
    const make = (delegate) =>
      PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetBuffer: modelBytes, delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
      });
    let landmarker;
    try {
      landmarker = await make('GPU');
    } catch {
      landmarker = await make('CPU');
    }
    return new PoseTracker(landmarker);
  }

  #landmarker;
  // Kept strictly increasing across every call and every video: MediaPipe rejects
  // timestamps that go backwards, and a monotonic clock is valid whatever the graph's state.
  #clockMs = 0;

  constructor(landmarker) {
    this.#landmarker = landmarker;
  }

  /**
   * Seek through the video at `fps`, returning one entry per sampled frame:
   * {t, landmarks: [{x, y, z, visibility}] | null}. Coordinates are 0–1.
   */
  async track(video, { fps, onProgress, signal }) {
    const duration = await readDuration(video, { signal });
    if (!Number.isFinite(duration) || duration <= 0) throw new Error('This video could not be read.');
    if (duration > MAX_VIDEO_SECONDS + 0.5) throw new Error(`Please use a clip of ${MAX_VIDEO_SECONDS} seconds or less.`);

    // The landmarker is cached between videos, and in VIDEO mode it tracks the
    // pose from frame to frame. setOptions() rebuilds its MediaPipe graph
    // (tasks-vision 1.2.3), which drops that tracking state, so a new clip
    // doesn't start from where the previous one left off.
    await this.#landmarker.setOptions({ runningMode: 'VIDEO' });

    const step = 1 / fps;
    const frames = [];
    for (let t = step / 2; t < duration; t += step) {
      if (signal?.aborted) throw abortError();
      if (!(await reachFrame(video, t, duration, signal))) break;
      this.#clockMs += Math.max(1, Math.round(step * 1000));
      const result = this.#landmarker.detectForVideo(video, this.#clockMs);
      const pose = result.landmarks?.[0];
      frames.push({
        t,
        landmarks: pose ? pose.map(({ x, y, z, visibility }) => ({ x, y, z, visibility })) : null,
      });
      onProgress?.(Math.min(1, t / duration));
    }
    return frames;
  }
}
