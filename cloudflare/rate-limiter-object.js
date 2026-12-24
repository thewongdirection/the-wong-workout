// The Durable Object that counts coach requests. worker.js always addresses the
// same single instance, which handles every check in turn, so the limits are exact
// across Cloudflare's locations.
//
// Counts live in memory only. A deploy, or Cloudflare restarting the object, starts
// them again from zero; that is rare and costs at most one extra window of requests.

import { RATE_WINDOW_MS, coachLimitsFromEnv, createCoachLimiter } from '../server/rate-limit.js';

/** The CoachRateLimiter class; `Base` is DurableObject from `cloudflare:workers`. */
export function coachRateLimiterClass(Base) {
  return class CoachRateLimiter extends Base {
    #checkLimit;
    #awake;

    constructor(ctx, env) {
      super(ctx, env);
      this.#checkLimit = createCoachLimiter(coachLimitsFromEnv(env));
    }

    /** RPC: count one request from `clientKey`. Returns {allowed, reason?}. */
    check(clientKey) {
      this.#stayAwake();
      return this.#checkLimit(clientKey);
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
