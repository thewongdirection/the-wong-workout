// Exercise definitions: how to measure each lift and how to grade each rep.
// Everything here is pure data + pure functions so it can be unit-tested.

import { angleFromVertical, distance, jointAngle, midpoint } from './geometry.js';

// `count` thresholds only decide what counts as a rep; `checks` hold the strict
// standards. Both count thresholds sit well short of the matching standard
// (count.extended < the lockout/extension check, count.flexed > the depth check),
// so short reps are still counted one by one and then fail that check, instead
// of merging into one long rep or vanishing.
//
// `metrics` are per-frame measurements, called as fn(pose, { facing }), where
// facing is +1 if the lifter faces screen-right and −1 if screen-left (from
// `forward`), so signed angles mean the same thing in mirrored videos.
// A check whose value can't be measured (NaN, e.g. the head was never visible)
// is reported as "not measured" and costs no points.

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
});

const JOINTS = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'];

/** Indices for one body side, e.g. sideIndices('left').elbow === 13. */
export function sideIndices(side) {
  return Object.fromEntries(JOINTS.map((j) => [j, LM[`${side}${j[0].toUpperCase()}${j.slice(1)}`]]));
}

/** Signed distance of point p from line a→b, as a fraction of |ab|. Positive = below the line on screen. */
function offsetFromLine(p, a, b) {
  const len = distance(a, b);
  if (len === 0) return NaN;
  const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  // Make the sign independent of which way the person faces.
  return (b.x >= a.x ? cross : -cross) / (len * len);
}

/** Lean of segment from→to away from vertical, in degrees; positive = toward the way the lifter faces. */
const forwardLean = (from, to, facing) => facing * angleFromVertical(from, to);

const curl = {
  id: 'curl',
  name: 'Bicep curl',
  view: 'side',
  filming: 'Film from the side, with your working arm closest to the camera.',
  joints: ['shoulder', 'elbow', 'wrist', 'hip'],
  primaryLabel: 'Elbow',
  primary: (p) => jointAngle(p.shoulder, p.elbow, p.wrist),
  primaryJoint: 'elbow',
  count: { extended: 125, flexed: 100 }, // vs full_extension ≥ 150, full_squeeze ≤ 60
  concentricFirst: true,
  trackPoint: (p) => p.wrist,
  // The forearm comes up in front of the body.
  forward: (p) => p.wrist.x - p.elbow.x,
  metrics: {
    // > 0 when the elbow is in front of the shoulder.
    upperArm: (p, { facing }) => -forwardLean(p.elbow, p.shoulder, facing),
    // > 0 when leaning forward.
    torso: (p, { facing }) => forwardLean(p.hip, p.shoulder, facing),
  },
  checks: [
    { id: 'full_extension', label: 'Full extension', weight: 20,
      cue: 'Straighten your arm fully at the bottom of every rep.',
      test: (r) => ({ pass: r.maxPrimary >= 150, value: r.maxPrimary, unit: '°' }) },
    { id: 'full_squeeze', label: 'Full squeeze', weight: 20,
      cue: 'Curl all the way up until your forearm nearly touches your biceps.',
      test: (r) => ({ pass: r.minPrimary <= 60, value: r.minPrimary, unit: '°' }) },
    { id: 'elbow_pinned', label: 'Elbow pinned', weight: 20,
      cue: 'Keep your elbow pinned to your side; don’t let it drift forward.',
      test: (r) => ({ pass: r.metrics.upperArm.range <= 25, value: r.metrics.upperArm.range, unit: '°' }) },
    { id: 'no_swing', label: 'No body swing', weight: 25,
      cue: 'Keep your torso still. If you have to swing, lighten the weight.',
      test: (r) => ({ pass: r.metrics.torso.range <= 10, value: r.metrics.torso.range, unit: '°' }) },
    { id: 'slow_lowering', label: 'Controlled lowering', weight: 15,
      cue: 'Take at least one second to lower the weight.',
      test: (r) => ({ pass: r.eccentricSec >= 1.0, value: r.eccentricSec, unit: 's' }) },
  ],
};

const squat = {
  id: 'squat',
  name: 'Squat',
  view: 'side',
  filming: 'Film from the side at hip height, with your whole body in frame.',
  joints: ['shoulder', 'hip', 'knee', 'ankle'],
  primaryLabel: 'Knee',
  primary: (p) => jointAngle(p.hip, p.knee, p.ankle),
  primaryJoint: 'knee',
  count: { extended: 145, flexed: 130 }, // vs lockout ≥ 160, depth ≤ 95
  concentricFirst: false,
  trackPoint: (p) => p.hip,
  // The knees travel forward over the toes.
  forward: (p) => p.knee.x - p.ankle.x,
  metrics: {
    // > 0 when leaning forward; chest_up limits the forward lean only.
    torso: (p, { facing }) => forwardLean(p.hip, p.shoulder, facing),
    // > 0 when the hip is below the knee, as a fraction of thigh length.
    hipBelowKnee: (p) => (p.hip.y - p.knee.y) / (distance(p.hip, p.knee) || NaN),
  },
  checks: [
    { id: 'depth', label: 'Depth', weight: 30,
      cue: 'Squat until your hip crease is level with or below your knees.',
      test: (r) => ({ pass: r.minPrimary <= 95 || r.metrics.hipBelowKnee.max >= 0, value: r.minPrimary, unit: '°' }) },
    { id: 'lockout', label: 'Full lockout', weight: 20,
      cue: 'Stand all the way up and squeeze your glutes at the top.',
      test: (r) => ({ pass: r.maxPrimary >= 160, value: r.maxPrimary, unit: '°' }) },
    { id: 'chest_up', label: 'Chest up', weight: 30,
      cue: 'Keep your chest up. Your torso is leaning too far forward.',
      test: (r) => ({ pass: r.metrics.torso.max <= 50, value: r.metrics.torso.max, unit: '°' }) },
    { id: 'controlled_descent', label: 'Controlled descent', weight: 20,
      cue: 'Take at least one second to lower down.',
      test: (r) => ({ pass: r.eccentricSec >= 1.0, value: r.eccentricSec, unit: 's' }) },
  ],
};

const pushup = {
  id: 'pushup',
  name: 'Push-up',
  view: 'side',
  filming: 'Film from the side at floor level, with your head and feet in frame.',
  joints: ['shoulder', 'elbow', 'wrist', 'hip', 'ankle'],
  primaryLabel: 'Elbow',
  primary: (p) => jointAngle(p.shoulder, p.elbow, p.wrist),
  primaryJoint: 'elbow',
  count: { extended: 135, flexed: 115 }, // vs lockout ≥ 155, depth ≤ 90
  concentricFirst: false,
  trackPoint: (p) => p.shoulder,
  metrics: {
    // > 0 = hips sagging below the shoulder–ankle line, < 0 = hips piked up.
    hipOffset: (p) => offsetFromLine(p.hip, p.shoulder, p.ankle),
  },
  checks: [
    { id: 'depth', label: 'Depth', weight: 30,
      cue: 'Lower until your elbows reach 90° or your chest nearly touches the floor.',
      test: (r) => ({ pass: r.minPrimary <= 90, value: r.minPrimary, unit: '°' }) },
    { id: 'lockout', label: 'Full lockout', weight: 15,
      cue: 'Press all the way up until your arms are straight.',
      test: (r) => ({ pass: r.maxPrimary >= 155, value: r.maxPrimary, unit: '°' }) },
    { id: 'no_sag', label: 'Hips not sagging', weight: 25,
      cue: 'Brace your core and squeeze your glutes. Your hips are sagging.',
      test: (r) => ({ pass: r.metrics.hipOffset.max <= 0.06, value: r.metrics.hipOffset.max, unit: '' }) },
    { id: 'no_pike', label: 'Hips not piked', weight: 15,
      cue: 'Bring your hips down into a straight line from head to heels.',
      test: (r) => ({ pass: r.metrics.hipOffset.min >= -0.08, value: r.metrics.hipOffset.min, unit: '' }) },
    { id: 'controlled_lowering', label: 'Controlled lowering', weight: 15,
      cue: 'Lower yourself under control, taking almost a second.',
      test: (r) => ({ pass: r.eccentricSec >= 0.8, value: r.eccentricSec, unit: 's' }) },
  ],
};

const pullup = {
  id: 'pullup',
  name: 'Pull-up',
  view: 'front',
  filming: 'Film straight from the front or back, with the bar and your feet in frame.',
  joints: ['shoulder', 'elbow', 'wrist'],
  bilateral: true,
  primaryLabel: 'Elbows',
  primary: (p) => (jointAngle(p.L.shoulder, p.L.elbow, p.L.wrist) + jointAngle(p.R.shoulder, p.R.elbow, p.R.wrist)) / 2,
  primaryJoint: 'elbow',
  count: { extended: 135, flexed: 115 }, // vs dead_hang ≥ 155
  concentricFirst: true,
  trackPoint: (p) => midpoint(p.L.shoulder, p.R.shoulder),
  metrics: {
    // > 0 when the head (nose, or ears from behind) is above the hands, as a fraction
    // of shoulder width; NaN when the head isn't visible.
    chinOverHands: (p) =>
      p.head ? (midpoint(p.L.wrist, p.R.wrist).y - p.head.y) / (distance(p.L.shoulder, p.R.shoulder) || NaN) : NaN,
    asymmetry: (p) =>
      Math.abs(jointAngle(p.L.shoulder, p.L.elbow, p.L.wrist) - jointAngle(p.R.shoulder, p.R.elbow, p.R.wrist)),
  },
  checks: [
    { id: 'chin_over_bar', label: 'Chin over bar', weight: 35,
      cue: 'Pull until your chin clears the bar.',
      test: (r) => ({ pass: r.metrics.chinOverHands.max >= 0, value: r.metrics.chinOverHands.max, unit: '' }) },
    { id: 'dead_hang', label: 'Full hang', weight: 25,
      cue: 'Lower all the way to straight arms between reps.',
      test: (r) => ({ pass: r.maxPrimary >= 155, value: r.maxPrimary, unit: '°' }) },
    { id: 'even_pull', label: 'Even pull', weight: 20,
      cue: 'Pull evenly with both arms; one side is doing more of the work.',
      test: (r) => ({ pass: r.metrics.asymmetry.atPeak <= 20, value: r.metrics.asymmetry.atPeak, unit: '°' }) },
    { id: 'controlled_lowering', label: 'Controlled lowering', weight: 20,
      cue: 'Take at least one second to lower yourself.',
      test: (r) => ({ pass: r.eccentricSec >= 1.0, value: r.eccentricSec, unit: 's' }) },
  ],
};

export const EXERCISES = Object.freeze({ curl, squat, pushup, pullup });
export const EXERCISE_IDS = Object.freeze(Object.keys(EXERCISES));

export function getExercise(id) {
  const ex = EXERCISES[id];
  if (!ex) throw new Error(`Unknown exercise: ${id}`);
  return ex;
}
