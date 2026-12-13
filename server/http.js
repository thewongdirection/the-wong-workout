// Small HTTP helpers shared by the local server and the Vercel function.

import { isIP } from 'node:net';
import { createCoachHandler } from './coach-handler.js';
import { createRateLimiter } from './rate-limit.js';

export const MAX_BODY_BYTES = 16 * 1024;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self' blob:",
    "style-src 'self'",
    "font-src 'self'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
});

export async function readJsonBody(req, limit = MAX_BODY_BYTES) {
  const type = String(req.headers['content-type'] || '');
  if (!type.toLowerCase().startsWith('application/json')) throw new HttpError(415, 'Expected application/json');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'Request too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

export function sendJson(res, status, body, extraHeaders = {}) {
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(body));
}

/**
 * Rate-limit key for the client. Only trust X-Forwarded-For behind a known proxy,
 * and then only its last entry: that is the address the proxy itself appended,
 * while everything before it was sent by the client and can be forged.
 */
export function clientKey(req, trustProxy) {
  const forwarded = trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim() : '';
  return addressKey(forwarded || req.socket?.remoteAddress || 'unknown');
}

/**
 * IPv4 addresses are keyed as-is. One IPv6 subscriber usually holds a whole /64,
 * so IPv6 addresses are keyed by their /64 prefix (and IPv4-mapped ones unwrapped).
 */
export function addressKey(address) {
  const ip = address.replace(/%.*$/, ''); // drop an IPv6 zone id
  if (isIP(ip) !== 6) return address;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1];
  return `${expandIPv6(ip).slice(0, 4).join(':')}::/64`;
}

/** The eight hextets of a valid IPv6 address, without leading zeros. */
function expandIPv6(ip) {
  const [head, tail = ''] = ip.toLowerCase().split('::');
  const part = (s) => (s ? s.split(':') : []);
  const right = part(tail);
  if (right.at(-1)?.includes('.')) {
    // Embedded IPv4 tail, e.g. 64:ff9b::192.0.2.1: only the low 64 bits, so not in the key.
    right.splice(-1, 1, '0', '0');
  }
  const left = part(head);
  const missing = ip.includes('::') ? 8 - left.length - right.length : 0;
  return [...left, ...Array(missing).fill('0'), ...right].map((h) => (parseInt(h, 16) || 0).toString(16));
}

/** Positive integer from an environment variable, or the fallback. */
function envInt(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/** Parse a comma-separated origin allowlist, e.g. "capacitor://localhost,https://localhost". */
export function parseOrigins(value = '') {
  return new Set(value.split(',').map((o) => o.trim()).filter(Boolean));
}

/**
 * CORS headers for an allowed cross-origin caller (e.g. a future iOS/Android
 * app wrapping this web app). Same-origin web use needs none, so the default is off.
 */
export function corsHeaders(origin, allowedOrigins) {
  if (!origin || !allowedOrigins.has(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

/**
 * Node-style (req, res) handler for POST /api/coach with method, size and rate checks.
 * Two limiters: `allow` per client, and `allowGlobal` across all clients, which
 * bounds how many Claude calls (and so how much spend) one instance can make per minute.
 * Used by both server/server.js and api/coach.js.
 */
export function createCoachEndpoint({
  handleCoach = createCoachHandler(),
  allow = createRateLimiter({ max: envInt('COACH_RATE_LIMIT_PER_MIN', 10) }),
  allowGlobal = createRateLimiter({ max: envInt('COACH_GLOBAL_LIMIT_PER_MIN', 60), maxKeys: 1 }),
  trustProxy = process.env.TRUST_PROXY === '1',
  allowedOrigins = parseOrigins(process.env.ALLOWED_ORIGINS),
  logger = console,
} = {}) {
  return async function coachEndpoint(req, res) {
    const cors = corsHeaders(req.headers.origin, allowedOrigins);
    const send = (status, body, extra = {}) => sendJson(res, status, body, { ...cors, ...extra });

    if (req.method === 'OPTIONS' && cors['Access-Control-Allow-Origin']) {
      res.writeHead(204, { ...SECURITY_HEADERS, ...cors });
      return res.end();
    }
    if (req.method !== 'POST') return send(405, { error: 'Method not allowed' }, { Allow: 'POST' });
    if (!allow(clientKey(req, trustProxy))) {
      return send(429, { error: 'Too many requests. Please wait a minute.' }, { 'Retry-After': '60' });
    }
    if (!allowGlobal('all')) {
      return send(429, { error: 'The coach is busy right now. Please try again in a minute.' }, { 'Retry-After': '60' });
    }
    try {
      const { status, body } = await handleCoach(await readJsonBody(req));
      return send(status, body);
    } catch (err) {
      if (err instanceof HttpError) return send(err.status, { error: err.message });
      logger.error?.(`coach endpoint: ${err?.message}`);
      return send(500, { error: 'Something went wrong.' });
    }
  };
}
