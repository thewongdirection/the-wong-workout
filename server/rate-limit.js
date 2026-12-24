// Fixed-window, in-memory rate limiting. Platform-neutral: the Node server and
// the Vercel function use it per process, and on Cloudflare a single Durable
// Object (cloudflare/rate-limiter-object.js) runs it for the whole Worker.

export const RATE_WINDOW_MS = 60_000;
const DAY_MS = 24 * 60 * 60_000;
/** Default limits: requests per minute per client, and Claude calls per minute and per UTC day overall. */
export const DEFAULT_CLIENT_LIMIT_PER_MIN = 10;
export const DEFAULT_GLOBAL_LIMIT_PER_MIN = 20;
export const DEFAULT_DAILY_LIMIT = 1000;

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
    dailyMax: positiveInt(env.COACH_DAILY_LIMIT, DEFAULT_DAILY_LIMIT),
  };
}

/** A {get, put} store that lasts as long as the process. */
function memoryStore() {
  const values = new Map();
  return { get: (key) => values.get(key), put: (key, value) => void values.set(key, value) };
}

/**
 * At most `max` calls per UTC day. The day's count lives in `store` (synchronous
 * get/put, like a Durable Object's `ctx.storage.kv`), so it lasts as long as that
 * does. Costs one read per call, and one write per call allowed.
 */
function createDailyBudget({ max, store }) {
  const KEY = 'daily';

  return function take(now) {
    const day = Math.floor(now / DAY_MS);
    const saved = store.get(KEY);
    const count = saved?.day === day ? saved.count : 0;
    if (count >= max) return false;
    store.put(KEY, { day, count: count + 1 });
    return true;
  };
}

const ALLOWED = Object.freeze({ allowed: true });
const refused = (reason, retryAfterMs = RATE_WINDOW_MS) => ({
  allowed: false,
  reason,
  retryAfterSec: Math.ceil(retryAfterMs / 1000),
});

/**
 * The coach endpoint's limits, checked in two steps so that only requests that
 * will really call Claude use up what all clients share:
 *
 * - `checkClient(clientKey)`: counts one request from a client. For every request.
 * - `takeGlobal()`: takes one Claude call from the per-minute and daily limits
 *   across all clients, which bound spend. Only for a valid request, just before the call.
 *
 * Both return {allowed: true} or {allowed: false, reason: 'client' | 'global' | 'daily', retryAfterSec}.
 * `dailyStore` holds the day's count (see createDailyBudget); by default it is in memory.
 */
export function createCoachLimiter({
  clientMax = DEFAULT_CLIENT_LIMIT_PER_MIN,
  globalMax = DEFAULT_GLOBAL_LIMIT_PER_MIN,
  dailyMax = DEFAULT_DAILY_LIMIT,
  maxClients,
  dailyStore = memoryStore(),
} = {}) {
  const allowClient = createRateLimiter({ max: clientMax, maxKeys: maxClients });
  // A separate table, so evicting clients can never reset the global count.
  const allowGlobal = createRateLimiter({ max: globalMax, maxKeys: 1 });
  const takeDaily = createDailyBudget({ max: dailyMax, store: dailyStore });

  return {
    checkClient: (clientKey, now = Date.now()) => (allowClient(clientKey, now) ? ALLOWED : refused('client')),
    takeGlobal(now = Date.now()) {
      if (!allowGlobal('all', now)) return refused('global');
      if (!takeDaily(now)) return refused('daily', DAY_MS - (now % DAY_MS));
      return ALLOWED;
    },
  };
}
