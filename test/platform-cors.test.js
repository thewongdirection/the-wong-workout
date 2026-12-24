import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { coachErrorText, coachUrl, defaultQuality, keepScreenOn, requestCoaching, saveFile, savesData } from '../public/js/platform.js';
import { recordAnnotatedVideo } from '../public/js/recorder.js';
import { createCoachEndpoint } from '../server/http.js';
import { corsHeaders, parseOrigins } from '../server/http-shared.js';
import { createCoachLimiter } from '../server/rate-limit.js';
import { createServer } from '../server/server.js';

const coaching = { headline: 'Nice set', strengths: [], fixes: [{ issue: 'a', cue: 'b', drill: 'c' }], nextSession: 'x' };
const jsonResponse = (status, body) => ({ ok: status < 400, status, json: async () => body });

describe('coach client', () => {
  it('defaults to the same-origin endpoint', () => assert.equal(coachUrl(undefined), 'api/coach'));

  it('uses a configured endpoint for packaged apps', () => {
    const doc = { querySelector: () => ({ content: ' https://example.test/api/coach ' }) };
    assert.equal(coachUrl(doc), 'https://example.test/api/coach');
  });

  it('posts JSON and validates the reply', async () => {
    let call;
    const fetchImpl = async (url, init) => ((call = { url, init }), jsonResponse(200, { coaching }));
    const result = await requestCoaching({ exercise: 'curl' }, { fetchImpl });
    assert.equal(call.url, 'api/coach');
    assert.equal(call.init.headers['Content-Type'], 'application/json');
    assert.deepEqual(JSON.parse(call.init.body), { exercise: 'curl' });
    assert.equal(result.headline, 'Nice set');
  });

  it('surfaces the server error message', async () => {
    const fetchImpl = async () => jsonResponse(429, { error: 'The coach is busy.' });
    await assert.rejects(requestCoaching({}, { fetchImpl }), /The coach is busy/);
  });

  it('copes with a non-JSON error body', async () => {
    const fetchImpl = async () => ({ ok: false, status: 502, json: async () => { throw new Error('html'); } });
    await assert.rejects(requestCoaching({}, { fetchImpl }), /Coaching failed \(502\)/);
  });

  it('passes on when to try again, and otherwise says only that coaching is unavailable', async () => {
    const shown = async (fetchImpl) => coachErrorText(await requestCoaching({}, { fetchImpl }).then(assert.fail, (err) => err));
    assert.equal(await shown(async () => jsonResponse(429, { error: 'Try again in a minute.' })), 'Try again in a minute.');
    const unavailable = /^Coaching isn’t available right now\./;
    assert.match(await shown(async () => jsonResponse(500, { error: 'The coach is not configured on this server.' })), unavailable);
    assert.match(await shown(async () => jsonResponse(429, {})), unavailable);
    assert.match(await shown(async () => { throw new TypeError('Failed to fetch'); }), unavailable);
    assert.match(await shown(async () => jsonResponse(200, { coaching: null })), unavailable);
  });

  it('rejects a malformed success reply', async () => {
    const fetchImpl = async () => jsonResponse(200, { coaching: { headline: '' } });
    await assert.rejects(requestCoaching({}, { fetchImpl }));
  });
});

describe('saveFile', () => {
  const fakeDoc = (supportsDownload) => {
    const clicks = [];
    const doc = {
      clicks,
      body: { append() {} },
      createElement: () => {
        const a = { click: () => clicks.push(a.download), remove() {} };
        if (supportsDownload) a.download = '';
        return a;
      },
    };
    return doc;
  };

  it('reports a started download', () => {
    const doc = fakeDoc(true);
    assert.equal(saveFile(new Blob(['x']), 'wong-workout-curl.mp4', { doc, revokeAfterMs: 0 }), true);
    assert.deepEqual(doc.clicks, ['wong-workout-curl.mp4']);
  });

  it('reports failure where the browser cannot download files, without pretending', () => {
    const doc = fakeDoc(false);
    assert.equal(saveFile(new Blob(['x']), 'a.mp4', { doc }), false);
    assert.deepEqual(doc.clicks, []);
  });
});

describe('recordAnnotatedVideo', () => {
  it('honours a signal that was aborted before it started', async () => {
    const video = { pause: () => assert.fail('must not touch the video') };
    await assert.rejects(recordAnnotatedVideo(video, () => {}, { signal: AbortSignal.abort() }), { name: 'AbortError' });
  });
});

describe('CORS', () => {
  const allowed = parseOrigins(' capacitor://localhost, https://localhost ,');

  it('parses the allowlist', () => assert.deepEqual([...allowed], ['capacitor://localhost', 'https://localhost']));
  it('is off by default', () => assert.equal(parseOrigins(undefined).size, 0));
  it('allows only listed origins', () => {
    assert.equal(corsHeaders('capacitor://localhost', allowed)['Access-Control-Allow-Origin'], 'capacitor://localhost');
    assert.deepEqual(corsHeaders('https://evil.example', allowed), {});
    assert.deepEqual(corsHeaders(undefined, allowed), {});
  });

  describe('endpoint', () => {
    let server;
    let base;
    before(async () => {
      const coachEndpoint = createCoachEndpoint({
        handleCoach: async () => ({ status: 200, body: { coaching } }),
        limiter: createCoachLimiter({ clientMax: 100 }),
        allowedOrigins: allowed,
        logger: { error() {} },
      });
      server = createServer({ coachEndpoint });
      await new Promise((r) => server.listen(0, '127.0.0.1', r));
      base = `http://127.0.0.1:${server.address().port}/api/coach`;
    });
    after(() => new Promise((r) => server.close(r)));

    it('answers a preflight from an allowed origin', async () => {
      const res = await fetch(base, { method: 'OPTIONS', headers: { Origin: 'capacitor://localhost' } });
      assert.equal(res.status, 204);
      assert.equal(res.headers.get('access-control-allow-origin'), 'capacitor://localhost');
    });

    it('refuses a preflight from another origin', async () => {
      const res = await fetch(base, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
      assert.equal(res.status, 405);
      assert.equal(res.headers.get('access-control-allow-origin'), null);
    });

    it('adds CORS headers to allowed POSTs only', async () => {
      const post = (origin) => fetch(base, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{}' });
      assert.equal((await post('https://localhost')).headers.get('access-control-allow-origin'), 'https://localhost');
      assert.equal((await post('https://evil.example')).headers.get('access-control-allow-origin'), null);
    });
  });
});

describe('phones', () => {
  it('start on the faster tracking; computers on the more accurate one', () => {
    const matches = (coarse) => () => coarse;
    assert.equal(defaultQuality({ userAgentData: { mobile: true }, matches: matches(false) }), 'fast');
    assert.equal(defaultQuality({ matches: matches(true) }), 'fast'); // iPhones report no userAgentData
    assert.equal(defaultQuality({ userAgentData: { mobile: false }, matches: matches(false) }), 'best');
  });

  it('do not fetch the model early when saving data', () => {
    assert.equal(savesData({ saveData: true }), true);
    assert.equal(savesData({ saveData: false }), false);
    assert.equal(savesData(undefined), false); // most browsers don't say
  });

  it('keep the screen on until told otherwise, and cope without support', async () => {
    let released = 0;
    keepScreenOn({ request: async () => ({ release: () => released++ }) })();
    await new Promise(setImmediate);
    assert.equal(released, 1);
    keepScreenOn({ request: async () => { throw new Error('low battery'); } })();
    keepScreenOn(undefined)();
    await new Promise(setImmediate);
  });
});
