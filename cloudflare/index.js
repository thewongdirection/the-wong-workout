// The Worker's entry point ("main" in wrangler.jsonc). The only file that imports
// `cloudflare:workers`, which exists only in the Workers runtime, so everything
// else can be tested in Node.

import { DurableObject } from 'cloudflare:workers';
import { coachRateLimiterClass } from './rate-limiter-object.js';

export { default } from './worker.js';
export const CoachRateLimiter = coachRateLimiterClass(DurableObject);
