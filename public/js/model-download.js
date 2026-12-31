// Downloads a pose model's files, with progress, and checks they are the pinned ones.

import { modelParts } from './models.js';

const VENDOR = new URL('../vendor/', import.meta.url);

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
