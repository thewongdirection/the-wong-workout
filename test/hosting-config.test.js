// Keeps the three hosts in step: the Node server (server/http-shared.js),
// Vercel (vercel.json) and Cloudflare (public/_headers, wrangler.jsonc).

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_CLIENT_LIMIT_PER_MIN,
  DEFAULT_GLOBAL_LIMIT_PER_MIN,
  SECURITY_HEADERS,
  VENDOR_CACHE_CONTROL,
} from '../server/http-shared.js';
import { createServer, resolveStaticPath } from '../server/server.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const read = (file) => readFile(path.join(ROOT, file), 'utf8');

/** Cloudflare _headers: {path pattern: {header: value}}. */
function parseHeadersFile(text) {
  const rules = {};
  let current = null;
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      current = rules[line.trim()] = {};
      continue;
    }
    assert.ok(current, `header line before any path: ${line}`);
    const colon = line.indexOf(':');
    current[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  return rules;
}

/** JSON with // comments (whole-line only, as wrangler.jsonc uses them). */
const parseJsonc = (text) => JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));

describe('security and cache headers match on every host', () => {
  it('vercel.json sends exactly the Node server security headers, and the vendor cache rule', async () => {
    const config = JSON.parse(await read('vercel.json'));
    const rule = (source) => Object.fromEntries(config.headers.find((h) => h.source === source).headers.map((h) => [h.key, h.value]));
    assert.deepEqual(rule('/(.*)'), { ...SECURITY_HEADERS });
    assert.deepEqual(rule('/vendor/(.*)'), { 'Cache-Control': VENDOR_CACHE_CONTROL });
  });

  it('public/_headers sends exactly the Node server security headers, and the vendor cache rule', async () => {
    const rules = parseHeadersFile(await read('public/_headers'));
    assert.deepEqual(Object.keys(rules), ['/*', '/vendor/*']);
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) assert.equal(rules['/*'][name], value, name);
    assert.deepEqual(rules['/*'], { ...SECURITY_HEADERS });
    assert.deepEqual(rules['/vendor/*'], { 'Cache-Control': VENDOR_CACHE_CONTROL });
  });

  it('keeps every _headers line within Cloudflare\'s 2,000-character limit', async () => {
    for (const line of (await read('public/_headers')).split('\n')) assert.ok(line.length <= 2000);
  });

  it('loads styles and fonts from this site only', () => {
    const csp = SECURITY_HEADERS['Content-Security-Policy'];
    assert.match(csp, /style-src 'self';/);
    assert.match(csp, /font-src 'self';/);
    assert.doesNotMatch(csp, /https?:/);
  });
});

describe('public/_headers is configuration, not content', () => {
  it('is never served by the Node server', async () => {
    assert.equal(resolveStaticPath(PUBLIC, '/_headers'), null);
    const server = createServer({ coachEndpoint: () => {} });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/_headers`);
      assert.equal(res.status, 404);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});

describe('wrangler.jsonc', () => {
  const load = async () => parseJsonc(await read('wrangler.jsonc'));
  const schema = async () => JSON.parse(await read('node_modules/wrangler/config-schema.json')).definitions;

  it('uses only keys the installed wrangler config schema defines', async () => {
    const [config, defs] = await Promise.all([load(), schema()]);
    const allowed = (props) => Object.keys(props);
    for (const key of Object.keys(config)) assert.ok(allowed(defs.RawConfig.properties).includes(key), `top-level ${key}`);
    for (const key of Object.keys(config.assets)) assert.ok(allowed(defs.Assets.properties).includes(key), `assets.${key}`);
    const limiter = defs.RawConfig.properties.ratelimits.items;
    for (const rl of config.ratelimits) {
      for (const key of limiter.required) assert.ok(key in rl, `ratelimits[].${key}`);
      for (const key of Object.keys(rl)) assert.ok(key in limiter.properties, `ratelimits[].${key}`);
      assert.ok(limiter.properties.simple.properties.period.enum.includes(rl.simple.period));
      assert.match(rl.namespace_id, /^[1-9]\d*$/);
    }
  });

  it('serves public/ through the ASSETS binding and routes the API to the Worker', async () => {
    const config = await load();
    assert.equal(config.name, 'the-wong-workout');
    assert.equal(config.main, 'cloudflare/worker.js');
    assert.ok(config.compatibility_flags.includes('nodejs_compat'));
    assert.match(config.compatibility_date, /^\d{4}-\d{2}-\d{2}$/);
    assert.deepEqual(
      { directory: config.assets.directory, binding: config.assets.binding },
      { directory: './public', binding: 'ASSETS' },
    );
    assert.deepEqual(config.assets.run_worker_first, ['/api/*']);
    assert.equal('account_id' in config, false);
  });

  it('mirrors the Node server rate-limit defaults, each in its own namespace', async () => {
    const limits = Object.fromEntries((await load()).ratelimits.map((rl) => [rl.name, rl]));
    assert.deepEqual(limits.COACH_CLIENT_LIMITER.simple, { limit: DEFAULT_CLIENT_LIMIT_PER_MIN, period: 60 });
    assert.deepEqual(limits.COACH_GLOBAL_LIMITER.simple, { limit: DEFAULT_GLOBAL_LIMIT_PER_MIN, period: 60 });
    assert.notEqual(limits.COACH_CLIENT_LIMITER.namespace_id, limits.COACH_GLOBAL_LIMITER.namespace_id);
  });
});
