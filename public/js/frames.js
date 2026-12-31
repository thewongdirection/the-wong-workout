// Reads a clip's frames in order, as small copies for the pose model.
//
// The clip is played through once. Jumping to each frame instead makes the decoder
// start over hundreds of times, and phones give up on that part-way through a 4K
// recording. Seeking remains for browsers that can't report each frame as it plays,
// and to carry on from where playback stalled.

import { abortError, fitWithin, loadVideo, seek, VideoTimeoutError } from './video.js';

/** Longest side of the copies. The model looks at 256 px crops, so more only costs memory. */
const COPY_SIZE = 960;
/** Copies waiting to be tracked before playback pauses. Bounds memory. */
const MAX_WAITING = 12;
const STALL_MS = 5000;
/** Past this share of a clip, a stall is taken as the end of its frames. */
const CLIP_END_SHARE = 0.9;

const pageHidden = () => Boolean(globalThis.document?.hidden);

/** A function that copies the video's current picture into a new ImageBitmap. */
function frameCopier(video) {
  const { width, height } = fitWithin(video, COPY_SIZE);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { alpha: false });
  return () => {
    ctx.drawImage(video, 0, 0, width, height);
    return canvas.transferToImageBitmap();
  };
}

/**
 * Yield {t, image} about every 1/fps seconds; the caller must close each image. The
 * video must be visible, or browsers may not report its frames. `background` says the
 * caller leaves the page free while it handles a frame, so the clip can play on
 * meanwhile; if not, frames shown in that time would be missed.
 */
export async function* readFrames(video, { fps, duration, signal, background, copyFrame = frameCopier(video) }) {
  const step = 1 / fps;
  let last = null;
  const nearEnd = () => last !== null && last >= duration * CLIP_END_SHARE;
  try {
    if (video.requestVideoFrameCallback) {
      try {
        for await (const frame of playFrames(video, { step, background, copyFrame, signal })) {
          last = frame.t;
          yield frame;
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
      yield { t, image: copyFrame() };
    }
  } catch (err) {
    if (!(err instanceof VideoTimeoutError && nearEnd())) throw err;
  }
}

/** Play the clip, yielding copies of its frames. Pauses while too many are waiting. */
async function* playFrames(video, { step, background, copyFrame, signal }) {
  const waiting = [];
  const resumeAt = background ? MAX_WAITING / 2 : 0;
  let holding = false; // paused by us, to let the caller catch up
  let failure = null;
  let due = 0;
  let request;
  let timer;
  let wake = () => {};

  const fail = (err) => {
    failure ??= err;
    wake();
  };
  // Browsers stop playback in a hidden tab, which is not a stall.
  const onQuiet = () => (pageHidden() ? watch() : fail(new VideoTimeoutError()));
  const watch = () => {
    clearTimeout(timer);
    if (!holding) timer = setTimeout(onQuiet, STALL_MS);
  };
  const play = () => {
    holding = false;
    watch();
    video.play().catch(() => {}); // if it never plays, `watch` reports it
  };
  const hold = () => {
    holding = true;
    clearTimeout(timer);
    video.pause();
  };
  const onFrame = (_, { mediaTime }) => {
    request = video.requestVideoFrameCallback(onFrame);
    watch();
    if (mediaTime < due - step / 4) return; // frame times jitter
    waiting.push({ t: mediaTime, image: copyFrame() });
    due = mediaTime + step;
    if (waiting.length >= MAX_WAITING) hold();
    wake();
  };
  const onEnded = () => {
    clearTimeout(timer);
    wake();
  };
  const onError = () => fail(new Error('The video could not be decoded.'));
  const onAbort = () => fail(abortError());

  video.addEventListener('ended', onEnded);
  video.addEventListener('error', onError);
  signal?.addEventListener('abort', onAbort);
  request = video.requestVideoFrameCallback(onFrame);
  try {
    play();
    for (;;) {
      if (signal?.aborted) throw abortError();
      const over = video.ended || failure !== null;
      if (waiting.length && (background || holding || over)) {
        yield waiting.shift();
        if (holding && waiting.length <= resumeAt && !over) play();
      } else if (failure) throw failure;
      else if (over) return;
      else await new Promise((resolve) => (wake = resolve));
    }
  } finally {
    clearTimeout(timer);
    video.cancelVideoFrameCallback(request);
    video.removeEventListener('ended', onEnded);
    video.removeEventListener('error', onError);
    signal?.removeEventListener('abort', onAbort);
    video.pause();
    for (const { image } of waiting) image.close();
  }
}
