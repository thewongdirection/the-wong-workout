// Movement patterns for the legs and hips.
// See shared.js for what a pattern is made of.

import * as C from '../checks.js';
import { midpoint } from '../geometry.js';
import * as M from '../measures.js';
import { HIP, KNEE, kneeOverFoot, pattern } from './shared.js';

// ---------- squats, lunges and leg machines ----------

export const squatBase = {
  view: 'side',
  joints: ['shoulder', 'hip', 'knee', 'ankle'],
  ...KNEE,
  count: { extended: 145, flexed: 130 },
  concentricFirst: false,
  trackPoint: (p) => p.hip,
  forward: kneeOverFoot, // the knees travel forward over the toes
  // `torso` is > 0 when leaning forward; chest_up limits the forward lean only.
  metrics: { torso: M.forwardLean, hipBelowKnee: M.hipBelowKnee },
};
export const squatDepth = (deg, weight) => ({
  id: 'depth', label: 'Depth', weight,
  cue: 'Squat until your hip crease is level with or below your knees.',
  test: (r) => ({ pass: r.minPrimary <= deg || r.metrics.hipBelowKnee.max >= 0, value: r.minPrimary, unit: '°' }),
});
export const standTall = (deg, weight) => C.lockout(deg, { weight, cue: 'Stand all the way up and squeeze your glutes at the top.' });
export const chestUp = (deg, weight) => C.metricAtMost('torso', 'max', deg, {
  id: 'chest_up', label: 'Chest up', weight, cue: 'Keep your chest up. Your torso is leaning too far forward.' });
export const controlledDescent = (sec, weight) => C.controlledLowering(sec, {
  id: 'controlled_descent', label: 'Controlled descent', weight,
  ...(sec === 1 && { cue: 'Take at least one second to lower down.' }) });

export const squat = pattern({ depth: 95, lockout: 160, lean: 50, lowerSec: 1 }, (o) => ({
  ...squatBase,
  movement: 'squat',
  checks: [squatDepth(o.depth, 30), standTall(o.lockout, 20), chestUp(o.lean, 30), controlledDescent(o.lowerSec, 20)],
}));

export const sumoSquat = pattern({ hipHeight: 0.15, lockout: 160, lowerSec: 1 }, (o) => ({
  movement: 'wide-stance squat',
  view: 'front',
  joints: ['hip', 'knee', 'ankle'],
  primary: M.bothSides(M.kneeAngle),
  primaryLabel: 'Knees',
  primaryJoint: 'knee',
  count: { extended: 150, flexed: 135 },
  concentricFirst: false,
  trackPoint: (p) => midpoint(p.L.hip, p.R.hip),
  metrics: {
    hipBelowKnee: M.bothSides(M.hipBelowKnee),
    kneeSpread: M.spread('knee', 'ankle'),
  },
  checks: [
    // Seen from the front the knee angle depends on how far the toes turn out, so depth goes by hip height.
    C.metricAtLeast('hipBelowKnee', 'max', -o.hipHeight, { id: 'depth', label: 'Depth', weight: 35,
      cue: 'Sit down between your heels until your thighs are close to level.' }, ''),
    standTall(o.lockout, 20),
    C.metricAtLeast('kneeSpread', 'atPeak', 0.95, { id: 'knees_out', label: 'Knees out', weight: 25,
      cue: 'Push your knees out over your toes; don’t let them cave in.' }, ''),
    controlledDescent(o.lowerSec, 20),
  ],
}));

export const uprightTorso = (deg, weight) => C.metricAtMost('torso', 'max', deg, {
  id: 'torso_upright', label: 'Torso upright', weight, cue: 'Keep your torso tall; don’t fold forward over your front leg.' });

export const lunge = pattern({ depth: 105, lockout: 155, lean: 30, lowerSec: 0.8 }, (o) => ({
  ...squatBase,
  movement: 'lunge, graded on the leg nearest the camera',
  metrics: { torso: M.torsoTilt },
  checks: [
    C.closesTo(o.depth, { id: 'depth', label: 'Depth', weight: 35, cue: 'Lower until your front thigh is close to level with the floor.' }),
    C.lockout(o.lockout, { weight: 20, cue: 'Push through your front foot until that leg is straight.' }),
    uprightTorso(o.lean, 25),
    controlledDescent(o.lowerSec, 20),
  ],
}));

export const stepUp = pattern({ stepHeight: 110, lockout: 160, lean: 40, lowerSec: 0.8 }, (o) => ({
  ...squatBase,
  movement: 'step-up, graded on the leg nearest the camera',
  startsFlexed: true,
  concentricFirst: true,
  metrics: { torso: M.torsoTilt },
  checks: [
    C.closesTo(o.stepHeight, { id: 'knee_bend', label: 'Full range', weight: 25, cue: 'Use a step high enough to bend your knee to about 90°, and lower all the way.' }),
    C.lockout(o.lockout, { weight: 30, cue: 'Stand all the way up on the step before you come down.' }),
    uprightTorso(o.lean, 20),
    controlledDescent(o.lowerSec, 25),
  ],
}));

export const legPress = pattern({ depth: 100, lockout: 155, lowerSec: 1 }, (o) => ({
  ...squatBase,
  movement: 'machine leg press or squat',
  joints: ['hip', 'knee', 'ankle'],
  trackPoint: (p) => p.knee,
  metrics: {},
  checks: [
    C.closesTo(o.depth, { id: 'depth', label: 'Depth', weight: 40, cue: 'Let your knees bend to about 90° on every rep.' }),
    C.lockout(o.lockout, { weight: 30, cue: 'Press until your legs are nearly straight, without snapping your knees.' }),
    C.controlledReturn(o.lowerSec, { weight: 30 }),
  ],
}));

export const legExtension = pattern({ lockout: 155, bend: 105, lowerSec: 1 }, (o) => ({
  ...squatBase,
  movement: 'seated knee extension',
  joints: ['hip', 'knee', 'ankle'],
  startsFlexed: true,
  concentricFirst: true,
  trackPoint: (p) => p.ankle,
  metrics: {},
  checks: [
    C.lockout(o.lockout, { id: 'full_extension', label: 'Full extension', weight: 40, cue: 'Lift until your legs are straight and squeeze your thighs.' }),
    C.closesTo(o.bend, { id: 'full_bend', label: 'Full bend', weight: 25, cue: 'Let your knees bend back to about 90° between reps.' }),
    C.controlledLowering(o.lowerSec, { weight: 35 }),
  ],
}));

export const legCurl = pattern({ extension: 150, squeeze: 85, hipDrift: 15, lowerSec: 1 }, (o) => ({
  ...squatBase,
  movement: 'leg curl',
  joints: ['hip', 'knee', 'ankle'],
  concentricFirst: true,
  trackPoint: (p) => p.ankle,
  metrics: { hip: M.hipAngle },
  checks: [
    C.closesTo(o.squeeze, { id: 'full_squeeze', label: 'Full squeeze', weight: 35, cue: 'Curl your heels as close to your glutes as you can.' }),
    C.opensTo(o.extension, { id: 'full_extension', label: 'Full extension', weight: 20, cue: 'Straighten your legs fully between reps.' }),
    C.staysStill('hip', o.hipDrift, { id: 'hips_still', label: 'Hips still', weight: 20, cue: 'Keep your hips pressed into the pad; don’t let them lift.' }),
    C.controlledReturn(o.lowerSec, { weight: 25 }),
  ],
}));

export const calfRaise = pattern({ height: 138, knee: 155, lowerSec: 0.8 }, (o) => ({
  movement: 'calf raise',
  view: 'side',
  joints: ['knee', 'ankle', 'toe'],
  primary: M.ankleAngle,
  primaryLabel: 'Ankle',
  primaryJoint: 'ankle',
  count: { extended: 131, flexed: 125 },
  startsFlexed: true,
  concentricFirst: true,
  trackPoint: (p) => p.ankle,
  metrics: { knee: M.kneeAngle },
  checks: [
    C.opensTo(o.height, { id: 'full_rise', label: 'Full rise', weight: 45, cue: 'Push up onto the balls of your feet as high as you can.' }),
    C.kneesStraight(o.knee, { weight: 20, cue: 'Keep your knees straight; don’t bounce up with your legs.' }),
    C.controlledLowering(o.lowerSec, { weight: 35, cue: 'Lower your heels slowly instead of dropping them.' }),
  ],
}));

// ---------- hips ----------

const hingeBase = {
  view: 'side',
  joints: ['shoulder', 'hip', 'knee'],
  ...HIP,
  count: { extended: 145, flexed: 130 },
  concentricFirst: false,
  trackPoint: (p) => p.shoulder,
  metrics: { knee: M.kneeAngle },
};
const hipLockout = (deg, weight) => C.lockout(deg, { weight, cue: 'Finish tall: drive your hips through and squeeze your glutes.' });
const softKnees = (deg, weight) => C.metricAtLeast('knee', 'min', deg, { id: 'soft_knees', label: 'Hinge, not squat', weight,
  cue: 'Keep a soft, fixed bend in your knees and push your hips back.' });

export const hinge = pattern({ depth: 110, lockout: 160, knee: 130, lowerSec: 1 }, (o) => ({
  ...hingeBase,
  movement: 'hip hinge',
  checks: [
    C.closesTo(o.depth, { id: 'hinge_depth', label: 'Hinge depth', weight: 30, cue: 'Push your hips further back until you feel your hamstrings stretch.' }),
    hipLockout(o.lockout, 30),
    softKnees(o.knee, 20),
    C.controlledLowering(o.lowerSec, { weight: 20 }),
  ],
}));

export const swing = pattern({ depth: 120, lockout: 160, knee: 105 }, (o) => ({
  ...hingeBase,
  movement: 'explosive hip hinge (swing)',
  checks: [
    C.closesTo(o.depth, { id: 'hinge_depth', label: 'Hinge depth', weight: 35, cue: 'Hinge your hips back as the bell passes between your legs.' }),
    hipLockout(o.lockout, 40),
    softKnees(o.knee, 25),
  ],
}));

export const floorPull = pattern({ lockout: 160, knee: 160, lean: 80, lowerSec: 0.7 }, (o) => ({
  ...hingeBase,
  movement: 'pull from the floor',
  startsFlexed: true,
  concentricFirst: true,
  metrics: { knee: M.kneeAngle, torso: M.torsoTilt },
  checks: [
    hipLockout(o.lockout, 40),
    C.metricAtLeast('knee', 'atPeak', o.knee, { id: 'knees_locked', label: 'Knees locked', weight: 20, cue: 'Finish with your knees straight as well as your hips.' }),
    C.metricAtMost('torso', 'max', o.lean, { id: 'chest_up', label: 'Chest up', weight: 20, cue: 'Start with your chest above your hips, not level with them.' }),
    C.controlledLowering(o.lowerSec, { weight: 20 }),
  ],
}));

export const hipExtension = pattern({ startsFlexed: true, extension: 160, stretch: 115, lowerSec: 0.8, count: { extended: 145, flexed: 130 } }, (o) => ({
  ...hingeBase,
  movement: 'hip extension',
  count: o.count,
  startsFlexed: o.startsFlexed,
  concentricFirst: o.startsFlexed,
  trackPoint: (p) => (o.startsFlexed ? p.hip : p.shoulder),
  metrics: {},
  checks: [
    C.opensTo(o.extension, { id: 'full_extension', label: 'Full hip extension', weight: 45, cue: 'Squeeze your glutes until your shoulders, hips and knees line up.' }),
    C.closesTo(o.stretch, { id: 'full_range', label: 'Full range', weight: 25, cue: 'Lower all the way before the next rep.' }),
    C.controlledLowering(o.lowerSec, { weight: 30, cue: 'Lower slowly instead of dropping.' }),
  ],
}));

/** One leg reaches long from a bent hip while the trunk stays still: donkey kick, bird dog, dead bug. */
export const legReach = pattern({ reach: 155, tuck: 105, torsoDrift: 12, lowerSec: 0.8 }, (o) => ({
  ...hingeBase,
  movement: 'leg reach with a still trunk',
  startsFlexed: true,
  concentricFirst: true,
  trackPoint: (p) => p.knee,
  metrics: { torso: M.torsoLean },
  checks: [
    C.opensTo(o.reach, { id: 'full_reach', label: 'Full reach', weight: 35, cue: 'Reach your leg long until your hip is fully open.' }),
    C.closesTo(o.tuck, { id: 'full_return', label: 'Full return', weight: 20, cue: 'Bring your knee back over (or under) your hip every rep.' }),
    C.staysStill('torso', o.torsoDrift, { id: 'trunk_still', label: 'Trunk still', weight: 25, cue: 'Brace your middle so only your arm and leg move.' }),
    C.controlledReturn(o.lowerSec, { weight: 20, cue: 'Move slowly both ways; don’t swing the leg.' }),
  ],
}));

export const legAbduction = pattern({ height: 30, together: 12, knee: 155, lowerSec: 0.8 }, (o) => ({
  movement: 'leg lift to the side',
  view: 'front',
  joints: ['hip', 'knee', 'ankle'],
  primary: M.legSpread,
  primaryLabel: 'Leg spread',
  primaryJoint: 'hip',
  count: { extended: 23, flexed: 16 },
  startsFlexed: true,
  concentricFirst: true,
  trackPoint: (p) => (p.L.ankle.y < p.R.ankle.y ? p.L.ankle : p.R.ankle),
  metrics: { knee: M.lowerOfSides(M.kneeAngle) },
  checks: [
    C.opensTo(o.height, { id: 'lift_height', label: 'Lift height', weight: 40, cue: 'Lift your leg a little higher without rolling your hips.' }),
    C.closesTo(o.together, { id: 'full_return', label: 'Full return', weight: 15, cue: 'Bring your legs back together between reps.' }),
    C.kneesStraight(o.knee, { weight: 20, cue: 'Keep both legs long and straight.' }),
    C.controlledLowering(o.lowerSec, { weight: 25, cue: 'Lower your leg slowly instead of letting it drop.' }),
  ],
}));
