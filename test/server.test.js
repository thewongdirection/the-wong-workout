import assert from 'node:assert/strict';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { clientKey, createCoachEndpoint } from '../server/http.js';
import { addressKey } from '../server/http-shared.js';
import { coachLimitsFromEnv, createCoachLimiter, createRateLimiter } from '../server/rate-limit.js';
import { createServer, resolveStaticPath } from '../server/server.js';

function rawRequest(port, text) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => socket.end(text));
    let data = '';
    socket.on('data', (d) => (data += d));
    socket.on('end', () => resolve(data));
    socket.on('error', reject);
  });
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');

describe('resolveStaticPath', () => {
  it('serves files inside public/', () => {
    assert.equal(resolveStaticPath(PUBLIC, '/'), path.join(PUBLIC, 'index.html'));
    assert.equal(resolveStaticPath(PUBLIC, '/js/app.js'), path.join(PUBLIC, 'js', 'app.js'));
  });

  for (const escape of ['/../package.json', '/..%2fpackage.json', '/%2e%2e/server/server.js', '/js/../../../etc/passwd.js']) {
    it(`keeps ${escape} inside public/`, () => {
      const resolved = resolveStaticPath(PUBLIC, escape);
      assert.ok(resolved === null || resolved.startsWith(PUBLIC + path.sep), resolved);
    });
  }

  for (const bad of ['/js/../../.env', '/.env', '/x%00.js', '/%E0%A4%A', '/server.ts']) {
    it(`refuses ${bad}`, () => assert.equal(resolveStaticPath(PUBLIC, bad), null));
  }
});

describe('rate limiter', () => {
  it('allows max per window then blocks, per key', () => {
    const allow = createRateLimiter({ windowMs: 1000, max: 2 });
    assert.deepEqual([allow('a', 0), allow('a', 1), allow('a', 2), allow('b', 2)], [true, true, false, true]);
    assert.equal(allow('a', 1001), true);
  });

  it('evicts the oldest clients when the key table is full, instead of blocking everyone', () => {
    const allow = createRateLimiter({ windowMs: 1000, max: 1, maxKeys: 2 });
    assert.equal(allow('a', 0), true);
    assert.equal(allow('b', 1), true);
    assert.equal(allow('c', 2), true); // table full of live entries: 'a' (oldest) is dropped
    assert.equal(allow('b', 3), false); // 'b' is still tracked
    assert.equal(allow('c', 4), false);
  });

  it('restarts a window at the back of the eviction order', () => {
    const allow = createRateLimiter({ windowMs: 1000, max: 1, maxKeys: 2 });
    allow('a', 0);
    allow('b', 500);
    assert.equal(allow('a', 1000), true); // a's window restarts: a is now newer than b
    assert.equal(allow('c', 1100), true); // evicts b, not a
    assert.equal(allow('a', 1200), false);
  });
});

describe('coach limiter (shared by the Node server and the Cloudflare Durable Object)', () => {
  const allowed = { allowed: true };
  const refused = (reason) => ({ allowed: false, reason });

  it('defaults to 10 a minute per client and 60 overall', () => {
    const check = createCoachLimiter();
    for (let i = 0; i < 10; i++) assert.deepEqual(check('a', i), allowed);
    assert.deepEqual(check('a', 10), refused('client'));
    for (let i = 0; i < 50; i++) assert.deepEqual(check(`other-${i}`, 11), allowed);
    assert.deepEqual(check('one-more', 12), refused('global'));
  });

  it('does not count a request its client limit refuses towards the global limit', () => {
    const check = createCoachLimiter({ clientMax: 1, globalMax: 2 });
    assert.deepEqual(check('a', 0), allowed);
    for (let i = 0; i < 5; i++) assert.deepEqual(check('a', 1), refused('client'));
    assert.deepEqual(check('b', 2), allowed);
    assert.deepEqual(check('c', 3), refused('global'));
  });

  it('starts both limits again when their window ends', () => {
    const check = createCoachLimiter({ clientMax: 1, globalMax: 1 });
    assert.deepEqual(check('a', 0), allowed);
    assert.deepEqual(check('a', 59_999), refused('client'));
    assert.deepEqual(check('b', 59_999), refused('global'));
    assert.deepEqual(check('a', 60_000), allowed);
  });

  it('caps tracked clients by dropping the oldest, without losing the global count', () => {
    const check = createCoachLimiter({ clientMax: 1, globalMax: 4, maxClients: 2 });
    for (const key of ['a', 'b', 'c']) assert.deepEqual(check(key, 0), allowed); // 'c' evicts 'a'
    assert.deepEqual(check('c', 1), refused('client'));
    assert.deepEqual(check('a', 2), allowed); // forgotten, but still counted globally
    assert.deepEqual(check('d', 3), refused('global'));
  });

  it('reads the limits from env, ignoring values that are not positive integers', () => {
    assert.deepEqual(coachLimitsFromEnv({ COACH_RATE_LIMIT_PER_MIN: '3', COACH_GLOBAL_LIMIT_PER_MIN: '7' }), { clientMax: 3, globalMax: 7 });
    for (const bad of [undefined, '', '0', '-1', '1.5', 'lots']) {
      assert.deepEqual(coachLimitsFromEnv({ COACH_RATE_LIMIT_PER_MIN: bad, COACH_GLOBAL_LIMIT_PER_MIN: bad }), { clientMax: 10, globalMax: 60 });
    }
  });
});

describe('clientKey', () => {
  const req = (xff, remoteAddress = '9.9.9.9') => ({ headers: { 'x-forwarded-for': xff }, socket: { remoteAddress } });
  it('ignores X-Forwarded-For unless trusted', () => assert.equal(clientKey(req('1.2.3.4, 10.0.0.1'), false), '9.9.9.9'));
  it('uses the hop the trusted proxy appended (rightmost), not the client-supplied first entry', () => {
    assert.equal(clientKey(req('1.2.3.4, 10.0.0.1'), true), '10.0.0.1');
    assert.equal(clientKey(req('spoofed-1, 203.0.113.7'), true), clientKey(req('spoofed-2, 203.0.113.7'), true));
  });
  it('falls back to the socket address when the header is missing or blank', () => {
    assert.equal(clientKey(req(undefined), true), '9.9.9.9');
    assert.equal(clientKey(req(' , '), true), '9.9.9.9');
  });
  it('keys IPv6 clients by /64 and unwraps IPv4-mapped addresses', () => {
    assert.equal(clientKey(req(undefined, '2001:db8:1:2:3:4:5:6'), false), '2001:db8:1:2::/64');
    assert.equal(clientKey(req(undefined, '2001:db8:1:2::9'), false), '2001:db8:1:2::/64');
    assert.equal(clientKey(req('2001:0DB8:0001:0002:aaaa::1'), true), '2001:db8:1:2::/64');
    assert.equal(clientKey(req(undefined, '::ffff:192.0.2.1'), false), '192.0.2.1');
    assert.equal(clientKey(req(undefined, '::1'), false), '0:0:0:0::/64');
  });
});

describe('addressKey (shared by the Node server and the Cloudflare Worker)', () => {
  for (const [address, key] of [
    ['203.0.113.7', '203.0.113.7'],
    ['2001:db8::', '2001:db8:0:0::/64'],
    ['::', '0:0:0:0::/64'],
    ['fe80::1%eth0', 'fe80:0:0:0::/64'],
    ['64:ff9b::192.0.2.1', '64:ff9b:0:0::/64'],
    ['::FFFF:198.51.100.4', '198.51.100.4'],
    ['1:2:3:4:5:6:7:8', '1:2:3:4::/64'],
    ['unknown', 'unknown'],
    ['1::2::3', '1::2::3'],
    ['::1]:80/x?', '::1]:80/x?'],
    ['12345::', '12345::'],
  ]) {
    it(`keys ${address} as ${key}`, () => assert.equal(addressKey(address), key));
  }
});

describe('HTTP server', () => {
  let server;
  let base;
  const seen = [];

  before(async () => {
    const coachEndpoint = createCoachEndpoint({
      handleCoach: async (body) => (seen.push(body), { status: 200, body: { coaching: { ok: true } } }),
      checkLimit: createCoachLimiter({ clientMax: 6 }),
      logger: { error() {} },
    });
    server = createServer({ coachEndpoint });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => new Promise((r) => server.close(r)));

  const post = (body, type = 'application/json') =>
    fetch(`${base}/api/coach`, { method: 'POST', headers: { 'Content-Type': type }, body });

  it('serves the app with security headers', async () => {
    const res = await fetch(`${base}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(await res.text(), /<title>The Wong Workout<\/title>/);
  });

  it('self-hosts every font the stylesheet uses and links nothing off-site', async () => {
    const css = await (await fetch(`${base}/styles.css`)).text();
    const fonts = [...css.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1].replace(/["']/g, ''));
    assert.equal(fonts.length, 4);
    for (const font of fonts) {
      const res = await fetch(`${base}/${font}`);
      assert.equal(res.status, 200, font);
      assert.equal(res.headers.get('content-type'), 'font/woff2');
    }
    const html = await (await fetch(`${base}/`)).text();
    assert.doesNotMatch(html, /(href|src)="(https?:)?\/\//);
  });

  it('serves ES modules with a JavaScript content type', async () => {
    const res = await fetch(`${base}/js/app.js`);
    assert.match(res.headers.get('content-type'), /text\/javascript/);
  });

  it('404s for missing files and does not serve outside public/', async () => {
    assert.equal((await fetch(`${base}/nope.html`)).status, 404);
    assert.equal((await fetch(`${base}/..%2fpackage.json`)).status, 404);
  });

  it('rejects non-GET on static files', async () => {
    assert.equal((await fetch(`${base}/`, { method: 'POST' })).status, 405);
  });

  it('accepts a JSON coach request', async () => {
    const res = await post(JSON.stringify({ hello: 1 }));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { coaching: { ok: true } });
    assert.deepEqual(seen.at(-1), { hello: 1 });
  });

  it('rejects wrong method, content type, bad JSON and oversized bodies', async () => {
    assert.equal((await fetch(`${base}/api/coach`)).status, 405);
    assert.equal((await post('{}', 'text/plain')).status, 415);
    assert.equal((await post('{not json')).status, 400);
    assert.equal((await post(JSON.stringify({ x: 'a'.repeat(20_000) }))).status, 413);
  });

  it('answers a malformed request-target with 400 and keeps serving', async () => {
    for (const target of ['//', '//evil.example/x', '*', 'http://localhost/']) {
      const raw = await rawRequest(server.address().port, `GET ${target} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
      assert.match(raw, /^HTTP\/1\.1 400 /, target);
    }
    assert.equal((await fetch(`${base}/`)).status, 200);
  });

  it('rate limits the coach endpoint', async () => {
    let last;
    for (let i = 0; i < 6; i++) last = await post('{}');
    assert.equal(last.status, 429);
    assert.equal(last.headers.get('retry-after'), '60');
  });
});

describe('rate limits', () => {
  let server;
  let base;
  const saved = process.env.COACH_GLOBAL_LIMIT_PER_MIN;

  before(async () => {
    process.env.COACH_GLOBAL_LIMIT_PER_MIN = '3';
    const coachEndpoint = createCoachEndpoint({
      handleCoach: async () => ({ status: 200, body: { coaching: {} } }),
      trustProxy: true,
      logger: { error() {} },
    });
    server = createServer({ coachEndpoint });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}/api/coach`;
  });
  after(() => {
    if (saved === undefined) delete process.env.COACH_GLOBAL_LIMIT_PER_MIN;
    else process.env.COACH_GLOBAL_LIMIT_PER_MIN = saved;
    return new Promise((r) => server.close(r));
  });

  it('caps total coach requests per minute across all clients (COACH_GLOBAL_LIMIT_PER_MIN)', async () => {
    const statuses = [];
    for (let i = 0; i < 5; i++) {
      const res = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.51.100.${i}` },
        body: '{}',
      });
      statuses.push(res.status);
    }
    assert.deepEqual(statuses, [200, 200, 200, 429, 429]);
  });
});

describe('static file errors', () => {
  it('turns a read error after the headers into a closed connection, not a crash', async () => {
    // /proc/self/mem stats as a regular file but every read fails (EIO).
    const root = await mkdtemp(path.join(os.tmpdir(), 'wong-static-'));
    await symlink('/proc/self/mem', path.join(root, 'broken.js'));
    const server = createServer({ root, coachEndpoint: () => {} });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      await fetch(`${base}/broken.js`).then((r) => r.text()).catch(() => null);
      await fetch(`${base}/broken.js`).then((r) => r.text()).catch(() => null);
      assert.equal((await fetch(`${base}/missing.js`)).status, 404); // still alive
    } finally {
      await new Promise((r) => server.close(r));
      await rm(root, { recursive: true, force: true });
    }
  });
});
