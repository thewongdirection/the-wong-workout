// The contract between the app and Claude, shared by the browser and the server:
// what we send (numbers only, never video), the prompt, and what we accept back.

import { EXERCISES, getExercise } from './exercises.js';
import { round } from './geometry.js';

export const MAX_REPS_SENT = 30;
const MAX_TEXT = 400;
const MAX_FIXES = 3;
const MAX_STRENGTHS = 3;

export class CoachInputError extends Error {}

/**
 * Compact, numbers-only summary of an analysis: everything Claude sees.
 * Check totals count only reps where the check could be measured (total 0 = never measured),
 * and a rep's `failed` list never includes unmeasured checks.
 */
export function buildCoachPayload(analysis, heightCm) {
  const { summary, reps } = analysis;
  return {
    exercise: analysis.exerciseId,
    heightCm: Number.isFinite(heightCm) ? Math.round(heightCm) : null,
    repCount: summary.repCount,
    score: summary.score,
    avgConcentricSec: summary.avgConcentricSec,
    avgEccentricSec: summary.avgEccentricSec,
    avgTravelCm: summary.avgTravelCm,
    avgPeakSpeedCmS: summary.avgPeakSpeedCmS,
    checks: summary.checks.map(({ id, passed, total }) => ({ id, passed, total })),
    reps: reps.slice(0, MAX_REPS_SENT).map((r) => ({
      index: r.index,
      score: r.score,
      failed: r.checks.filter((c) => c.status === 'fail').map((c) => c.id),
      concentricSec: round(r.concentricSec, 1),
      eccentricSec: round(r.eccentricSec, 1),
      minAngle: round(r.minPrimary),
      maxAngle: round(r.maxPrimary),
    })),
  };
}

function num(value, min, max, { nullable = true, integer = false } = {}) {
  if (value === null || value === undefined) {
    if (nullable) return null;
    throw new CoachInputError('Missing number');
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new CoachInputError('Number out of range');
  }
  if (integer && !Number.isInteger(value)) throw new CoachInputError('Expected an integer');
  return value;
}

/**
 * Rebuild the payload field by field from untrusted input. Unknown fields are
 * dropped, every value is range-checked and the counts must agree with each
 * other, so nothing free-form or self-contradictory reaches the prompt.
 */
export function validateCoachPayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new CoachInputError('Expected an object');
  if (typeof raw.exercise !== 'string' || !Object.hasOwn(EXERCISES, raw.exercise)) {
    throw new CoachInputError('Unknown exercise');
  }
  const exercise = getExercise(raw.exercise);
  const checkIds = new Set(exercise.checks.map((c) => c.id));
  if (!Array.isArray(raw.checks) || !Array.isArray(raw.reps) || raw.reps.length > MAX_REPS_SENT) {
    throw new CoachInputError('Bad checks or reps');
  }
  const checkId = (id) => {
    if (typeof id !== 'string' || !checkIds.has(id)) throw new CoachInputError('Unknown check');
    return id;
  };
  const distinct = (ids) => {
    if (new Set(ids).size !== ids.length) throw new CoachInputError('Duplicate check');
    return ids;
  };
  const repCount = num(raw.repCount, 0, 500, { nullable: false, integer: true });
  if (raw.reps.length !== Math.min(repCount, MAX_REPS_SENT)) throw new CoachInputError('Rep count does not match the reps');
  const checks = raw.checks.map((c) => {
    const total = num(c?.total, 0, repCount, { nullable: false, integer: true });
    return { id: checkId(c?.id), passed: num(c?.passed, 0, total, { nullable: false, integer: true }), total };
  });
  distinct(checks.map((c) => c.id));
  return {
    exercise: exercise.id,
    heightCm: num(raw.heightCm, 100, 250),
    repCount,
    score: num(raw.score, 0, 100),
    avgConcentricSec: num(raw.avgConcentricSec, 0, 60),
    avgEccentricSec: num(raw.avgEccentricSec, 0, 60),
    avgTravelCm: num(raw.avgTravelCm, 0, 500),
    avgPeakSpeedCmS: num(raw.avgPeakSpeedCmS, 0, 5000),
    checks,
    reps: raw.reps.map((r) => {
      if (!r || typeof r !== 'object' || !Array.isArray(r.failed)) throw new CoachInputError('Bad rep');
      const minAngle = num(r.minAngle, 0, 180);
      const maxAngle = num(r.maxAngle, minAngle ?? 0, 180);
      return {
        index: num(r.index, 1, 500, { nullable: false, integer: true }),
        score: num(r.score, 0, 100, { nullable: false }),
        failed: distinct(r.failed.map(checkId)),
        concentricSec: num(r.concentricSec, 0, 60),
        eccentricSec: num(r.eccentricSec, 0, 60),
        minAngle,
        maxAngle,
      };
    }),
  };
}

export const COACH_SYSTEM_PROMPT = `You are an experienced, encouraging strength coach reviewing one set of an exercise.
A computer-vision tool has already analysed the lifter's video: it tracked their joints, counted reps and ran fixed form checks on every rep. You receive only those numbers, not the video.

Write short, specific coaching in the second person:
- Base every statement on the data given. Do not invent measurements, and do not mention a number that isn't in the data.
- Lead with what matters most for this set; prioritise the checks failed most often.
- Each fix gets one physical cue the lifter can think about mid-rep, and one simple drill or regression.
- Angles are measured in the camera plane, so treat small differences as approximate.
- Do not diagnose injuries or give medical advice. If form issues could stress a joint, say to lower the load, and to stop if anything hurts.
- Keep each string under 200 characters. Plain text only, no markdown.`;

/** Turn a validated payload into the user message. Labels come from our own definitions, not the client. */
export function buildCoachPrompt(payload) {
  const exercise = getExercise(payload.exercise);
  const label = (id) => exercise.checks.find((c) => c.id === id)?.label ?? id;
  const fmt = (v, unit) => (v === null ? 'not measured' : `${v}${unit}`);
  const lines = [
    `Exercise: ${exercise.name}`,
    `Lifter height: ${fmt(payload.heightCm, ' cm')}`,
    `Reps counted: ${payload.repCount}`,
    `Set form score: ${fmt(payload.score, '/100')}`,
    `Average lifting phase: ${fmt(payload.avgConcentricSec, ' s')}; average lowering phase: ${fmt(payload.avgEccentricSec, ' s')}`,
    `Average range of travel: ${fmt(payload.avgTravelCm, ' cm')}; average peak speed: ${fmt(payload.avgPeakSpeedCmS, ' cm/s')} (estimated, ±10%)`,
    '',
    'Form checks (reps passed / reps where it could be measured, and what each check looks for):',
    ...payload.checks.map((c) => {
      const def = exercise.checks.find((d) => d.id === c.id);
      const result = c.total ? `${c.passed}/${c.total}` : 'not measured (not visible in the video; say nothing about it)';
      return `- ${label(c.id)}: ${result}. Standard: ${def.cue}`;
    }),
    '',
    `Per rep (score, failed checks, lift/lower seconds, ${exercise.primaryLabel.toLowerCase()} angle range):`,
    ...payload.reps.map(
      (r) =>
        `- Rep ${r.index}: ${r.score}/100; failed: ${r.failed.length ? r.failed.map(label).join(', ') : 'none'}; ` +
        `${fmt(r.concentricSec, 's')} up / ${fmt(r.eccentricSec, 's')} down; ${fmt(r.minAngle, '°')}–${fmt(r.maxAngle, '°')}`,
    ),
    '',
    'Reply with JSON only, matching this shape:',
    '{"headline": string, "strengths": string[] (0-3 items), "fixes": [{"issue": string, "cue": string, "drill": string}] (1-3 items, most important first), "nextSession": string}',
  ];
  return lines.join('\n');
}

/** JSON schema for structured output on the Claude API. */
export const COACHING_SCHEMA = {
  type: 'object',
  properties: {
    headline: { type: 'string' },
    strengths: { type: 'array', items: { type: 'string' } },
    fixes: {
      type: 'array',
      items: {
        type: 'object',
        properties: { issue: { type: 'string' }, cue: { type: 'string' }, drill: { type: 'string' } },
        required: ['issue', 'cue', 'drill'],
        additionalProperties: false,
      },
    },
    nextSession: { type: 'string' },
  },
  required: ['headline', 'strengths', 'fixes', 'nextSession'],
  additionalProperties: false,
};

const text = (v) => (typeof v === 'string' ? v.trim().slice(0, MAX_TEXT) : '');

/** Check Claude's reply and trim it to the shape the UI renders. Throws if unusable. */
export function validateCoaching(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Coaching reply was not an object');
  const coaching = {
    headline: text(raw.headline),
    strengths: (Array.isArray(raw.strengths) ? raw.strengths : []).map(text).filter(Boolean).slice(0, MAX_STRENGTHS),
    fixes: (Array.isArray(raw.fixes) ? raw.fixes : [])
      .map((f) => ({ issue: text(f?.issue), cue: text(f?.cue), drill: text(f?.drill) }))
      .filter((f) => f.issue && f.cue)
      .slice(0, MAX_FIXES),
    nextSession: text(raw.nextSession),
  };
  if (!coaching.headline) throw new Error('Coaching reply had no headline');
  return coaching;
}

/** Parse a JSON object out of model text, tolerating a ```json fence. */
export function parseJsonReply(textReply) {
  const trimmed = String(textReply).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('No JSON object in reply');
  return JSON.parse(trimmed.slice(start, end + 1));
}
