// Fixed-window, in-memory rate limiter. Good enough for one process; for
// multi-instance hosting put a shared limiter (or your platform's) in front.

export function createRateLimiter({ windowMs = 60_000, max = 10, maxKeys = 10_000 } = {}) {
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
