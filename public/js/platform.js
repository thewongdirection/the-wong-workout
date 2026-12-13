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

/** @returns {Promise<{headline, strengths, fixes, nextSession}>} */
export async function requestCoaching(payload, { signal, fetchImpl = globalThis.fetch } = {}) {
  const res = await fetchImpl(coachUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : `Coaching failed (${res.status}).`);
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
