// Exercise definitions: each catalogue entry combined with its movement pattern.
// Everything here is pure data + pure functions so it can be unit-tested.

import { CATALOGUE } from './catalogue.js';
import { HOLD_PATTERNS, REP_PATTERNS } from './patterns/index.js';

/** BlazePose landmark indices (33-point model). */
export const LM = Object.freeze({
  nose: 0,
  leftEar: 7, rightEar: 8,
  leftShoulder: 11, rightShoulder: 12,
  leftElbow: 13, rightElbow: 14,
  leftWrist: 15, rightWrist: 16,
  leftHip: 23, rightHip: 24,
  leftKnee: 25, rightKnee: 26,
  leftAnkle: 27, rightAnkle: 28,
  leftToe: 31, rightToe: 32,
});

const JOINTS = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'toe'];

/** Indices for one body side, e.g. sideIndices('left').elbow === 13. */
export function sideIndices(side) {
  return Object.fromEntries(JOINTS.map((j) => [j, LM[`${side}${j[0].toUpperCase()}${j.slice(1)}`]]));
}

const LYING_TIP = 'Lying positions are harder to track: use good light and a plain mat.';

/** What the camera can't tell about an exercise, said where it is filmed and where it is graded. */
export const notJudgedText = ({ notJudged }) => `Not judged: ${notJudged}.`;

/**
 * Combine a catalogue entry with its pattern. Throws on an unknown pattern or option,
 * so a typo in the catalogue fails at once instead of being ignored.
 */
export function buildExercise(entry, area, group) {
  const { pattern: patternId, options = {}, maturity = 'beta', aliases = [], equipment = null, phases = ['up', 'down'], lying = false, alternating = false, notJudged = null } = entry;
  const mode = Object.hasOwn(HOLD_PATTERNS, patternId) ? 'hold' : 'reps';
  const patterns = mode === 'hold' ? HOLD_PATTERNS : REP_PATTERNS;
  if (!Object.hasOwn(patterns, patternId)) throw new Error(`${entry.id}: unknown pattern ${patternId}`);
  const { defaults, build } = patterns[patternId];
  for (const key of Object.keys(options)) {
    if (!Object.hasOwn(defaults, key)) throw new Error(`${entry.id}: pattern ${patternId} has no option ${key}`);
  }
  const definition = build({ ...defaults, ...options });
  return Object.freeze({
    ...definition,
    id: entry.id,
    name: entry.name,
    mode,
    pattern: patternId,
    area: area.id,
    group: group.id,
    bilateral: definition.view === 'front',
    setup: [entry.setup, lying && LYING_TIP, notJudged && notJudgedText({ notJudged })].filter(Boolean).join(' '),
    notJudged,
    aliases,
    equipment,
    phases: Object.freeze(phases),
    lying,
    alternating,
    maturity,
  });
}

/** Every exercise by id, in catalogue order. */
export const EXERCISES = Object.freeze(Object.fromEntries(
  CATALOGUE.flatMap((area) => area.groups.flatMap((group) => group.exercises.map((e) => [e.id, buildExercise(e, area, group)]))),
));
export const EXERCISE_IDS = Object.freeze(Object.keys(EXERCISES));

export function getExercise(id) {
  if (!Object.hasOwn(EXERCISES, id)) throw new Error(`Unknown exercise: ${id}`);
  return EXERCISES[id];
}
