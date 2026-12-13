// Cloudflare Worker: POST /api/coach; every other request goes to the static
// assets in public/ (served with the headers in public/_headers).
// Configuration is in wrangler.jsonc. Set the ANTHROPIC_API_KEY secret in the
// Cloudflare dashboard or with `npx wrangler secret put ANTHROPIC_API_KEY`.

import Anthropic from '@anthropic-ai/sdk';
import { DEFAULT_EFFORT, DEFAULT_MODEL, createCoachHandler } from '../server/coach-handler.js';
import {
  COACH_PATH,
  SECURITY_HEADERS,
  addressKey,
  createCoachRoute,
  jsonResponse,
  parseOrigins,
} from '../server/http-shared.js';

/**
 * Adapt a Workers rate-limiting binding (see "ratelimits" in wrangler.jsonc) to
 * the endpoint's `allow(key) -> boolean` interface. Cloudflare counts per
 * location and approximately, which is enough to bound abuse and spend.
 *
 * Without a binding (only when the Worker runs outside wrangler.jsonc, e.g. in
 * unit tests that pass none) this deliberately allows every request and logs a
 * warning, so a missing limiter is visible rather than silently blocking coaching.
 */
export function bindingLimiter(binding, name, logger = console) {
  if (binding) return async (key) => (await binding.limit({ key })).success;
  return () => {
    logger.warn?.(`coach: no ${name} rate-limit binding; requests are not rate limited`);
    return true;
  };
}

/** The Anthropic client for this Worker's secret. A missing key fails on use, as on Node. */
const anthropicClient = (env) => new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });

function coachRouteFor(env, { createClient, logger }) {
  return createCoachRoute({
    handleCoach: createCoachHandler({
      client: createClient(env),
      model: env.COACH_MODEL || DEFAULT_MODEL,
      effort: env.COACH_EFFORT || DEFAULT_EFFORT,
      logger,
    }),
    allow: bindingLimiter(env.COACH_CLIENT_LIMITER, 'COACH_CLIENT_LIMITER', logger),
    allowGlobal: bindingLimiter(env.COACH_GLOBAL_LIMITER, 'COACH_GLOBAL_LIMITER', logger),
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
      let result;
      try {
        result = await coachRouteFor(env, { createClient, logger })({
          method: request.method,
          origin: request.headers.get('Origin') ?? undefined,
          clientKey: addressKey(request.headers.get('CF-Connecting-IP') ?? 'unknown'),
          contentType: request.headers.get('Content-Type'),
          chunks: request.body,
        });
      } catch (err) {
        // Only configuration errors get here (e.g. an invalid COACH_EFFORT).
        logger.error?.(`coach: ${err?.message}`);
        result = jsonResponse(500, { error: 'Something went wrong.' });
      }
      return new Response(result.body, { status: result.status, headers: result.headers });
    },
  };
}

export default createWorker();
