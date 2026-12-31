// Tracks the lifter through a clip: reads its frames and finds the pose in each.

import { readFrames } from './frames.js';
import { QUALITY } from './models.js';
import { abortError, readDuration } from './video.js';
import { createWorkerDetector } from './worker-detector.js';

export const MAX_VIDEO_SECONDS = 60;

/**
 * Start `load(onProgress)` once and let any number of callers wait for it. Returns
 * `join({onProgress, signal})`: progress so far is reported at once, then as it comes.
 */
export function shareLoad(load) {
  const listeners = new Set();
  let latest = null;
  const result = load((...progress) => {
    latest = progress;
    for (const listener of listeners) listener(...progress);
  });
  return async function join({ onProgress, signal }) {
    if (signal?.aborted) throw abortError();
    let onAbort;
    const aborted = new Promise((_, reject) => {
      onAbort = () => reject(abortError());
      signal?.addEventListener('abort', onAbort);
    });
    if (onProgress) {
      listeners.add(onProgress);
      if (latest) onProgress(...latest);
    }
    try {
      return await Promise.race([result, aborted]);
    } finally {
      listeners.delete(onProgress);
      signal?.removeEventListener('abort', onAbort);
    }
  };
}

/** Whether to run detectors in a worker. Turned off for the rest of the visit once one fails. */
let useWorker = true;

/** Start a detector in the background, or on the page if that isn't possible. */
async function startDetector(model, onProgress) {
  if (useWorker) {
    try {
      return { detector: await createWorkerDetector(model, { onProgress }), background: true };
    } catch {
      useWorker = false;
    }
  }
  const { createDetector } = await import('./detector.js');
  return { detector: await createDetector(model, { onProgress, inWorker: false }), background: false };
}

export class PoseTracker {
  static #cache = new Map();

  /**
   * Load (once per quality) a tracker. The load is shared, so it can be started early
   * and joined later. `signal` only stops this caller from waiting: the download goes
   * on, ready for the next try.
   */
  static load(quality, { onProgress, signal } = {}) {
    if (!PoseTracker.#cache.has(quality)) {
      const load = shareLoad(async (report) => new PoseTracker(await startDetector(QUALITY[quality].model, report)));
      PoseTracker.#cache.set(quality, load);
      load({}).catch(() => PoseTracker.#cache.delete(quality));
    }
    return PoseTracker.#cache.get(quality)({ onProgress, signal });
  }

  #detector;
  /** Whether the page stays free while a pose is being found, so the clip can play on. */
  #background;
  // Kept strictly increasing across every call and every video: MediaPipe rejects
  // timestamps that go backwards, and a monotonic clock is valid whatever the graph's state.
  #clockMs = 0;

  constructor({ detector, background }) {
    this.#detector = detector;
    this.#background = background;
  }

  /**
   * Go through the video at `fps`, returning one entry per sampled frame:
   * {t, landmarks: [{x, y, z, visibility}] | null}. Coordinates are 0–1.
   */
  async track(video, { fps, onProgress, signal, copyFrame }) {
    const duration = await readDuration(video, { signal });
    if (!Number.isFinite(duration) || duration <= 0) throw new Error('This video could not be read.');
    if (duration > MAX_VIDEO_SECONDS + 0.5) throw new Error(`Please use a clip of ${MAX_VIDEO_SECONDS} seconds or less.`);

    await this.#ask(() => this.#detector.restart());
    const frames = [];
    let previous = null;
    for await (const { t, image } of readFrames(video, { fps, duration, signal, background: this.#background, copyFrame })) {
      const elapsedMs = previous === null ? 1000 / fps : (t - previous) * 1000;
      previous = t;
      this.#clockMs += Math.max(1, Math.round(elapsedMs));
      frames.push({ t, landmarks: await this.#ask(() => this.#detector.detect(image, this.#clockMs)) });
      onProgress?.(Math.min(1, t / duration));
      if (!this.#background) await new Promise((resume) => setTimeout(resume)); // let the page repaint and Cancel work
    }
    return frames;
  }

  /** Use the detector. If it breaks, the next try starts a new one, on the page. */
  async #ask(request) {
    try {
      return await request();
    } catch {
      useWorker = false;
      PoseTracker.#cache.clear();
      throw new Error('Tracking stopped unexpectedly. Please try again.');
    }
  }
}
