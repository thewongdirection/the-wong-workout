// The contract between the app and Claude, shared by the browser and the server:
// what we send (numbers only, never video), the prompt, and what we accept back.

import { EXERCISES, getExercise } from './exercises.js';
import { round } from './geometry.js';

export const MAX_REPS_SENT = 30;
export const MAX_HOLDS_SENT = 20;
/** Longest time a hold may report; well above the app's video length limit. */
const MAX_HOLD_SEC = 3600;
/** Hold times are sent rounded to 0.1 s, so each can be off by half of that. */
const HOLD_ROUNDING_SEC = 0.05;
/** Averages above these are tracking glitches: sent as "not measured", and refused by the server. */
const MAX_AVG_TRAVEL_CM = 500;
const MAX_AVG_SPEED_CM_S = 5000;
const MAX_TEXT = 400;
const MAX_FIXES = 3;
const MAX_STRENGTHS = 3;

export class CoachInputError extends Error {}

/** Compact, numbers-only summary of an analysis: everything Claude sees. */
export function buildCoachPayload(analysis, heightCm) {
  const base = {
    exercise: analysis.exerciseId,
    heightCm: Number.isFinite(heightCm) ? Math.round(heightCm) : null,
  };
  return getExercise(analysis.exerciseId).mode === 'hold' ? { ...base, ...holdPayload(analysis) } : { ...base, ...repPayload(analysis) };
}

const orNull = (value, max) => (value <= max ? value : null);

/**
 * Check totals count only reps where the check could be measured (total 0 = never measured),
 * and a rep's `failed` list never includes unmeasured checks.
 */
function repPayload({ summary, reps }) {
  return {
    repCount: summary.repCount,
    score: summary.score,
    avgConcentricSec: summary.avgConcentricSec,
    avgEccentricSec: summary.avgEccentricSec,
    avgTravelCm: orNull(summary.avgTravelCm, MAX_AVG_TRAVEL_CM),
    avgPeakSpeedCmS: orNull(summary.avgPeakSpeedCmS, MAX_AVG_SPEED_CM_S),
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

/** `heldPct` is the share of held time each check was in tolerance; null = never measured. */
function holdPayload({ summary, holds }) {
  return {
    score: summary.score,
    holdCount: summary.holdCount,
    totalHoldSec: summary.totalHoldSec,
    longestHoldSec: summary.longestHoldSec,
    checks: summary.checks.map(({ id, heldPct }) => ({ id, heldPct })),
    holds: holds.slice(0, MAX_HOLDS_SENT).map((h) => ({ durationSec: round(h.durationSec, 1), score: h.score })),
    firstThirdScore: summary.drift?.firstThirdScore ?? null,
    lastThirdScore: summary.drift?.lastThirdScore ?? null,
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
  const validate = exercise.mode === 'hold' ? validateHolds : validateReps;
  return { exercise: exercise.id, heightCm: num(raw.heightCm, 100, 250), ...validate(raw, exercise) };
}

/** A function that returns a check id of this exercise unchanged and throws on anything else. */
function checkIdValidator(exercise) {
  const known = new Set(exercise.checks.map((c) => c.id));
  return (id) => {
    if (typeof id !== 'string' || !known.has(id)) throw new CoachInputError('Unknown check');
    return id;
  };
}

/** The ids unchanged; a repeated id is refused. */
function distinct(ids) {
  if (new Set(ids).size !== ids.length) throw new CoachInputError('Duplicate check');
  return ids;
}

/** Rebuild the per-check list with `build`; unknown and repeated checks are refused. */
function validateChecks(rawChecks, exercise, build) {
  if (!Array.isArray(rawChecks)) throw new CoachInputError('Bad checks');
  const checkId = checkIdValidator(exercise);
  const checks = rawChecks.map((c) => ({ id: checkId(c?.id), ...build(c) }));
  distinct(checks.map((c) => c.id));
  return checks;
}

function validateReps(raw, exercise) {
  if (!Array.isArray(raw.reps) || raw.reps.length > MAX_REPS_SENT) throw new CoachInputError('Bad reps');
  const checkId = checkIdValidator(exercise);
  const repCount = num(raw.repCount, 0, 500, { nullable: false, integer: true });
  if (raw.reps.length !== Math.min(repCount, MAX_REPS_SENT)) throw new CoachInputError('Rep count does not match the reps');
  const checks = validateChecks(raw.checks, exercise, (c) => {
    const total = num(c.total, 0, repCount, { nullable: false, integer: true });
    return { passed: num(c.passed, 0, total, { nullable: false, integer: true }), total };
  });
  return {
    repCount,
    score: num(raw.score, 0, 100),
    avgConcentricSec: num(raw.avgConcentricSec, 0, 60),
    avgEccentricSec: num(raw.avgEccentricSec, 0, 60),
    avgTravelCm: num(raw.avgTravelCm, 0, MAX_AVG_TRAVEL_CM),
    avgPeakSpeedCmS: num(raw.avgPeakSpeedCmS, 0, MAX_AVG_SPEED_CM_S),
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

function validateHolds(raw, exercise) {
  if (!Array.isArray(raw.holds) || raw.holds.length > MAX_HOLDS_SENT) throw new CoachInputError('Bad holds');
  const holdCount = num(raw.holdCount, 0, 500, { nullable: false, integer: true });
  if (raw.holds.length !== Math.min(holdCount, MAX_HOLDS_SENT)) throw new CoachInputError('Hold count does not match the holds');
  const totalHoldSec = num(raw.totalHoldSec, 0, MAX_HOLD_SEC, { nullable: false });
  // A hold only counts once it has lasted a second.
  if (holdCount > Math.floor(totalHoldSec)) throw new CoachInputError('More holds than seconds held');
  const longestHoldSec = num(raw.longestHoldSec, 0, totalHoldSec, { nullable: false });
  const holds = raw.holds.map((h) => ({
    durationSec: num(h?.durationSec, 0, longestHoldSec, { nullable: false }),
    score: num(h?.score, 0, 100, { nullable: false }),
  }));
  const rounding = HOLD_ROUNDING_SEC * (holds.length + 2); // each hold, the total, and one to spare for float error
  if (holds.reduce((sum, h) => sum + h.durationSec, 0) > totalHoldSec + rounding) throw new CoachInputError('Holds add up to more than the total');
  const firstThirdScore = num(raw.firstThirdScore, 0, 100);
  const lastThirdScore = num(raw.lastThirdScore, 0, 100);
  if ((firstThirdScore === null) !== (lastThirdScore === null)) throw new CoachInputError('Half a fatigue comparison');
  return {
    score: num(raw.score, 0, 100),
    holdCount,
    totalHoldSec,
    longestHoldSec,
    checks: validateChecks(raw.checks, exercise, (c) => ({ heldPct: num(c.heldPct, 0, 100) })),
    holds,
    firstThirdScore,
    lastThirdScore,
  };
}

/** Whether a validated payload has any rep or hold to coach. */
export const hasWork = (payload) => (payload.repCount ?? payload.holdCount) > 0;

export const COACH_SYSTEM_PROMPT = `You are an experienced, encouraging strength coach reviewing one set of an exercise.
A computer-vision tool has already analysed the lifter's video: it tracked their joints, counted reps (or timed a hold) and ran fixed form checks throughout. You receive only those numbers, not the video.

Write short, specific coaching in the second person:
- Base every statement on the data given. Do not invent measurements, and do not mention a number that isn't in the data.
- Lead with what matters most for this set; prioritise the checks failed most often.
- Each fix gets one physical cue the lifter can think about while moving or holding, and one simple drill or regression.
- Angles are measured in the camera plane, so treat small differences as approximate.
- Do not diagnose injuries or give medical advice. If form issues could stress a joint, say to lower the load, and to stop if anything hurts.
- Keep each string under 200 characters. Plain text only, no markdown.`;

const fmt = (v, unit) => (v === null ? 'not measured' : `${v}${unit}`);

/** Turn a validated payload into the user message. Labels come from our own definitions, not the client. */
export function buildCoachPrompt(payload) {
  const exercise = getExercise(payload.exercise);
  return [
    `Exercise: ${exercise.name}`,
    `Movement: ${exercise.movement}; filmed from the ${exercise.view}`,
    ...(exercise.alternating ? ['Left and right take turns: one rep is a full left-right cycle, counted and graded on the side nearest the camera only.'] : []),
    ...(exercise.notJudged ? [`Not judged from the video (say nothing about how it went): ${exercise.notJudged}.`] : []),
    ...(exercise.maturity === 'beta'
      ? ['Confidence: the pass standards for this exercise are estimates that have not been tuned on real footage. Word borderline results as something to look at, not as definite faults.']
      : []),
    `Lifter height: ${fmt(payload.heightCm, ' cm')}`,
    ...(exercise.mode === 'hold' ? holdLines(payload, exercise) : repLines(payload, exercise)),
    '',
    'Reply with JSON only, matching this shape:',
    '{"headline": string, "strengths": string[] (0-3 items), "fixes": [{"issue": string, "cue": string, "drill": string}] (1-3 items, most important first), "nextSession": string}',
  ].join('\n');
}

const NOT_VISIBLE = 'not measured (not visible in the video; say nothing about it)';

/** One line per check: its label, `result(check)` and the standard it is held to. */
const checkLines = (payload, exercise, result) =>
  payload.checks.map((c) => {
    const def = exercise.checks.find((d) => d.id === c.id);
    return `- ${def.label}: ${result(c)}. Standard: ${def.cue}`;
  });

function repLines(payload, exercise) {
  const [effort, back] = exercise.phases;
  const label = (id) => exercise.checks.find((c) => c.id === id).label;
  return [
    `Reps counted: ${payload.repCount}`,
    `Set form score: ${fmt(payload.score, '/100')}`,
    `Average effort phase (${effort}): ${fmt(payload.avgConcentricSec, ' s')}; average return phase (${back}): ${fmt(payload.avgEccentricSec, ' s')}`,
    `Average range of travel: ${fmt(payload.avgTravelCm, ' cm')}; average peak speed: ${fmt(payload.avgPeakSpeedCmS, ' cm/s')} (estimated, ±10%)`,
    '',
    'Form checks (reps passed / reps where it could be measured, and what each check looks for):',
    ...checkLines(payload, exercise, (c) => (c.total ? `${c.passed}/${c.total}` : NOT_VISIBLE)),
    '',
    `Per rep (score, failed checks, effort/return seconds, ${exercise.primaryLabel.toLowerCase()} angle range):`,
    ...payload.reps.map(
      (r) =>
        `- Rep ${r.index}: ${r.score}/100; failed: ${r.failed.length ? r.failed.map(label).join(', ') : 'none'}; ` +
        `${fmt(r.concentricSec, 's')} ${effort} / ${fmt(r.eccentricSec, 's')} ${back}; ${fmt(r.minAngle, '°')}–${fmt(r.maxAngle, '°')}`,
    ),
  ];
}

function holdLines(payload, exercise) {
  const { firstThirdScore: first, lastThirdScore: last } = payload; // both or neither
  return [
    'This is a timed hold: there are no reps.',
    `Total time held: ${payload.totalHoldSec} s; longest unbroken hold: ${payload.longestHoldSec} s; separate holds: ${payload.holdCount}`,
    `Form score over the held time: ${fmt(payload.score, '/100')}`,
    first === null
      ? 'Fatigue: the hold was too short to compare its start and end; say nothing about fatigue.'
      : `Fatigue: form score ${first}/100 in the first third of the held time, ${last}/100 in the last third`,
    '',
    'Form checks (share of the held time in good position, and what each check looks for):',
    ...checkLines(payload, exercise, (c) => (c.heldPct === null ? NOT_VISIBLE : `${c.heldPct}%`)),
    '',
    'Each hold in order:',
    ...payload.holds.map((h, i) => `- Hold ${i + 1}: ${h.durationSec} s, ${h.score}/100`),
  ];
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
