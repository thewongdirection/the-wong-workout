// Talking to the outside world: the coach API and saving files.
// Kept in one module so a future native wrapper (e.g. Capacitor) only swaps this file's internals.

import { validateCoaching } from './coach-contract.js';

/**
 * Coach endpoint: same-origin by default. A packaged mobile app sets
 * <meta name="coach-api" content="https://your-deployment.example/api/coach">.
 */
export function coachUrl(doc = globalThis.document) {
  return doc?.querySelector('meta[name="coach-api"]')?.content?.trim() || 'api/coach';
}

const COACH_UNAVAILABLE = 'Coaching isn’t available right now. Your results above are unaffected.';

/** What to tell the user when coaching failed: rate limits say when to come back, anything else is ours to fix. */
export const coachErrorText = (err) => err.rateLimitMessage ?? COACH_UNAVAILABLE;

/** @returns {Promise<{headline, strengths, fixes, nextSession}>} */
export async function requestCoaching(payload, { signal, fetchImpl = globalThis.fetch } = {}) {
  const res = await fetchImpl(coachUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = typeof data.error === 'string' ? data.error : null;
    throw Object.assign(new Error(message ?? `Coaching failed (${res.status}).`), { rateLimitMessage: res.status === 429 ? message : null });
  }
  return validateCoaching(data.coaching);
}

/**
 * Offer a generated file as a download. Returns true if a download was started,
 * false if this browser can't download files (e.g. some in-app browsers).
 * A started download is not proof the file was kept, so don't report "Saved".
 */
export function saveFile(blob, filename, { doc = globalThis.document, revokeAfterMs = 10_000 } = {}) {
  const a = doc.createElement('a');
  if (!('download' in a)) return false;
  const url = URL.createObjectURL(blob);
  Object.assign(a, { href: url, download: filename });
  doc.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), revokeAfterMs);
  return true;
}

/** 'fast' on phones and tablets, which take minutes over the larger model; 'best' elsewhere. */
export function defaultQuality({ userAgentData, matches = (query) => matchMedia(query).matches } = navigator) {
  return userAgentData?.mobile || matches('(pointer: coarse)') ? 'fast' : 'best';
}

/** Stop the screen locking, which would halt the video, where supported. Returns a function to allow it again. */
export function keepScreenOn(wakeLock = navigator.wakeLock) {
  const lock = wakeLock?.request('screen').catch(() => null);
  return () => void lock?.then((held) => held?.release());
}

/** Whether the visitor has asked their browser to use less data (Chrome on Android). */
export const savesData = (connection = navigator.connection) => Boolean(connection?.saveData);
