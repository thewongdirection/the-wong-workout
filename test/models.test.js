// Pose model files: one manifest (public/js/models.js) drives both the vendor
// script that writes the parts and the browser code that downloads them.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MAX_ASSET_BYTES, MAX_PART_BYTES, MODELS, modelParts, QUALITY } from '../public/js/models.js';
import { concatBytes, fetchModel, fetchWithProgress, modelUrls } from '../public/js/model-download.js';
import { FONTS_DIR, oversizedFiles, RUNTIME_DIR, splitModel, staleModelFiles } from '../scripts/vendor.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const MODELS_DIR = path.join(PUBLIC, 'vendor', 'models');

/** Bytes 0..n-1 with a pattern, so misplaced parts are detected. */
function patterned(n) {
  const bytes = new Uint8Array(n);
  for (let i = 0; i < n; i++) bytes[i] = (i * 31 + (i >> 8)) & 255;
  return bytes;
}

/** A fake fetch serving `files` (url → bytes) in `chunk`-sized pieces. */
function fakeFetch(files, { chunk = 1000, withLength = true, encoding, status = {} } = {}) {
  const requested = [];
  const fetchImpl = async (url, init) => {
    requested.push({ url, signal: init?.signal });
    const bytes = files[url];
    if (!bytes || status[url]) return new Response('missing', { status: status[url] ?? 404 });
    let offset = 0;
    const body = new ReadableStream({
      pull(controller) {
        if (offset >= bytes.length) return controller.close();
        controller.enqueue(bytes.slice(offset, offset + chunk));
        offset += chunk;
      },
    });
    const headers = {};
    if (withLength) headers['Content-Length'] = String(encoding ? Math.ceil(bytes.length / 3) : bytes.length);
    if (encoding) headers['Content-Encoding'] = encoding;
    return new Response(body, { headers });
  };
  return { requested, fetchImpl };
}

describe('model manifest', () => {
  it('keeps a small model as one file under its own name', () => {
    assert.deepEqual(modelParts(MODELS.full), [{ file: 'pose_landmarker_full.5134a3aa.task', start: 0, end: MODELS.full.bytes }]);
  });

  it('splits the heavy model into contiguous .task parts, each under the 25 MiB asset limit', () => {
    const parts = modelParts(MODELS.heavy);
    assert.ok(MODELS.heavy.bytes > MAX_ASSET_BYTES, 'the heavy model is what needs splitting');
    assert.deepEqual(parts.map((p) => p.file), ['pose_landmarker_heavy.64437af8.part1.task', 'pose_landmarker_heavy.64437af8.part2.task']);
    assert.equal(parts[0].start, 0);
    assert.equal(parts.at(-1).end, MODELS.heavy.bytes);
    for (const [i, p] of parts.entries()) {
      assert.ok(p.end - p.start <= MAX_PART_BYTES && MAX_PART_BYTES < MAX_ASSET_BYTES);
      if (i) assert.equal(p.start, parts[i - 1].end);
    }
  });

  it('splits at exact multiples without an empty last part', () => {
    assert.deepEqual(modelParts({ name: 'm.task', bytes: 20, sha256: '0123456789ab' }, 10).map((p) => [p.file, p.end - p.start]), [['m.01234567.part1.task', 10], ['m.01234567.part2.task', 10]]);
  });

  it('round-trips: splitting then joining reproduces the original bytes', () => {
    const model = { ...MODELS.heavy };
    const original = patterned(model.bytes);
    const parts = splitModel(model, original);
    assert.equal(parts.length, 2);
    const joined = concatBytes(parts.map((p) => p.data));
    assert.equal(Buffer.compare(Buffer.from(joined), Buffer.from(original)), 0);
  });
});

describe('vendor script and page agree', () => {
  // These files are cached for a year, so an old name must never serve a new version.
  it('the app uses the runtime and font folders of the installed versions', async () => {
    const detector = await readFile(path.join(PUBLIC, 'js', 'detector.js'), 'utf8');
    assert.ok(detector.includes(`'../vendor/${RUNTIME_DIR}/vision_bundle.mjs'`) && detector.includes(`new URL('../vendor/${RUNTIME_DIR}', import.meta.url)`));
    const css = await readFile(path.join(PUBLIC, 'styles.css'), 'utf8');
    const fonts = [...css.matchAll(/url\(vendor\/([^/]+)\//g)].map((m) => m[1]);
    assert.ok(fonts.length > 0 && fonts.every((dir) => dir === FONTS_DIR), fonts.join());
  });

  it('the tracking choices offer exactly the models the manifest describes', () => {
    assert.deepEqual(new Set(Object.values(QUALITY).map((q) => q.model)), new Set(Object.values(MODELS)));
  });

  it('the page requests each model as the manifest\'s files, in order, under vendor/models/', () => {
    for (const model of Object.values(MODELS)) {
      const urls = modelUrls(model, new URL('https://x.test/vendor/'));
      assert.deepEqual(urls, modelParts(model).map(({ file }) => `https://x.test/vendor/models/${file}`));
    }
  });

  it('neither file hard-codes model file names', async () => {
    for (const file of ['public/js/model-download.js', 'public/js/detector.js', 'scripts/vendor.mjs']) {
      const source = await readFile(path.join(ROOT, file), 'utf8');
      assert.doesNotMatch(source, /pose_landmarker|\.task['`]/, file);
    }
  });

  it('public/vendor/models holds exactly the manifest\'s files, which join into the pinned models', async () => {
    assert.deepEqual(await staleModelFiles(MODELS_DIR), []);
    for (const model of Object.values(MODELS)) {
      const parts = await Promise.all(modelParts(model).map(({ file }) => readFile(path.join(MODELS_DIR, file))));
      modelParts(model).forEach(({ start, end }, i) => assert.equal(parts[i].length, end - start));
      assert.equal(createHash('sha256').update(Buffer.concat(parts)).digest('hex'), model.sha256, model.name);
    }
  });

  it('no file under public/ exceeds the 25 MiB static asset limit', async () => {
    assert.deepEqual(await oversizedFiles(PUBLIC), []);
  });

  it('oversizedFiles finds a file over the limit', async () => {
    const found = await oversizedFiles(MODELS_DIR, MAX_PART_BYTES - 1);
    assert.deepEqual(found.map((f) => path.basename(f.file)), ['pose_landmarker_heavy.64437af8.part1.task']);
  });
});

describe('multi-part model download', () => {
  const base = 'https://x.test/';
  const parts = [patterned(2500), patterned(1200).reverse(), patterned(10)];
  const files = Object.fromEntries(parts.map((b, i) => [`${base}p${i}`, b]));
  const urls = Object.keys(files);

  it('joins the parts in order and reports progress across all of them', async () => {
    const { fetchImpl } = fakeFetch(files);
    const progress = [];
    const bytes = await fetchWithProgress(urls, { onProgress: (got, total) => progress.push([got, total]), fetchImpl });
    assert.equal(Buffer.compare(Buffer.from(bytes), Buffer.concat(parts)), 0);
    const total = 2500 + 1200 + 10;
    assert.ok(progress.every(([, t]) => t === total), 'total is the sum of Content-Lengths from the start');
    assert.ok(progress.every(([got], i) => i === 0 || got > progress[i - 1][0]), 'received only grows');
    assert.deepEqual(progress.at(-1), [total, total]);
  });

  it('reports an unknown total (0) when a part has no Content-Length', async () => {
    const { fetchImpl } = fakeFetch(files, { withLength: false });
    const progress = [];
    await fetchWithProgress(urls, { onProgress: (got, total) => progress.push([got, total]), fetchImpl });
    assert.ok(progress.every(([, t]) => t === 0));
    assert.equal(progress.at(-1)[0], 2500 + 1200 + 10);
  });

  it('ignores Content-Length of compressed responses (it counts compressed bytes)', async () => {
    const { fetchImpl } = fakeFetch(files, { encoding: 'gzip' });
    const progress = [];
    await fetchWithProgress(urls, { onProgress: (got, total) => progress.push([got, total]), fetchImpl });
    assert.ok(progress.every(([, t]) => t === 0));
  });

  it('uses the expected size as the total when the caller knows it', async () => {
    const { fetchImpl } = fakeFetch(files, { encoding: 'gzip' });
    const progress = [];
    await fetchWithProgress(urls, { onProgress: (got, total) => progress.push([got, total]), expectedBytes: 3710, fetchImpl });
    assert.deepEqual(progress.at(-1), [3710, 3710]);
  });

  it('fails clearly when any part is missing', async () => {
    const { fetchImpl } = fakeFetch(files, { status: { [urls[1]]: 404 } });
    await assert.rejects(fetchWithProgress(urls, { fetchImpl }), /Could not download the AI model \(404\)/);
  });

  it('passes the abort signal to every request', async () => {
    const { fetchImpl, requested } = fakeFetch(files);
    const { signal } = new AbortController();
    await fetchWithProgress(urls, { signal, fetchImpl });
    assert.ok(requested.every((r) => r.signal === signal));
  });

  /** A one-file model whose manifest entry matches `bytes`. */
  const pinned = (bytes) => ({ name: 'n.task', bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });

  it('fetchModel accepts the pinned bytes and refuses a single flipped one', async () => {
    const bytes = patterned(5000);
    const model = pinned(bytes);
    const fetching = (served, options) =>
      fetchModel(model, { fetchImpl: fakeFetch({ [modelUrls(model)[0]]: served }).fetchImpl, ...options });
    assert.deepEqual(await fetching(bytes), bytes);
    const flipped = bytes.slice();
    flipped[4321] ^= 1;
    await assert.rejects(fetching(flipped), /damaged/);
    // Plain HTTP: the browser has no crypto.subtle, so only the size can be checked.
    assert.deepEqual(await fetching(flipped, { subtle: null }), flipped);
  });

  it('fetchModel downloads every part of a model and checks the total size', async () => {
    const model = { name: 'm.task', bytes: 3 * MAX_PART_BYTES + 5, sha256: '0123456789ab' };
    const urlsFor = modelUrls(model);
    assert.equal(urlsFor.length, 4);
    // Serve the parts truncated: the joined size no longer matches the manifest.
    const short = Object.fromEntries(urlsFor.map((u) => [u, patterned(10)]));
    const { fetchImpl, requested } = fakeFetch(short);
    await assert.rejects(fetchModel(model, { fetchImpl }), /incomplete/);
    assert.deepEqual(requested.map((r) => r.url), urlsFor);

    const exact = pinned(patterned(40));
    const { fetchImpl: ok } = fakeFetch({ [modelUrls(exact)[0]]: patterned(40) }, { chunk: 7, withLength: false });
    const progress = [];
    assert.equal((await fetchModel(exact, { onProgress: (got, total) => progress.push([got, total]), fetchImpl: ok })).length, 40);
    assert.ok(progress.every(([, t]) => t === 40), 'the manifest size is the total');
  });
});
