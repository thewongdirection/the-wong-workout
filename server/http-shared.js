// Platform-neutral pieces of the /api/coach endpoint, shared by the Node server
// (server/http.js, also used by the Vercel function) and the Cloudflare Worker
// (cloudflare/worker.js). No Node-only APIs here: only web-standard globals.

export const COACH_PATH = '/api/coach';
export const MAX_BODY_BYTES = 16 * 1024;

/** What a refused client is told, by the reason `checkLimit` gives. */
const LIMIT_MESSAGES = {
  client: 'Too many requests. Please wait a minute.',
  global: 'The coach is busy right now. Please try again in a minute.',
};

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

/** Cache rule for public/vendor/: pinned, versioned files that never change in place. */
export const VENDOR_CACHE_CONTROL = 'public, max-age=604800, immutable';

/**
 * Rate-limit key for a client address. IPv4 addresses are keyed as-is. One IPv6
 * subscriber usually holds a whole /64, so IPv6 addresses are keyed by their /64
 * prefix (and IPv4-mapped ones unwrapped). Anything else is returned unchanged.
 */
export function addressKey(address) {
  const hextets = parseIPv6(address.replace(/%.*$/, '')); // drop an IPv6 zone id
  if (!hextets) return address;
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

/** Parse a JSON request body after checking its content type. */
export async function readJsonBody({ contentType, chunks }, limit = MAX_BODY_BYTES) {
  if (!String(contentType ?? '').toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'Expected application/json');
  }
  const text = await readBodyText(chunks, limit);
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
 * The /api/coach logic, independent of the platform: method, CORS, rate-limit,
 * body and error handling around `handleCoach(body) -> {status, body}`.
 * `checkLimit(clientKey)` returns {allowed, reason?} or a promise of it (see
 * createCoachLimiter in rate-limit.js). If it fails, the request is refused:
 * without a working limiter nothing would bound Claude spend.
 *
 * Returns `coachRoute(request) -> {status, headers, body}` where request is
 * {method, origin, clientKey, contentType, chunks}; body is a string, or null.
 */
export function createCoachRoute({ handleCoach, checkLimit, allowedOrigins = new Set(), logger = console }) {
  return async function coachRoute({ method, origin, clientKey, contentType, chunks }) {
    const cors = corsHeaders(origin, allowedOrigins);
    const send = (status, body, extra = {}) => jsonResponse(status, body, { ...cors, ...extra });

    try {
      if (method === 'OPTIONS' && cors['Access-Control-Allow-Origin']) {
        return { status: 204, headers: { ...SECURITY_HEADERS, ...cors }, body: null };
      }
      if (method !== 'POST') return send(405, { error: 'Method not allowed' }, { Allow: 'POST' });
      let limit;
      try {
        limit = await checkLimit(clientKey);
      } catch (err) {
        logger.warn?.(`coach: rate limiter unavailable, request refused: ${err?.message}`);
        return send(503, { error: 'The coach is unavailable right now. Please try again later.' });
      }
      if (!limit.allowed) return send(429, { error: LIMIT_MESSAGES[limit.reason] }, { 'Retry-After': '60' });
      const { status, body } = await handleCoach(await readJsonBody({ contentType, chunks }));
      return send(status, body);
    } catch (err) {
      if (err instanceof HttpError) return send(err.status, { error: err.message });
      logger.error?.(`coach endpoint: ${err?.message}`);
      return send(500, { error: 'Something went wrong.' });
    }
  };
}
