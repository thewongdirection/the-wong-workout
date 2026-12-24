// Turns per-frame metrics of a timed hold into held stretches, breaks, form
// quality and fatigue drift. Pure, like analyze.js, which calls it.

import { mean, round } from './geometry.js';

/** In position for at least this long before it counts as holding. */
const SETTLE_SEC = 1;
/** Out of position (or out of sight) for less than this doesn't break a hold. */
const GRACE_SEC = 0.5;
/** A check seen in less than this share of the held frames counts as not measured. */
const MIN_MEASURED_SHARE = 0.2;
/** A check passes overall when it was in tolerance for this share of the hold. */
const PASS_SHARE = 0.8;
/** Fatigue drift compares the first and last third; shorter holds say nothing about fatigue. */
const MIN_DRIFT_SEC = 6;

/** true/false = in/out of position (within the band, widened by the slack while holding), null = can't tell. */
function inPosition(position, metrics, i, holding) {
  const values = position.map(({ metric }) => metrics[metric][i]);
  if (!values.every(Number.isFinite)) return null;
  return position.every(({ min, max, slack }, k) => {
    const extra = holding ? slack : 0;
    return values[k] >= min - extra && values[k] <= max + extra;
  });
}

/**
 * Find held stretches as inclusive frame ranges {start, end}. A hold starts at the
 * first in-position frame, once position has been kept for SETTLE_SEC, and ends at
 * the last in-position frame before GRACE_SEC or more out of position or unseen.
 */
export function findHolds(position, metrics, times) {
  const holds = [];
  let current = null;
  const close = () => {
    if (current && times[current.end] - times[current.start] >= SETTLE_SEC) holds.push(current);
    current = null;
  };
  times.forEach((t, i) => {
    if (current && t - times[current.end] >= GRACE_SEC) close();
    if (inPosition(position, metrics, i, current !== null)) {
      if (current) current.end = i;
      else current = { start: i, end: i };
    }
  });
  close();
  return holds;
}

/** Share of the given frames in which the check's metric is within tolerance; null if it was hardly ever visible. */
function heldShare(check, metrics, frames) {
  const values = frames.map((i) => metrics[check.metric][i]).filter(Number.isFinite);
  if (!values.length || values.length < frames.length * MIN_MEASURED_SHARE) return null;
  return values.filter((v) => v >= check.min && v <= check.max).length / values.length;
}

/** Points out of 100: each check costs its weight times the share of time out of tolerance; unmeasured checks cost nothing. */
const formScore = (checks, metrics, frames) =>
  100 - checks.reduce((lost, c) => lost + c.weight * (1 - (heldShare(c, metrics, frames) ?? 1)), 0);

const percent = (share) => (share === null ? null : Math.round(share * 100));

function gradeCheck(check, metrics, frames) {
  const share = heldShare(check, metrics, frames);
  const { id, label, cue, weight, metric, unit } = check;
  const value = mean(frames.map((i) => metrics[metric][i]));
  return {
    id, label, cue, weight, unit,
    status: share === null ? 'unmeasured' : share >= PASS_SHARE ? 'pass' : 'fail',
    heldPct: percent(share),
    average: share === null ? null : round(value, unit ? 0 : 2),
  };
}

function fatigueDrift(checks, metrics, frames, heldSec) {
  if (heldSec < MIN_DRIFT_SEC) return null;
  const third = Math.floor(frames.length / 3);
  const [first, last] = [frames.slice(0, third), frames.slice(-third)];
  const scores = [first, last].map((f) => Math.round(formScore(checks, metrics, f)));
  return {
    firstThirdScore: scores[0],
    lastThirdScore: scores[1],
    change: scores[1] - scores[0],
    checks: checks.map((c) => ({
      id: c.id,
      firstThirdPct: percent(heldShare(c, metrics, first)),
      lastThirdPct: percent(heldShare(c, metrics, last)),
    })),
  };
}

/**
 * Grade a timed hold.
 * @param {object} exercise a hold exercise (mode 'hold')
 * @param {Record<string, number[]>} metrics smoothed series, one value per frame
 * @param {number[]} times frame times in seconds
 * @returns {{holds: object[], summary: object, heldSecAt: (t: number) => number}}
 */
export function analyzeHold(exercise, metrics, times) {
  const { checks } = exercise;
  const framesOf = ({ start, end }) => Array.from({ length: end - start + 1 }, (_, k) => start + k);
  const ranges = findHolds(exercise.position, metrics, times);
  const holds = ranges.map((range, k) => ({
    index: k + 1,
    startT: times[range.start],
    endT: times[range.end],
    durationSec: times[range.end] - times[range.start],
    score: Math.round(formScore(checks, metrics, framesOf(range))),
  }));
  const breaks = holds.slice(1).map((h, k) => ({ startT: holds[k].endT, endT: h.startT, durationSec: h.startT - holds[k].endT }));
  const frames = ranges.flatMap(framesOf);
  const totalHoldSec = holds.reduce((s, h) => s + h.durationSec, 0);
  const graded = checks.map((c) => gradeCheck(c, metrics, frames));
  const cost = (c) => c.weight * (100 - c.heldPct);
  return {
    holds,
    summary: {
      kind: 'hold',
      score: holds.length ? Math.round(formScore(checks, metrics, frames)) : null,
      holdCount: holds.length,
      totalHoldSec: round(totalHoldSec, 1),
      longestHoldSec: round(Math.max(0, ...holds.map((h) => h.durationSec)), 1),
      breakCount: breaks.length,
      breaks,
      checks: graded,
      drift: fatigueDrift(checks, metrics, frames, totalHoldSec),
      topFix: graded.filter((c) => c.status === 'fail').sort((a, b) => cost(b) - cost(a))[0] ?? null,
    },
    heldSecAt: (t) => holds.reduce((s, h) => s + Math.max(0, Math.min(t, h.endT) - h.startT), 0),
  };
}
