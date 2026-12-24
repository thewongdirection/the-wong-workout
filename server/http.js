// Node (req, res) side of the coach endpoint, used by the local server and the
// Vercel function. The platform-neutral logic lives in http-shared.js.

import { createCoachHandler } from './coach-handler.js';
import { addressKey, createCoachRoute, jsonResponse, parseOrigins } from './http-shared.js';
import { coachLimitsFromEnv, createCoachLimiter } from './rate-limit.js';

export function sendJson(res, status, body, extraHeaders = {}) {
  const response = jsonResponse(status, body, extraHeaders);
  res.writeHead(response.status, response.headers);
  res.end(response.body);
}

/**
 * Rate-limit key for the client. Only trust X-Forwarded-For behind a known proxy,
 * and then only its last entry: that is the address the proxy itself appended,
 * while everything before it was sent by the client and can be forged.
 */
export function clientKey(req, trustProxy) {
  const forwarded = trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim() : '';
  return addressKey(forwarded || req.socket?.remoteAddress || '');
}

/**
 * Node-style (req, res) handler for POST /api/coach with method, size and rate checks.
 * The limits, daily budget included, are counted in this process's memory: they apply
 * per server instance and start again from zero when it restarts.
 * Used by both server/server.js and api/coach.js.
 */
export function createCoachEndpoint({
  handleCoach = createCoachHandler(),
  limiter = createCoachLimiter(coachLimitsFromEnv(process.env)),
  trustProxy = process.env.TRUST_PROXY === '1',
  allowedOrigins = parseOrigins(process.env.ALLOWED_ORIGINS),
  logger = console,
} = {}) {
  const coachRoute = createCoachRoute({ handleCoach, limiter, allowedOrigins, logger });

  return async function coachEndpoint(req, res) {
    const { status, headers, body } = await coachRoute({
      method: req.method,
      origin: req.headers.origin,
      clientKey: clientKey(req, trustProxy),
      contentType: req.headers['content-type'],
      contentLength: req.headers['content-length'],
      chunks: req,
    });
    res.writeHead(status, headers);
    res.end(body ?? undefined);
  };
}
