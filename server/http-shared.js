// Platform-neutral pieces of the /api/coach endpoint, shared by the Node server
// (server/http.js, also used by the Vercel function) and the Cloudflare Worker
// (cloudflare/worker.js). No Node-only APIs here: only web-standard globals.

export const COACH_PATH = '/api/coach';
export const MAX_BODY_BYTES = 16 * 1024;

/** What a refused client is told, by the reason the limiter gives. */
const LIMIT_MESSAGES = {
  client: 'Too many requests. Please wait a minute.',
  global: 'The coach is busy right now. Please try again in a minute.',
  daily: "The coach has reached today's limit. Please try again tomorrow.",
};

export class HttpError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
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

/** Cache rule for public/vendor/: pinned, versioned files that never change in place. */
export const VENDOR_CACHE_CONTROL = 'public, max-age=31536000, immutable';

/** Four decimal octets with no leading zeros, so each address has one spelling. */
function isIPv4(ip) {
  const octets = ip.split('.');
  return octets.length === 4 && octets.every((o) => /^\d{1,3}$/.test(o) && Number(o) <= 255 && String(Number(o)) === o);
}

/**
 * Rate-limit key for a client address, which may carry a port ("1.2.3.4:555",
 * "[2001:db8::1]:443"). IPv4 addresses are keyed as-is. One IPv6 subscriber usually
 * holds a whole /64, so IPv6 addresses are keyed by their /64 prefix (and IPv4-mapped
 * ones unwrapped). Everything else shares one key, so garbage can't mint new clients.
 */
export function addressKey(address) {
  const ipv4 = address.replace(/:\d+$/, '');
  if (isIPv4(ipv4)) return ipv4;
  const ipv6 = address.replace(/^\[(.*)\](:\d+)?$/, '$1');
  const hextets = parseIPv6(ipv6.replace(/%.*$/, '')); // drop an IPv6 zone id
  if (!hextets) return 'invalid';
  if (hextets.slice(0, 5).every((h) => h === 0) && hextets[5] === 0xffff) {
    return [hextets[6] >> 8, hextets[6] & 255, hextets[7] >> 8, hextets[7] & 255].join('.');
  }
  return `${hextets.slice(0, 4).map((h) => h.toString(16)).join(':')}::/64`;
}

/**
 * The eight hextets of a valid IPv6 address, or null. The WHATWG URL parser
 * validates and normalises it (lowercase, no leading zeros, an embedded IPv4
 * tail converted to hex), so only the "::" gap is left to expand.
 */
function parseIPv6(ip) {
  if (!/^[0-9a-f:.]+$/i.test(ip)) return null; // keep the URL parser to the host part
  let host;
  try {
    host = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
  const [head, tail] = host.split('::');
  const part = (s) => (s ? s.split(':') : []);
  const left = part(head);
  const right = part(tail);
  const gap = tail === undefined ? 0 : 8 - left.length - right.length;
  return [...left, ...Array(gap).fill('0'), ...right].map((h) => parseInt(h, 16));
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
 * Read a request body from an async iterable of byte chunks (a Node request or a
 * web ReadableStream), enforcing the size limit while reading: Content-Length is
 * not trusted. Leaving the loop early cancels the rest of the stream.
 */
export async function readBodyText(chunks, limit = MAX_BODY_BYTES) {
  const parts = [];
  let size = 0;
  for await (const chunk of chunks ?? []) {
    size += chunk.byteLength;
    if (size > limit) throw new HttpError(413, 'Request too large');
    parts.push(chunk);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const p of parts) {
    bytes.set(p, offset);
    offset += p.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** Refuse a request whose headers alone show it is not JSON or is too large. */
function checkBodyHeaders({ contentType, contentLength }) {
  if (!String(contentType ?? '').toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'Expected application/json');
  }
  if (Number(contentLength) > MAX_BODY_BYTES) throw new HttpError(413, 'Request too large');
}

/** Read and parse a JSON request body. */
async function readJsonBody(chunks) {
  const text = await readBodyText(chunks);
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

/** Headers and serialised body for a JSON API response. */
export function jsonResponse(status, body, extraHeaders = {}) {
  return {
    status,
    headers: {
      ...SECURITY_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  };
}

/**
 * Run one limiter check, throwing the response for a refused request. If the check
 * itself fails the request is refused too: nothing else would bound Claude spend.
 */
async function enforceLimit(check, logger) {
  let limit;
  try {
    limit = await check();
  } catch (err) {
    logger.warn?.(`coach: rate limiter unavailable, request refused: ${err?.message}`);
    throw new HttpError(503, 'The coach is unavailable right now. Please try again later.');
  }
  if (!limit.allowed) throw new HttpError(429, LIMIT_MESSAGES[limit.reason], { 'Retry-After': String(limit.retryAfterSec) });
}

/**
 * The /api/coach logic, independent of the platform: method, CORS, rate-limit,
 * body and error handling around `handleCoach(body, admit) -> {status, body}`, which
 * must await `admit()` once the body is valid, just before calling Claude, and let
 * what it throws through (see createCoachHandler).
 *
 * `limiter` is {checkClient(clientKey), takeGlobal()} as createCoachLimiter in
 * rate-limit.js returns; either may return a promise. Requests refused by their
 * headers never reach it, and invalid ones only count against their own client.
 *
 * Returns `coachRoute(request) -> {status, headers, body}` where request is
 * {method, origin, clientKey, contentType, contentLength, chunks}; body is a string, or null.
 */
export function createCoachRoute({ handleCoach, limiter, allowedOrigins = new Set(), logger = console }) {
  return async function coachRoute({ method, origin, clientKey, contentType, contentLength, chunks }) {
    const cors = corsHeaders(origin, allowedOrigins);
    const send = (status, body, extra = {}) => jsonResponse(status, body, { ...cors, ...extra });

    try {
      if (method === 'OPTIONS' && cors['Access-Control-Allow-Origin']) {
        return { status: 204, headers: { ...SECURITY_HEADERS, ...cors }, body: null };
      }
      if (method !== 'POST') return send(405, { error: 'Method not allowed' }, { Allow: 'POST' });
      checkBodyHeaders({ contentType, contentLength });
      await enforceLimit(() => limiter.checkClient(clientKey), logger);
      const admit = () => enforceLimit(() => limiter.takeGlobal(), logger);
      const { status, body } = await handleCoach(await readJsonBody(chunks), admit);
      return send(status, body);
    } catch (err) {
      if (err instanceof HttpError) return send(err.status, { error: err.message }, err.headers);
      logger.error?.(`coach endpoint: ${err?.message}`);
      return send(500, { error: 'Something went wrong.' });
    }
  };
}
