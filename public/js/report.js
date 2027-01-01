// What the results panel says about an analysis, for reps and timed holds alike.
// Pure: results.js puts it on the page.

import { hasWork } from './coach-contract.js';
import { notJudgedText } from './exercises.js';
import { formatClock, formatDuration } from './units.js';

/** Scores from here up are shown as good, below as needing work. */
export const GOOD_SCORE = 80;
/** A change in form score smaller than this over a hold is just noise. */
const DRIFT_NOTICED = 5;
const NOT_SEEN = 'Couldn’t be seen clearly enough in this video to check. It doesn’t affect your score.';

const fmt = (v, unit, digits = 0) => (Number.isFinite(v) ? `${v.toFixed(digits)}${unit}` : '–');

/**
 * @typedef {object} Report
 * @property {boolean} hasWork whether there is anything to grade
 * @property {number|null} score
 * @property {[string, string][]} stats label and value
 * @property {string|null} statsHint how to get the stats that are missing
 * @property {{label: string, tally: string, pct: number|null, weak: boolean, note: string|null}[]} checks pct null = not measured
 * @property {string|null} trend how form changed over a hold
 * @property {string|null} notJudged what the camera can't tell about this exercise
 * @property {{name: string, detail: string, startT: number, score: number|null, tags: {text: string, kind: ''|'ok'|'na'}[]}[]} parts
 *   the reps, or the holds and the breaks between them, in order
 * @property {object} raw the numbers behind it all
 */

/**
 * @param {number|null} heightCm the height given, if any
 * @returns {Report}
 */
export function describeResults(analysis, exercise, heightCm) {
  const { summary, warnings, side, coverage } = analysis;
  const hold = summary.kind === 'hold';
  return {
    hasWork: hasWork(summary),
    score: summary.score,
    warnings,
    notJudged: exercise.notJudged && notJudgedText(exercise),
    ...(hold ? describeHold(analysis) : describeReps(analysis, exercise, heightCm)),
    raw: { summary, ...(hold ? { holds: analysis.holds } : { reps: analysis.reps }), side, coverage },
  };
}

// ---------- reps ----------
function describeReps({ summary, reps }, exercise, heightCm) {
  const [effort, back] = exercise.phases;
  const { avgTravelCm, avgPeakSpeedCmS } = summary; // null when they could not be measured
  return {
    stats: [
      ['Reps', String(summary.repCount)],
      [`${effort[0].toUpperCase()}${effort.slice(1)} / ${back}`, `${fmt(summary.avgConcentricSec, 's', 1)} / ${fmt(summary.avgEccentricSec, 's', 1)}`],
      ...(avgTravelCm === null ? [] : [['Travel per rep', fmt(avgTravelCm, ' cm')]]),
      ...(avgPeakSpeedCmS === null ? [] : [['Peak speed', fmt(avgPeakSpeedCmS / 100, ' m/s', 2)]]),
    ],
    statsHint: heightCm ? null : 'Add your height to see distance and speed.',
    checks: summary.checks.map(repCheck),
    trend: null,
    parts: reps.map((r) => ({
      name: `Rep ${r.index}`,
      detail: `${fmt(r.concentricSec, 's', 1)} ${effort} · ${fmt(r.eccentricSec, 's', 1)} ${back} · ${exercise.primaryLabel.toLowerCase()} ${fmt(r.minPrimary, '°')}–${fmt(r.maxPrimary, '°')}`,
      startT: r.startT,
      score: r.score,
      tags: repTags(r.checks),
    })),
  };
}

/** One check across the set. `total` counts only the reps where it could be measured. */
function repCheck({ label, cue, passed, total, unmeasured }) {
  if (!total) return unseenCheck(label);
  return {
    label,
    tally: `${passed}/${total} reps${unmeasured ? ` (${unmeasured} not measured)` : ''}`,
    pct: Math.round((passed / total) * 100),
    weak: passed / total < 0.8,
    note: passed < total ? cue : null,
  };
}

function repTags(checks) {
  const withStatus = (status) => checks.filter((c) => c.status === status);
  const failed = withStatus('fail').map((c) => ({ text: c.label, kind: '' }));
  return [
    ...(failed.length ? failed : [{ text: 'Clean rep', kind: 'ok' }]),
    ...withStatus('unmeasured').map((c) => ({ text: `${c.label}: not measured`, kind: 'na' })),
  ];
}

// ---------- holds ----------
function describeHold({ summary, holds }) {
  const span = ({ startT, endT, durationSec }) => `${formatClock(Math.round(startT))}–${formatClock(Math.round(endT))} · ${formatDuration(durationSec)}`;
  return {
    stats: [
      ['Held', formatDuration(summary.totalHoldSec)],
      ['Longest hold', formatDuration(summary.longestHoldSec)],
      ['Breaks', String(summary.breakCount)],
    ],
    statsHint: null,
    checks: summary.checks.map(holdCheck),
    trend: driftText(summary.drift),
    parts: [
      ...holds.map((h) => ({ name: `Hold ${h.index}`, detail: span(h), startT: h.startT, score: h.score, tags: [] })),
      ...summary.breaks.map((b) => ({ name: 'Break', detail: span(b), startT: b.startT, score: null, tags: [] })),
    ].sort((a, b) => a.startT - b.startT),
  };
}

function holdCheck({ label, cue, status, heldPct }) {
  if (status === 'unmeasured') return unseenCheck(label);
  const weak = status === 'fail';
  return { label, tally: `${heldPct}% of held time`, pct: heldPct, weak, note: weak ? cue : null };
}

/** How form changed from the first to the last third of the held time; null when it was too short to say. */
export function driftText(drift) {
  if (!drift) return null;
  const { firstThirdScore: first, lastThirdScore: last, change } = drift;
  if (Math.abs(change) < DRIFT_NOTICED) return 'Form held steady from start to finish.';
  return change < 0 ? `Form faded towards the end: ${first} → ${last}.` : `Form improved as you went: ${first} → ${last}.`;
}

const unseenCheck = (label) => ({ label, tally: 'Not measured', pct: null, weak: false, note: NOT_SEEN });
