// <video> element helpers: waiting for media events with cancellation and a
// timeout, loading a clip, reading its duration and seeking. No DOM globals,
// so they run in Node tests against a fake video element.

export const VIDEO_TIMEOUT_MS = 15_000;

/** The video gave no answer in time, as opposed to reporting an error. */
export class VideoTimeoutError extends Error {
  constructor() {
    super('The video stopped responding. Please try again.');
  }
}

export const abortError = () => new DOMException('Cancelled', 'AbortError');

/**
 * Resolve on the next `event` on `target` for which `until()` holds; reject on
 * the target's 'error' event, when `signal` aborts (AbortError), or after `timeoutMs`.
 */
export function waitForEvent(target, event, { signal, timeoutMs = VIDEO_TIMEOUT_MS, until = () => true, failMessage = 'The video could not be decoded.' } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const settle = (fn, value) => {
      clearTimeout(timer);
      target.removeEventListener(event, onEvent);
      target.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
      fn(value);
    };
    const onEvent = () => until() && settle(resolve);
    const onError = () => settle(reject, new Error(failMessage));
    const onAbort = () => settle(reject, abortError());
    const timer = setTimeout(() => settle(reject, new VideoTimeoutError()), timeoutMs);
    target.addEventListener(event, onEvent);
    target.addEventListener('error', onError);
    signal?.addEventListener('abort', onAbort);
  });
}

/** Point the video at `url` and wait until its first frame is ready. */
export function loadVideo(video, url, options = {}) {
  const loaded = waitForEvent(video, 'loadeddata', {
    failMessage: 'This video format isn’t supported by your browser. Try an MP4.',
    ...options,
  });
  video.src = url;
  video.load();
  return loaded;
}

/**
 * Call `draw(t)` now and whenever the video shows a new picture, with that picture's time.
 * Browsers that can't say when that is get a call per screen refresh. Returns a stop function.
 */
export function onEachFrame(video, draw) {
  const framed = Boolean(video.requestVideoFrameCallback);
  let request;
  const next = () => {
    request = framed ? video.requestVideoFrameCallback(onFrame) : requestAnimationFrame(onFrame);
  };
  const onFrame = (_, frame) => {
    draw(frame?.mediaTime ?? video.currentTime);
    next();
  };
  draw(video.currentTime);
  next();
  return () => (framed ? video.cancelVideoFrameCallback(request) : cancelAnimationFrame(request));
}

/** Let go of the video's file and decoder. */
export function unloadVideo(video) {
  video.removeAttribute('src');
  video.load();
}

/** Seek to time t (seconds) and wait until that frame is ready. */
export function seek(video, t, options = {}) {
  const seeked = waitForEvent(video, 'seeked', options);
  video.currentTime = t;
  return seeked;
}

/** The video's size, shrunk if needed so its longer side is at most `maxSide`. Even numbers, as video encoders need. */
export function fitWithin({ videoWidth, videoHeight }, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(videoWidth, videoHeight));
  const even = (n) => Math.max(2, 2 * Math.round((n * scale) / 2));
  return { width: even(videoWidth), height: even(videoHeight) };
}

/** Longest side of what is drawn and saved: 1080p. Phones struggle to do either in 4K. */
export const MAX_OUTPUT_SIDE = 1920;

/**
 * The video's duration in seconds. Files written by MediaRecorder (WebM, like
 * this app's own exports) often report Infinity until the browser has scanned
 * to the end; the standard workaround is to seek far past the end once and wait
 * for the real duration, then seek back to the start.
 */
export async function readDuration(video, options = {}) {
  if (video.duration === Infinity) {
    const known = waitForEvent(video, 'durationchange', { ...options, until: () => Number.isFinite(video.duration) });
    await Promise.all([known, seek(video, 1e101, options)]);
    await seek(video, 0, options);
  }
  return video.duration;
}
