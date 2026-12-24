// The Durable Object that counts coach requests. worker.js always addresses the
// same single instance, which handles every check in turn, so the limits are exact
// across Cloudflare's locations.
//
// The per-minute counts live in memory only. A deploy, or Cloudflare restarting the
// object, starts them again from zero; that is rare and costs at most one extra window
// of requests. The day's count of Claude calls is in the object's storage, so it survives.

import { RATE_WINDOW_MS, coachLimitsFromEnv, createCoachLimiter } from '../server/rate-limit.js';

/** The CoachRateLimiter class; `Base` is DurableObject from `cloudflare:workers`. */
export function coachRateLimiterClass(Base) {
  return class CoachRateLimiter extends Base {
    #limiter;
    #awake;

    constructor(ctx, env) {
      super(ctx, env);
      this.#limiter = createCoachLimiter({ ...coachLimitsFromEnv(env), dailyStore: ctx.storage.kv });
    }

    /** RPC: count one request from `clientKey` (see createCoachLimiter for the result). */
    checkClient(clientKey) {
      this.#stayAwake();
      return this.#limiter.checkClient(clientKey);
    }

    /** RPC: take one Claude call from the limits all clients share. */
    takeGlobal() {
      this.#stayAwake();
      return this.#limiter.takeGlobal();
    }

    /**
     * An idle object is dropped from memory after about 10 seconds, which would let
     * a client reset its count by pausing. A pending timer prevents that until every
     * window open now has expired.
     */
    #stayAwake() {
      clearTimeout(this.#awake);
      this.#awake = setTimeout(() => {}, RATE_WINDOW_MS);
    }
  };
}
