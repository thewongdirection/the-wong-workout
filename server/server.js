// Local / self-hosted server: serves public/ and POST /api/coach.
// Usage: ANTHROPIC_API_KEY=... npm start   (PORT defaults to 3000)

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createCoachEndpoint, sendJson } from './http.js';
import { COACH_PATH, SECURITY_HEADERS, VENDOR_CACHE_CONTROL } from './http-shared.js';

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.task': 'application/octet-stream',
};

/** Map a URL path to a file inside root, or null if it would escape it or isn't allowed. */
export function resolveStaticPath(root, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0]);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const relative = decoded.endsWith('/') ? `${decoded}index.html` : decoded;
  const full = path.resolve(root, `.${path.posix.normalize(relative)}`);
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  if (path.basename(full).startsWith('.')) return null; // no dotfiles
  if (!Object.hasOwn(CONTENT_TYPES, path.extname(full).toLowerCase())) return null;
  return full;
}

/**
 * The path of an origin-form request-target ("/path?query"), or null for anything
 * else: "*", absolute URLs, and "//…", which URL parsers would read as a host.
 */
export function requestPath(target) {
  if (typeof target !== 'string' || !target.startsWith('/') || target.startsWith('//')) return null;
  return target.split(/[?#]/, 1)[0];
}

async function serveStatic(req, res, root, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJson(res, 405, { error: 'Method not allowed' }, { Allow: 'GET, HEAD' });
  }
  const file = resolveStaticPath(root, pathname);
  const info = file && (await stat(file).catch(() => null));
  if (!info?.isFile()) return sendJson(res, 404, { error: 'Not found' });

  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': CONTENT_TYPES[ext],
    'Content-Length': info.size,
    'Cache-Control': file.includes(`${path.sep}vendor${path.sep}`) ? VENDOR_CACHE_CONTROL : 'no-cache',
  });
  if (req.method === 'HEAD') return res.end();
  // The headers are already sent, so a read error can only cut the response short.
  pipeline(createReadStream(file), res, (err) => {
    if (err && err.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error(`static: ${err.message}`);
  });
}

export function createServer({ root = PUBLIC_DIR, coachEndpoint = createCoachEndpoint() } = {}) {
  // async, so anything a handler throws (even synchronously) becomes a rejection caught below.
  async function route(req, res) {
    const pathname = requestPath(req.url);
    if (pathname === null) return sendJson(res, 400, { error: 'Bad request' });
    if (pathname === COACH_PATH) return coachEndpoint(req, res);
    return serveStatic(req, res, root, pathname);
  }

  return http.createServer((req, res) => {
    route(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { error: 'Something went wrong.' });
      else res.destroy();
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '127.0.0.1';
  if (!process.env.ANTHROPIC_API_KEY) {
    console.warn('ANTHROPIC_API_KEY is not set: grading works, but Claude coaching will fail.');
  }
  createServer().listen(port, host, () => console.log(`The Wong Workout running at http://${host}:${port}`));
}
