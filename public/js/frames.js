// Reads a clip's frames in order, as small copies for the pose model.
//
// The clip is played through once. Jumping to each frame instead makes the decoder
// start over hundreds of times, and phones give up on that part-way through a 4K
// recording. Seeking remains for browsers that can't report each frame as it plays,
// and to carry on from where playback stalled.

import { abortError, fitWithin, loadVideo, seek, VideoTimeoutError } from './video.js';

/** Longest side of the copies. The model looks at 256 px crops, so more only costs memory. */
const COPY_SIZE = 960;
/** Frames copied before playback pauses for them to be tracked. Bounds memory. */
const BATCH = 12;
const STALL_MS = 5000;
/** Past this share of a clip, a stall is taken as the end of its frames. */
const CLIP_END_SHARE = 0.9;

const pageHidden = () => Boolean(globalThis.document?.hidden);

/**
 * Yield {t, image} about every 1/fps seconds. An image is only valid until the next
 * one is asked for. The video must be visible, or browsers may not report its frames.
 */
export async function* readFrames(video, { fps, duration, signal, createCanvas = () => document.createElement('canvas') }) {
  const step = 1 / fps;
  const size = fitWithin(video, COPY_SIZE);
  const canvases = Array.from({ length: BATCH }, () => Object.assign(createCanvas(), size));
  const copyTo = (canvas) => {
    canvas.getContext('2d', { alpha: false }).drawImage(video, 0, 0, size.width, size.height);
    return canvas;
  };

  let last = null;
  const nearEnd = () => last !== null && last >= duration * CLIP_END_SHARE;
  try {
    if (video.requestVideoFrameCallback) {
      try {
        while (!video.ended) {
          for (const frame of await playBatch(video, { canvases, copyTo, step, after: last, signal })) {
            last = frame.t;
            yield frame;
          }
        }
        return;
      } catch (err) {
        if (!(err instanceof VideoTimeoutError)) throw err;
        if (nearEnd()) return;
        await loadVideo(video, video.src, { signal }); // the stalled element may be stuck
      }
    }
    for (let t = last === null ? step / 2 : last + step; t < duration; t += step) {
      await seek(video, t, { signal, timeoutMs: nearEnd() ? STALL_MS : undefined });
      last = t;
      yield { t, image: copyTo(canvases[0]) };
    }
  } catch (err) {
    if (!(err instanceof VideoTimeoutError && nearEnd())) throw err;
  } finally {
    video.pause();
  }
}

/** Play until every canvas holds a frame, or the clip ends; resolves to the frames, paused. */
function playBatch(video, { canvases, copyTo, step, after, signal }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const frames = [];
    let due = after === null ? 0 : after + step;
    let request;
    let timer;
    const settle = (fn, value) => {
      clearTimeout(timer);
      video.cancelVideoFrameCallback(request);
      video.removeEventListener('ended', onEnded);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
      video.pause();
      fn(value);
    };
    const onEnded = () => settle(resolve, frames);
    const onError = () => settle(reject, new Error('The video could not be decoded.'));
    const onAbort = () => settle(reject, abortError());
    // Browsers stop playback in a hidden tab, which is not a stall.
    const onQuiet = () => {
      if (pageHidden()) watch();
      else if (frames.length) settle(resolve, frames); // keep these; the next batch reports a real stall
      else settle(reject, new VideoTimeoutError());
    };
    const watch = () => {
      clearTimeout(timer);
      timer = setTimeout(onQuiet, STALL_MS);
    };
    const onFrame = (_, { mediaTime }) => {
      watch();
      if (mediaTime >= due - step / 4) { // frame times jitter
        frames.push({ t: mediaTime, image: copyTo(canvases[frames.length]) });
        due = mediaTime + step;
      }
      if (frames.length === canvases.length) settle(resolve, frames);
      else request = video.requestVideoFrameCallback(onFrame);
    };
    video.addEventListener('ended', onEnded);
    video.addEventListener('error', onError);
    signal?.addEventListener('abort', onAbort);
    request = video.requestVideoFrameCallback(onFrame);
    watch();
    video.play().catch(() => {}); // if it never plays, `watch` reports it
  });
}
