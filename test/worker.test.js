// The Cloudflare Worker's fetch handler, driven with web Request objects and a
// fake env: no wrangler, network or API key needed.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import { analyzeSession } from '../public/js/analyze.js';
import { buildCoachPayload } from '../public/js/coach-contract.js';
import { DEFAULT_EFFORT, DEFAULT_MODEL } from '../server/coach-handler.js';
import { MAX_BODY_BYTES, SECURITY_HEADERS } from '../server/http-shared.js';
import { coachRateLimiterClass } from '../cloudflare/rate-limiter-object.js';
import { createWorker } from '../cloudflare/worker.js';
import { fakeStorage } from './helpers/storage.js';
import * as S from './helpers/synthetic.js';

const coaching = {
  headline: 'Solid tempo; finish each curl higher.',
  strengths: ['Controlled lowering'],
  fixes: [{ issue: 'Partial range', cue: 'Bring the pinky to your shoulder', drill: 'Spider curls, 2x10' }],
  nextSession: 'Same weight, full range.',
};
const payload = buildCoachPayload(
  analyzeSession({
    frames: S.curlFrames(S.repCurve({ top: 165, bottom: 80 })),
    width: S.SIZE, height: S.SIZE, exerciseId: 'curl', heightCm: 178,
  }),
  178,
);

const emptyHold = buildCoachPayload(analyzeSession({ frames: [], width: S.SIZE, height: S.SIZE, exerciseId: 'plank' }));

// The rate limiter object leaves a one-minute timer pending; never wait for a real one.
beforeEach(() => mock.timers.enable({ apis: ['Date', 'setTimeout'] }));
afterEach(() => mock.timers.reset());

const silent = { warn() {}, error() {} };

/** A fake Anthropic client; `respond(params)` returns the API response or throws. */
function fakeClient(respond = () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(coaching) }] })) {
  const calls = [];
  return { calls, beta: { messages: { create: async (params) => (calls.push(params), respond(params)) } } };
}

/**
 * A fake Durable Object namespace holding real CoachRateLimiter objects, one per
 * name, on a plain base class. `env` and `storage` are what the objects are constructed
 * with; `calls` lists every RPC made.
 */
function fakeLimiterNamespace(env = {}, storage = fakeStorage()) {
  const CoachRateLimiter = coachRateLimiterClass(class {});
  const objects = new Map();
  const calls = [];
  const rpc = (name, method) => async (...args) => (calls.push([method, ...args]), objects.get(name)[method](...args));
  return {
    objects,
    calls,
    getByName(name) {
      if (!objects.has(name)) objects.set(name, new CoachRateLimiter({ storage }, env));
      return { checkClient: rpc(name, 'checkClient'), takeGlobal: rpc(name, 'takeGlobal') };
    },
  };
}

function fakeEnv(overrides = {}) {
  const assetRequests = [];
  return {
    assetRequests,
    ASSETS: {
      fetch: async (request) => {
        assetRequests.push(new URL(request.url).pathname);
        return new Response('asset', { status: 200, headers: { 'Content-Type': 'text/plain' } });
      },
    },
    ANTHROPIC_API_KEY: 'test-key',
    COACH_RATE_LIMITER: fakeLimiterNamespace(),
    ...overrides,
  };
}

function setup({ client = fakeClient(), env: overrides } = {}) {
  const env = fakeEnv(overrides);
  const worker = createWorker({ createClient: () => client, logger: silent });
  return { client, env, call: (request) => worker.fetch(request, env) };
}

const URL_BASE = 'https://wong.example';
const post = (body = JSON.stringify(payload), { type = 'application/json', ip = '203.0.113.9', headers = {} } = {}) =>
  new Request(`${URL_BASE}/api/coach`, {
    method: 'POST',
    headers: { 'Content-Type': type, 'CF-Connecting-IP': ip, ...headers },
    body,
    duplex: 'half',
  });

function assertApiHeaders(res) {
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.match(res.headers.get('content-type'), /^application\/json/);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) assert.equal(res.headers.get(name), value, name);
}

describe('Cloudflare Worker: routing', () => {
  it('hands every non-API request to the static assets, with the security headers', async () => {
    const { env, call } = setup();
    for (const p of ['/', '/js/app.js', '/vendor/models/pose_landmarker_heavy.part1.task', '/api/other', '/api/coach/']) {
      const res = await call(new Request(`${URL_BASE}${p}`));
      assert.equal(await res.text(), 'asset', p);
      assert.equal(res.headers.get('content-security-policy'), SECURITY_HEADERS['Content-Security-Policy']);
    }
    assert.deepEqual(env.assetRequests, ['/', '/js/app.js', '/vendor/models/pose_landmarker_heavy.part1.task', '/api/other', '/api/coach/']);
  });

  it('answers /api/coach itself, without touching the assets', async () => {
    const { env, client, call } = setup();
    const res = await call(post());
    assert.equal(res.status, 200);
    assertApiHeaders(res);
    assert.deepEqual(await res.json(), { coaching });
    assert.deepEqual(env.assetRequests, []);
    assert.equal(client.calls.length, 1);
  });
});

describe('Cloudflare Worker: /api/coach', () => {
  it('uses the default model and effort, or COACH_MODEL / COACH_EFFORT from env', async () => {
    const a = setup();
    await a.call(post());
    assert.equal(a.client.calls[0].model, DEFAULT_MODEL);
    assert.equal(a.client.calls[0].output_config.effort, DEFAULT_EFFORT);

    const b = setup({ env: { COACH_MODEL: 'claude-sonnet-5-5', COACH_EFFORT: 'high' } });
    await b.call(post());
    assert.equal(b.client.calls[0].model, 'claude-sonnet-5-5');
    assert.equal(b.client.calls[0].output_config.effort, 'high');
  });

  it('405s other methods, with Allow: POST', async () => {
    const { call } = setup();
    for (const method of ['GET', 'PUT', 'DELETE', 'OPTIONS']) {
      const res = await call(new Request(`${URL_BASE}/api/coach`, { method }));
      assert.equal(res.status, 405, method);
      assert.equal(res.headers.get('allow'), 'POST');
      assertApiHeaders(res);
    }
  });

  it('415s a non-JSON content type', async () => {
    const res = await setup().call(post('{}', { type: 'text/plain' }));
    assert.equal(res.status, 415);
    assertApiHeaders(res);
  });

  it('400s bad JSON and an invalid payload, without calling Claude', async () => {
    const { client, call } = setup();
    assert.equal((await call(post('{not json'))).status, 400);
    const res = await call(post(JSON.stringify({ exercise: 'juggling' })));
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'Invalid analysis data.' });
    assert.equal(client.calls.length, 0);
  });

  it('413s an oversized body sent as a stream with no Content-Length, and stops reading it', async () => {
    let pulled = 0;
    const chunk = new TextEncoder().encode(`"${'a'.repeat(1022)}",`);
    const stream = new ReadableStream({
      pull(controller) {
        pulled += 1;
        controller.enqueue(chunk);
        if (pulled === 1000) controller.close(); // ~1 MB if read to the end
      },
    });
    const { client, call } = setup();
    const res = await call(post(stream));
    assert.equal(res.status, 413);
    assertApiHeaders(res);
    assert.ok(pulled < 100, `read ${pulled} chunks`);
    assert.ok(MAX_BODY_BYTES / chunk.length < 100);
    assert.equal(client.calls.length, 0);
  });

  it('413s an oversized plain body too', async () => {
    const res = await setup().call(post(JSON.stringify({ x: 'a'.repeat(MAX_BODY_BYTES) })));
    assert.equal(res.status, 413);
  });

  it('gives a generic error and never echoes an upstream error', async () => {
    const client = fakeClient(() => {
      throw new Anthropic.APIError(500, { secret: 'upstream-detail' }, 'upstream-detail', new Headers());
    });
    const res = await setup({ client }).call(post());
    assert.equal(res.status, 502);
    const text = await res.text();
    assert.doesNotMatch(text, /upstream-detail/);
    assert.deepEqual(JSON.parse(text), { error: 'The coach is unavailable right now. Please try again.' });
  });

  it('turns an invalid COACH_EFFORT into a generic 500, not a crash', async () => {
    const res = await setup({ env: { COACH_EFFORT: 'extreme' } }).call(post());
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: 'Something went wrong.' });
  });

  it('answers "not configured" when ANTHROPIC_API_KEY is missing, as the Node server does', async () => {
    const saved = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    try {
      // The real SDK client, built from env as the Worker does, but with no way onto the network.
      const worker = createWorker({
        createClient: (env) => new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, fetch: () => assert.fail('no network') }),
        logger: silent,
      });
      const env = fakeEnv({ ANTHROPIC_API_KEY: undefined });
      const res = await worker.fetch(post(), env);
      assert.equal(res.status, 500);
      assertApiHeaders(res);
      assert.deepEqual(await res.json(), { error: 'The coach is not configured on this server.' });
      // The Worker keeps serving.
      assert.equal((await worker.fetch(new Request(`${URL_BASE}/`), env)).status, 200);
    } finally {
      if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved;
    }
  });
});

describe('Cloudflare Worker: rate limits', () => {
  const statuses = async (call, ips) => {
    const seen = [];
    for (const ip of ips) seen.push((await call(post(undefined, { ip }))).status);
    return seen;
  };
  const times = (n, value) => Array(n).fill(value);

  it('refuses the 11th request from one client in a minute, but not another client', async () => {
    const { client, call } = setup();
    assert.deepEqual(await statuses(call, times(10, '203.0.113.9')), times(10, 200));
    const res = await call(post());
    assert.equal(res.status, 429);
    assert.equal(res.headers.get('retry-after'), '60');
    assert.deepEqual(await res.json(), { error: 'Too many requests. Please wait a minute.' });
    assertApiHeaders(res);
    assert.equal(client.calls.length, 10);
    assert.equal((await call(post(undefined, { ip: '198.51.100.1' }))).status, 200);
  });

  it('caps all clients together, in one object', async () => {
    const limiter = fakeLimiterNamespace({ COACH_GLOBAL_LIMIT_PER_MIN: '2' });
    const { client, call } = setup({ env: { COACH_RATE_LIMITER: limiter } });
    assert.deepEqual(await statuses(call, ['198.51.100.1', '198.51.100.2', '198.51.100.3']), [200, 200, 429]);
    const res = await call(post(undefined, { ip: '192.0.2.7' }));
    assert.equal(res.headers.get('retry-after'), '60');
    assert.deepEqual(await res.json(), { error: 'The coach is busy right now. Please try again in a minute.' });
    assert.equal(client.calls.length, 2);
    assert.equal(limiter.objects.size, 1);
  });

  it('does not spend the global limit on requests a client limit refuses', async () => {
    const limiter = fakeLimiterNamespace({ COACH_RATE_LIMIT_PER_MIN: '1', COACH_GLOBAL_LIMIT_PER_MIN: '2' });
    const { call } = setup({ env: { COACH_RATE_LIMITER: limiter } });
    assert.deepEqual(
      await statuses(call, [...times(4, '198.51.100.1'), '198.51.100.2', '198.51.100.3']),
      [200, 429, 429, 429, 200, 429],
    );
  });

  it('allows a client again after its window, and keeps the object in memory until then', async (t) => {
    const clear = t.mock.method(globalThis, 'clearTimeout');
    const start = t.mock.method(globalThis, 'setTimeout');
    const { call } = setup({ env: { COACH_RATE_LIMITER: fakeLimiterNamespace({ COACH_RATE_LIMIT_PER_MIN: '1' }) } });
    assert.deepEqual(await statuses(call, times(2, '203.0.113.9')), [200, 429]);
    // Each check replaces the pending timer that stops the idle object being hibernated.
    assert.deepEqual(start.mock.calls.map((c) => c.arguments[1]), [60_000, 60_000, 60_000]); // two for the first request
    assert.equal(clear.mock.calls.at(-1).arguments[0], start.mock.calls.at(-2).result);
    mock.timers.tick(59_999);
    assert.deepEqual(await statuses(call, ['203.0.113.9']), [429]);
    mock.timers.tick(1);
    assert.deepEqual(await statuses(call, ['203.0.113.9']), [200]);
  });

  it('keys clients by CF-Connecting-IP, with IPv6 by /64', async () => {
    const limiter = fakeLimiterNamespace();
    const { call } = setup({ env: { COACH_RATE_LIMITER: limiter } });
    await call(post(undefined, { ip: '2001:db8:1:2::1' }));
    await call(post(undefined, { ip: '2001:DB8:1:2:ffff::9' }));
    await call(post(undefined, { ip: '203.0.113.5', headers: { 'X-Forwarded-For': '1.1.1.1' } }));
    const keys = limiter.calls.filter(([method]) => method === 'checkClient').map(([, key]) => key);
    assert.deepEqual(keys, ['2001:db8:1:2::/64', '2001:db8:1:2::/64', '203.0.113.5']);
  });

  it('calls only the client-level method for an invalid body', async () => {
    const limiter = fakeLimiterNamespace();
    const { call } = setup({ env: { COACH_RATE_LIMITER: limiter } });
    for (const body of ['{}', '{not json', JSON.stringify({ ...payload, repCount: 0, reps: [], checks: [] }), JSON.stringify(emptyHold), JSON.stringify({ ...emptyHold, repCount: 5 })]) {
      assert.equal((await call(post(body))).status, 400);
    }
    assert.deepEqual(limiter.calls, times(5, ['checkClient', '203.0.113.9']));
    assert.equal((await call(post())).status, 200);
    assert.deepEqual(limiter.calls.slice(5), [['checkClient', '203.0.113.9'], ['takeGlobal']]);
  });

  it('refuses a wrong content type or an oversized Content-Length without calling the limiter', async () => {
    const limiter = fakeLimiterNamespace();
    const { call } = setup({ env: { COACH_RATE_LIMITER: limiter } });
    assert.equal((await call(post('{}', { type: 'text/plain' }))).status, 415);
    assert.equal((await call(post('{}', { headers: { 'Content-Length': String(MAX_BODY_BYTES + 1) } }))).status, 413);
    assert.deepEqual(limiter.calls, []);
  });

  it('stops at the daily budget until UTC midnight, even if the object is rebuilt', async () => {
    mock.timers.setTime(Date.UTC(2026, 11, 24, 23, 0, 0));
    const storage = fakeStorage();
    const env = { COACH_DAILY_LIMIT: '2' };
    const rebuilt = () => setup({ env: { COACH_RATE_LIMITER: fakeLimiterNamespace(env, storage) } });
    assert.deepEqual(await statuses(rebuilt().call, ['198.51.100.1']), [200]);
    assert.deepEqual(await statuses(rebuilt().call, ['198.51.100.2']), [200]);
    const { client, call } = rebuilt();
    const res = await call(post());
    assert.equal(res.status, 429);
    assert.equal(res.headers.get('retry-after'), '3600');
    assert.deepEqual(await res.json(), { error: "The coach has reached today's limit. Please try again tomorrow." });
    assert.equal(client.calls.length, 0);
    assert.equal(storage.puts.length, 2); // one small write per Claude call, none for a refusal
    mock.timers.tick(3_600_000);
    assert.deepEqual(await statuses(call, ['203.0.113.9']), [200]);
  });

  const failing = (methods) => ({ getByName: () => methods });
  const down = async () => { throw new Error('object down'); };
  for (const [name, limiter, detail] of [
    ['the binding is missing', undefined, /COACH_RATE_LIMITER/],
    ['the call to the object fails', failing({ checkClient: down }), /object down/],
    ['taking a global slot fails', failing({ checkClient: async () => ({ allowed: true }), takeGlobal: down }), /object down/],
  ]) {
    it(`fails closed with a 503 when ${name}, without calling Claude`, async () => {
      const warnings = [];
      const client = fakeClient();
      const worker = createWorker({
        createClient: () => client,
        logger: { ...silent, warn: (m) => warnings.push(m) },
      });
      const res = await worker.fetch(post(), fakeEnv({ COACH_RATE_LIMITER: limiter }));
      assert.equal(res.status, 503);
      assertApiHeaders(res);
      assert.deepEqual(await res.json(), { error: 'The coach is unavailable right now. Please try again later.' });
      assert.equal(client.calls.length, 0);
      assert.equal(warnings.length, 1);
      assert.match(warnings[0], detail);
    });
  }
});

describe('Cloudflare Worker: CORS', () => {
  const env = { ALLOWED_ORIGINS: 'capacitor://localhost, https://localhost' };
  const preflight = (origin) => new Request(`${URL_BASE}/api/coach`, { method: 'OPTIONS', headers: { Origin: origin } });

  it('answers a preflight from an allowed origin', async () => {
    const res = await setup({ env }).call(preflight('capacitor://localhost'));
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), 'capacitor://localhost');
    assert.equal(res.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  });

  it('refuses a preflight from another origin, and any when no allowlist is set', async () => {
    for (const [overrides, origin] of [[env, 'https://evil.example'], [{}, 'capacitor://localhost']]) {
      const res = await setup({ env: overrides }).call(preflight(origin));
      assert.equal(res.status, 405);
      assert.equal(res.headers.get('access-control-allow-origin'), null);
    }
  });

  it('adds CORS headers to allowed POSTs only', async () => {
    const { call } = setup({ env });
    const ok = await call(post(undefined, { headers: { Origin: 'https://localhost' } }));
    assert.equal(ok.headers.get('access-control-allow-origin'), 'https://localhost');
    assert.equal(ok.headers.get('vary'), 'Origin');
    const other = await call(post(undefined, { headers: { Origin: 'https://evil.example' } }));
    assert.equal(other.headers.get('access-control-allow-origin'), null);
  });
});
