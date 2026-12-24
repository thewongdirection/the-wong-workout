// Movement patterns for timed holds. Like the rep patterns (see shared.js), except
// that instead of count thresholds a hold has:
//   position   the metrics that say "in position", each with a [min, max] band and
//              the extra slack allowed before the hold counts as broken. The bands
//              are wider than the checks on purpose: a sagging plank is still held
//              time, and then loses points for the sag.
//   checks     what each held frame is graded on (see checks.js); weights sum to 100
// `primary` is the angle shown on the video.

import * as C from '../checks.js';
import * as M from '../measures.js';
import { pattern } from './shared.js';

const inBand = (metric, min, max, slack) => ({ metric, min, max, slack });
const legsStraight = (deg, weight) => C.holdsWithin('knee', { min: deg }, {
  id: 'legs_straight', label: 'Legs straight', weight, cue: 'Keep your legs long and your thighs switched on.' });
const shouldersStacked = (weight) => C.holdsWithin('upperArm', { max: 20 }, {
  id: 'shoulders_stacked', label: 'Shoulders stacked', weight, cue: 'Keep your shoulders right above your supporting arm.' });

export const plank = pattern({ sag: 0.06, pike: 0.08 }, (o) => ({
  movement: 'plank hold',
  view: 'side',
  joints: ['shoulder', 'elbow', 'hip', 'ankle'],
  primary: M.hipAngle,
  primaryLabel: 'Hip',
  primaryJoint: 'hip',
  metrics: {
    torso: M.torsoTilt,
    propped: M.heightAbove('shoulder', 'elbow'),
    hipOffset: M.hipOffset('ankle'),
    upperArm: M.upperArmOffPlumb,
    knee: M.kneeAngle,
  },
  // Body level, and shoulders held up off the elbows (lying flat they are level).
  position: [inBand('torso', 50, 110, 8), inBand('propped', 0.3, 1, 0.08)],
  checks: [
    C.holdsNoSag(o.sag, { weight: 35 }),
    C.holdsNoPike(o.pike, { weight: 25 }),
    shouldersStacked(20),
    legsStraight(155, 20),
  ],
}));

export const sidePlank = pattern({ sag: 0.08, pike: 0.1 }, (o) => ({
  movement: 'side plank hold',
  view: 'front',
  joints: ['shoulder', 'hip', 'ankle'],
  primary: M.midline(M.hipAngle),
  primaryLabel: 'Hips',
  primaryJoint: 'hip',
  metrics: {
    torso: M.midline(M.torsoTilt),
    propped: M.midline(M.heightAbove('shoulder', 'ankle')),
    hipOffset: M.midline(M.hipOffset('ankle')),
    upperArm: M.supportingSide(M.upperArmOffPlumb),
  },
  position: [inBand('torso', 40, 100, 8), inBand('propped', 0.45, 2, 0.1)],
  checks: [
    C.holdsNoSag(o.sag, { weight: 50, cue: 'Lift your bottom hip; it is dropping toward the floor.' }),
    C.holdsNoPike(o.pike, { weight: 20 }),
    shouldersStacked(30),
  ],
}));

/** Thighs level, torso up: wall sit and squat hold. */
export const seatedHold = pattern({ kneeMin: 80, kneeMax: 100, torso: 15, torsoCue: 'Press your whole back flat against the wall.' }, (o) => ({
  movement: 'squat-position hold',
  view: 'side',
  joints: ['shoulder', 'hip', 'knee', 'ankle'],
  primary: M.kneeAngle,
  primaryLabel: 'Knee',
  primaryJoint: 'knee',
  metrics: { knee: M.kneeAngle, torso: M.torsoTilt, thigh: M.thighSlope },
  position: [inBand('knee', 40, 135, 8), inBand('torso', 0, 65, 8)],
  checks: [
    C.holdsWithin('knee', { min: o.kneeMin, max: o.kneeMax }, { id: 'knee_angle', label: 'Knee angle', weight: 35, cue: 'Settle where your knees are bent to about 90° and stay there.' }),
    C.holdsWithin('thigh', { max: 15 }, { id: 'thighs_level', label: 'Thighs level', weight: 35, cue: 'Sink until your thighs are level with the floor.' }),
    C.holdsWithin('torso', { max: o.torso }, { id: 'torso_upright', label: 'Back upright', weight: 30, cue: o.torsoCue }),
  ],
}));

export const bridgeHold = pattern({ hip: 160 }, (o) => ({
  movement: 'glute bridge hold',
  view: 'side',
  joints: ['shoulder', 'hip', 'knee', 'ankle'],
  primary: M.hipAngle,
  primaryLabel: 'Hip',
  primaryJoint: 'hip',
  metrics: { hip: M.hipAngle, knee: M.kneeAngle, torso: M.torsoTilt },
  // Hips open with the knees bent, lying back (upright or flat-legged doesn't count).
  position: [inBand('hip', 145, 180, 8), inBand('knee', 40, 135, 8), inBand('torso', 60, 180, 10)],
  checks: [
    C.holdsWithin('hip', { min: o.hip }, { id: 'hips_high', label: 'Hips high', weight: 65, cue: 'Squeeze your glutes and push your hips back up in line with your knees and shoulders.' }),
    C.holdsWithin('knee', { min: 65, max: 110 }, { id: 'knee_angle', label: 'Feet under knees', weight: 35, cue: 'Set your feet so your shins are close to vertical.' }),
  ],
}));

export const hangHold = pattern({ elbow: 155, swing: 10 }, (o) => ({
  movement: 'straight-arm hang',
  view: 'side',
  joints: ['shoulder', 'elbow', 'wrist', 'hip'],
  primary: M.elbowAngle,
  primaryLabel: 'Elbow',
  primaryJoint: 'elbow',
  metrics: { elbow: M.elbowAngle, arm: M.armElevation, hang: M.hangTilt },
  position: [inBand('arm', 140, 180, 8), inBand('elbow', 130, 180, 8)],
  checks: [
    C.holdsWithin('elbow', { min: o.elbow }, { id: 'arms_straight', label: 'Arms straight', weight: 50, cue: 'Hang from long, straight arms.' }),
    C.holdsWithin('hang', { max: o.swing }, { id: 'no_swing', label: 'No swinging', weight: 50, cue: 'Brace your middle and hang still.' }),
  ],
}));

/**
 * On the back or balancing on the seat with legs and shoulders lifted: hollow hold,
 * hundred, boat, teaser. `legs` and `torso` are [min, max] degrees above the floor.
 */
export const liftedHold = pattern({ legs: [8, 45], torso: [12, 45], knee: 150, legsCue: 'Keep your legs lifted, as low as you can without your back arching.' }, (o) => ({
  movement: 'hold with legs and shoulders lifted',
  view: 'side',
  joints: ['shoulder', 'hip', 'knee', 'ankle'],
  primary: M.hipAngle,
  primaryLabel: 'Hip',
  primaryJoint: 'hip',
  metrics: { legs: M.legLift, torso: M.torsoLift, knee: M.kneeAngle },
  position: [inBand('legs', 5, 80, 4), inBand('torso', Math.max(5, o.torso[0] - 15), o.torso[1] + 15, 4)],
  checks: [
    C.holdsWithin('legs', { min: o.legs[0], max: o.legs[1] }, { id: 'legs_lifted', label: 'Leg height', weight: 35, cue: o.legsCue }),
    C.holdsWithin('torso', { min: o.torso[0], max: o.torso[1] }, { id: 'chest_lifted', label: 'Chest lifted', weight: 40, cue: 'Keep your chest lifted; don’t sink back toward the floor.' }),
    legsStraight(o.knee, 25),
  ],
}));
