// MediaPipe Pose Landmarker wrapper: loads the model (with download progress)
// and tracks a video frame by frame. Everything runs locally in the browser.

import { FilesetResolver, PoseLandmarker } from '../vendor/tasks-vision/vision_bundle.mjs';
import { abortError, readDuration, seek } from './video.js';

const VENDOR = new URL('../vendor/', import.meta.url);

export const QUALITY = Object.freeze({
  best: { model: 'pose_landmarker_heavy.task', fps: 30 },
  fast: { model: 'pose_landmarker_full.task', fps: 15 },
});

export const MAX_VIDEO_SECONDS = 60;

/** Fetch a file reporting bytes received; total may be 0 if the server sends no length. */
export async function fetchWithProgress(url, onProgress, signal) {
  const res = await fetch(url, { signal });
  if (!res.ok || !res.body) throw new Error(`Could not download the AI model (${res.status}).`);
  const total = Number(res.headers.get('Content-Length')) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress?.(received, total);
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.length;
  }
  return bytes;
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
      fetchWithProgress(new URL(`models/${model}`, VENDOR).href, onProgress, signal),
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
      await seek(video, t, { signal });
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
