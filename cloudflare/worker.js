// The Cloudflare Worker's fetch handler: POST /api/coach; every other request
// goes to the static assets in public/ (served with the headers in public/_headers).
// Configuration is in wrangler.jsonc. Set the ANTHROPIC_API_KEY secret in the
// Cloudflare dashboard or with `npx wrangler secret put ANTHROPIC_API_KEY`.

import { DEFAULT_EFFORT, DEFAULT_MODEL, createAnthropicClient, createCoachHandler } from '../server/coach-handler.js';
import { COACH_PATH, SECURITY_HEADERS, addressKey, createCoachRoute, parseOrigins } from '../server/http-shared.js';

/**
 * The coach limiter backed by the CoachRateLimiter Durable Object. One fixed name
 * means one object, and so one set of counts, for every Cloudflare location. Throws
 * if the binding is missing or the call fails; the route then refuses the request.
 */
function durableObjectLimiter(namespace) {
  const object = () => {
    if (!namespace) throw new Error('no COACH_RATE_LIMITER binding');
    return namespace.getByName('coach');
  };
  return {
    checkClient: (clientKey) => object().checkClient(clientKey),
    takeGlobal: () => object().takeGlobal(),
  };
}

/** The Anthropic client for this Worker's secret. A missing key fails on use, as on Node. */
const anthropicClient = (env) => createAnthropicClient({ apiKey: env.ANTHROPIC_API_KEY });

function coachRouteFor(env, { createClient, logger }) {
  return createCoachRoute({
    // Built per request, so the client only exists once the client's rate limit has passed.
    handleCoach: (body, admit) => createCoachHandler({
      client: createClient(env),
      model: env.COACH_MODEL || DEFAULT_MODEL,
      effort: env.COACH_EFFORT || DEFAULT_EFFORT,
      logger,
    })(body, admit),
    limiter: durableObjectLimiter(env.COACH_RATE_LIMITER),
    allowedOrigins: parseOrigins(env.ALLOWED_ORIGINS),
    logger,
  });
}

/** Copy of a response with extra headers (asset responses have immutable headers). */
function withHeaders(response, headers) {
  const copy = new Response(response.body, response);
  for (const [name, value] of Object.entries(headers)) copy.headers.set(name, value);
  return copy;
}

/** The Worker; `createClient` is injectable so tests need no key or network. */
export function createWorker({ createClient = anthropicClient, logger = console } = {}) {
  return {
    async fetch(request, env) {
      if (new URL(request.url).pathname !== COACH_PATH) {
        // Assets are normally served before the Worker runs; this is only reached
        // for paths with no asset (a 404), which still get the security headers.
        return withHeaders(await env.ASSETS.fetch(request), SECURITY_HEADERS);
      }
      const { status, headers, body } = await coachRouteFor(env, { createClient, logger })({
        method: request.method,
        origin: request.headers.get('Origin') ?? undefined,
        clientKey: addressKey(request.headers.get('CF-Connecting-IP') ?? ''),
        contentType: request.headers.get('Content-Type'),
        contentLength: request.headers.get('Content-Length'),
        chunks: request.body,
      });
      return new Response(body, { status, headers });
    },
  };
}

export default createWorker();
