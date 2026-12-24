// Renders the video with its overlay into a new video file using MediaRecorder.
// Plays the clip once in real time (muted) while recording a canvas stream.

import { abortError, fitWithin, MAX_OUTPUT_SIDE, seek, waitForEvent } from './video.js';

const MIME_CANDIDATES = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];

export function pickRecordingType(isSupported = (t) => globalThis.MediaRecorder?.isTypeSupported?.(t)) {
  return MIME_CANDIDATES.find((t) => isSupported(t)) ?? null;
}

export function extensionFor(mimeType) {
  return mimeType?.startsWith('video/mp4') ? 'mp4' : 'webm';
}

/**
 * @param video   a loaded <video> element (its source is the user's clip)
 * @param draw    (ctx, t) => void, draws the overlay for time t
 * @param signal  AbortSignal: stops recording (and rejects with AbortError); an
 *                already-aborted signal rejects before anything starts
 * @returns       Promise<Blob>
 */
export async function recordAnnotatedVideo(video, draw, { onProgress, signal } = {}) {
  if (signal?.aborted) throw abortError();
  const mimeType = pickRecordingType();
  if (!mimeType) throw new Error('This browser cannot save video. Try the latest Chrome or Safari.');

  const canvas = document.createElement('canvas');
  Object.assign(canvas, fitWithin(video, MAX_OUTPUT_SIDE));
  const ctx = canvas.getContext('2d');
  const stream = canvas.captureStream(30);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 });
  const chunks = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise((resolve) => (recorder.onstop = resolve));

  const wasMuted = video.muted;
  let frameHandle = 0;
  const paint = () => {
    if (signal?.aborted) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    draw(ctx, video.currentTime);
    onProgress?.(video.currentTime / video.duration);
    if (!video.ended) frameHandle = requestAnimationFrame(paint);
  };

  try {
    video.pause();
    video.muted = true;
    await seek(video, 0, { signal });
    recorder.start(250);
    await video.play();
    paint();
    // Real-time playback: allow the clip's length plus a margin for stalls.
    const playSeconds = Number.isFinite(video.duration) ? video.duration : 60;
    await waitForEvent(video, 'ended', { signal, timeoutMs: (playSeconds + 30) * 1000 });
    paint(); // final frame
  } finally {
    cancelAnimationFrame(frameHandle);
    video.pause();
    video.muted = wasMuted;
    if (recorder.state !== 'inactive') recorder.stop();
    stream.getTracks().forEach((track) => track.stop());
  }
  await stopped;
  return new Blob(chunks, { type: mimeType.split(';')[0] });
}
