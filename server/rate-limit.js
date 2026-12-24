// Fixed-window, in-memory rate limiting. Platform-neutral: the Node server and
// the Vercel function use it per process, and on Cloudflare a single Durable
// Object (cloudflare/rate-limiter-object.js) runs it for the whole Worker.

export const RATE_WINDOW_MS = 60_000;
/** Default coach request limits per minute: per client, and across all clients. */
export const DEFAULT_CLIENT_LIMIT_PER_MIN = 10;
export const DEFAULT_GLOBAL_LIMIT_PER_MIN = 60;

export function createRateLimiter({ windowMs = RATE_WINDOW_MS, max = 10, maxKeys = 10_000 } = {}) {
  // key → { count, resetAt }. Every (re)started window is re-inserted, so Map
  // iteration order is window start order: the first entries are the oldest,
  // and any expired ones come before every live one.
  const hits = new Map();

  // When the table is full, drop the oldest windows (expired ones first) rather
  // than refusing every new client; the global cap still bounds total spend.
  function makeRoom() {
    for (const key of hits.keys()) {
      if (hits.size < maxKeys) return;
      hits.delete(key);
    }
  }

  return function allow(key, now = Date.now()) {
    const entry = hits.get(key);
    if (entry && now < entry.resetAt) {
      entry.count += 1;
      return entry.count <= max;
    }
    hits.delete(key);
    makeRoom();
    hits.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  };
}

/** Positive integer from an environment variable's value, or the fallback. */
function positiveInt(value, fallback) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/** The coach limits set in `env` (process.env, or a Worker's env), or the defaults. */
export function coachLimitsFromEnv(env) {
  return {
    clientMax: positiveInt(env.COACH_RATE_LIMIT_PER_MIN, DEFAULT_CLIENT_LIMIT_PER_MIN),
    globalMax: positiveInt(env.COACH_GLOBAL_LIMIT_PER_MIN, DEFAULT_GLOBAL_LIMIT_PER_MIN),
  };
}

/**
 * The coach endpoint's limits as one check: per client first, then across all
 * clients, which bounds how many Claude calls (and so how much spend) can be made
 * per minute. A request its client limit refuses does not count towards the global one.
 *
 * Returns `checkLimit(clientKey) -> {allowed, reason?}`, reason 'client' or 'global'.
 */
export function createCoachLimiter({
  clientMax = DEFAULT_CLIENT_LIMIT_PER_MIN,
  globalMax = DEFAULT_GLOBAL_LIMIT_PER_MIN,
  maxClients,
} = {}) {
  const allowClient = createRateLimiter({ max: clientMax, maxKeys: maxClients });
  // A separate table, so evicting clients can never reset the global count.
  const allowGlobal = createRateLimiter({ max: globalMax, maxKeys: 1 });

  return function checkLimit(clientKey, now = Date.now()) {
    if (!allowClient(clientKey, now)) return { allowed: false, reason: 'client' };
    if (!allowGlobal('all', now)) return { allowed: false, reason: 'global' };
    return { allowed: true };
  };
}
