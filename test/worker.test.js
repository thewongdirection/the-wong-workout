// The Cloudflare Worker's fetch handler, driven with web Request objects and a
// fake env: no wrangler, network or API key needed.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import { analyzeSession } from '../public/js/analyze.js';
import { buildCoachPayload } from '../public/js/coach-contract.js';
import { DEFAULT_EFFORT, DEFAULT_MODEL } from '../server/coach-handler.js';
import { MAX_BODY_BYTES, SECURITY_HEADERS } from '../server/http-shared.js';
import { bindingLimiter, createWorker } from '../cloudflare/worker.js';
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

const silent = { warn() {}, error() {} };

/** A fake Anthropic client; `respond(params)` returns the API response or throws. */
function fakeClient(respond = () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(coaching) }] })) {
  const calls = [];
  return { calls, beta: { messages: { create: async (params) => (calls.push(params), respond(params)) } } };
}

/** A fake Workers rate-limiting binding: allows `limit` calls per key. */
function fakeLimiter(limit = Infinity) {
  const counts = new Map();
  const keys = [];
  return {
    keys,
    async limit({ key }) {
      keys.push(key);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return { success: counts.get(key) <= limit };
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
    COACH_CLIENT_LIMITER: fakeLimiter(),
    COACH_GLOBAL_LIMITER: fakeLimiter(),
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
    const res = await call(post(JSON.stringify({ exercise: 'deadlift' })));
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
  it('limits each client (429 with Retry-After) before the global limit is counted', async () => {
    const client = fakeLimiter(2);
    const global = fakeLimiter();
    const { call } = setup({ env: { COACH_CLIENT_LIMITER: client, COACH_GLOBAL_LIMITER: global } });
    const statuses = [];
    for (let i = 0; i < 3; i++) statuses.push((await call(post())).status);
    assert.deepEqual(statuses, [200, 200, 429]);
    const res = await call(post());
    assert.equal(res.headers.get('retry-after'), '60');
    assert.deepEqual(await res.json(), { error: 'Too many requests. Please wait a minute.' });
    assertApiHeaders(res);
    assert.equal(global.keys.length, 2);
    assert.equal((await call(post(undefined, { ip: '198.51.100.1' }))).status, 200); // another client
  });

  it('caps all clients together under one constant key', async () => {
    const global = fakeLimiter(2);
    const { call } = setup({ env: { COACH_GLOBAL_LIMITER: global } });
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await call(post(undefined, { ip: `198.51.100.${i}` }))).status);
    assert.deepEqual(statuses, [200, 200, 429, 429]);
    const res = await call(post(undefined, { ip: '192.0.2.7' }));
    assert.equal(res.headers.get('retry-after'), '60');
    assert.deepEqual(await res.json(), { error: 'The coach is busy right now. Please try again in a minute.' });
    assert.equal(new Set(global.keys).size, 1);
  });

  it('keys clients by CF-Connecting-IP, with IPv6 by /64', async () => {
    const client = fakeLimiter();
    const { call } = setup({ env: { COACH_CLIENT_LIMITER: client } });
    await call(post(undefined, { ip: '2001:db8:1:2::1' }));
    await call(post(undefined, { ip: '2001:DB8:1:2:ffff::9' }));
    await call(post(undefined, { ip: '203.0.113.5', headers: { 'X-Forwarded-For': '1.1.1.1' } }));
    assert.deepEqual(client.keys, ['2001:db8:1:2::/64', '2001:db8:1:2::/64', '203.0.113.5']);
  });

  it('without a binding, allows the request and logs a warning (explicit fail-open)', async () => {
    const warnings = [];
    const allow = bindingLimiter(undefined, 'COACH_CLIENT_LIMITER', { warn: (m) => warnings.push(m) });
    assert.equal(await allow('x'), true);
    assert.match(warnings[0], /COACH_CLIENT_LIMITER/);

    const { call } = setup({ env: { COACH_CLIENT_LIMITER: undefined, COACH_GLOBAL_LIMITER: undefined } });
    assert.equal((await call(post())).status, 200);
  });

  it('fails closed with a generic 500 if the binding itself errors', async () => {
    const broken = { limit: async () => { throw new Error('binding down'); } };
    const res = await setup({ env: { COACH_GLOBAL_LIMITER: broken } }).call(post());
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: 'Something went wrong.' });
  });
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
