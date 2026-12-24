// The sets behind test/fixtures/calibrated-baseline.json: the analysis of the
// four calibrated exercises as it was before patterns were introduced.

import * as S from './synthetic.js';

const pushups = (options) => ['pushup', S.pushupFrames(S.repCurve({ top: 165, bottom: 80 }), options)];
const pullups = (curve, options) => ['pullup', S.pullupFrames(S.repCurve({ top: 170, bottom: 30, ...curve }), options)];
const squats = (curve, options) => ['squat', S.squatFrames(S.repCurve({ top: 172, bottom: 80, ...curve }), options)];
const curls = (curve, options) => ['curl', S.curlFrames(S.repCurve({ top: 165, bottom: 40, ...curve }), options)];

/** name → [exerciseId, frames] */
export const BASELINE_CASES = {
  'curl: clean': curls(),
  'curl: partial': curls({ bottom: 80 }),
  'curl: short of lockout': curls({ top: 140 }),
  'curl: swinging': curls({}, { sway: 15 }),
  'curl: elbow drift': curls({}, { drift: 35 }),
  'curl: dropped': curls({ second: 0.4 }),
  'curl: mirrored': ['curl', S.mirror(curls({}, { sway: 8 })[1])],
  'squat: clean': squats({}, { lean: 30 }),
  'squat: shallow': squats({ bottom: 125 }),
  'squat: leaning': squats({}, { lean: 65 }),
  'squat: short of lockout': squats({ top: 150 }),
  'pushup: clean': pushups(),
  'pushup: sagging': pushups({ sag: 0.12 }),
  'pushup: piked': pushups({ sag: -0.15 }),
  'pullup: clean': pullups(),
  'pullup: low and uneven': pullups({ bottom: 70 }, { lag: 30 }),
  'pullup: from behind': pullups({}, { head: 'back' }),
  'pullup: head hidden': pullups({}, { head: 'none' }),
};

/** An analysis as plain JSON, with floats cut to 9 significant digits so other CPUs and Node versions agree. */
export const comparable = (analysis) =>
  JSON.parse(JSON.stringify({ ...analysis, timeline: analysis.timeline.map((x) => `${x.angle}/${x.repsDone}`).join(' ') },
    (_, v) => (typeof v === 'number' ? Number(v.toPrecision(9)) : v)));
