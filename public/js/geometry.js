// Pure 2-D geometry helpers. Points are {x, y} in pixels (y grows downward).

const RAD_TO_DEG = 180 / Math.PI;

/** Interior angle ABC in degrees (0–180). Returns NaN if a segment has zero length. */
export function jointAngle(a, b, c) {
  const abx = a.x - b.x;
  const aby = a.y - b.y;
  const cbx = c.x - b.x;
  const cby = c.y - b.y;
  const lenProduct = Math.hypot(abx, aby) * Math.hypot(cbx, cby);
  if (lenProduct === 0) return NaN;
  const cos = (abx * cbx + aby * cby) / lenProduct;
  return Math.acos(Math.min(1, Math.max(-1, cos))) * RAD_TO_DEG;
}

/**
 * Signed angle in degrees between segment from→to and straight up: 0 = vertical,
 * positive when `to` is to the right of `from` on screen (+x), negative to the left.
 * Being signed, a swing from −8° to +8° has a range of 16°. Multiply by the
 * lifter's facing (±1) to get "forward" as positive.
 */
export function angleFromVertical(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return NaN;
  return Math.atan2(dx, -dy) * RAD_TO_DEG;
}

export function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function midpoint(a, b) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * Centered moving average that skips NaN values. Gaps stay NaN only when the
 * whole window is NaN, so short tracking dropouts are bridged.
 */
export function smooth(values, radius = 2) {
  return values.map((_, i) => {
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - radius); j <= Math.min(values.length - 1, i + radius); j++) {
      if (Number.isFinite(values[j])) {
        sum += values[j];
        count++;
      }
    }
    return count ? sum / count : NaN;
  });
}

export function finiteValues(values) {
  return values.filter(Number.isFinite);
}

export function minOf(values) {
  const v = finiteValues(values);
  return v.length ? Math.min(...v) : NaN;
}

export function maxOf(values) {
  const v = finiteValues(values);
  return v.length ? Math.max(...v) : NaN;
}

/** p-th percentile (0–1) of the finite values, interpolating between neighbours; NaN if none. */
export function percentile(values, p) {
  const v = finiteValues(values).sort((a, b) => a - b);
  if (!v.length) return NaN;
  const pos = (v.length - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(pos);
  return v[lo] + (v[Math.min(lo + 1, v.length - 1)] - v[lo]) * (pos - lo);
}

export function mean(values) {
  const v = finiteValues(values);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : NaN;
}

export function round(value, digits = 0) {
  if (!Number.isFinite(value)) return null;
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}
