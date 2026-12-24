// Movement patterns for the upper body.
// See shared.js for what a pattern is made of.

import * as C from '../checks.js';
import * as M from '../measures.js';
import { ARMS, ELBOW, ELBOWS, pattern, shouldersMid, wristsMid } from './shared.js';

// ---------- pushing ----------

const pushBase = {
  view: 'side',
  joints: ['shoulder', 'elbow', 'wrist'],
  ...ELBOW,
  count: { extended: 135, flexed: 115 },
  concentricFirst: false,
  trackPoint: (p) => p.shoulder,
};
const armsLockout = (deg, weight) => C.lockout(deg, { weight, cue: 'Press all the way up until your arms are straight.' });
const almostASecond = (sec, weight) => C.controlledLowering(sec, { weight,
  ...(sec === 0.8 && { cue: 'Lower yourself under control, taking almost a second.' }) });
const pushupDepth = (deg, weight) => C.closesTo(deg, { id: 'depth', label: 'Depth', weight,
  cue: 'Lower until your elbows reach 90° or your chest nearly touches the floor.' });

/** `bodyEnd` is the joint the straight body line runs to: 'ankle', or 'knee' for knee push-ups. */
export const pushup = pattern({ depth: 90, lockout: 155, sag: 0.06, pike: 0.08, lowerSec: 0.8, bodyEnd: 'ankle' }, (o) => ({
  ...pushBase,
  movement: 'push-up',
  joints: ['shoulder', 'elbow', 'wrist', 'hip', o.bodyEnd],
  metrics: { hipOffset: M.hipOffset(o.bodyEnd) },
  checks: [pushupDepth(o.depth, 30), armsLockout(o.lockout, 15), C.noSag(o.sag, { weight: 25 }), C.noPike(o.pike, { weight: 15 }), almostASecond(o.lowerSec, 15)],
}));

export const pikePushup = pattern({ depth: 95, lockout: 155, hip: 125, lowerSec: 0.8 }, (o) => ({
  ...pushBase,
  movement: 'pike push-up',
  metrics: { hip: M.hipAngle },
  checks: [
    C.closesTo(o.depth, { id: 'depth', label: 'Depth', weight: 35, cue: 'Lower your head toward the floor until your elbows reach about 90°.' }),
    armsLockout(o.lockout, 20),
    C.metricAtMost('hip', 'max', o.hip, { id: 'hips_high', label: 'Hips high', weight: 25, cue: 'Keep your hips high in an upside-down V.' }),
    almostASecond(o.lowerSec, 20),
  ],
}));

export const benchPress = pattern({ depth: 90, lockout: 155, forearm: 25, lowerSec: 1 }, (o) => ({
  ...pushBase,
  movement: 'bench press',
  trackPoint: (p) => p.wrist,
  metrics: { forearm: M.forearmTilt },
  checks: [
    C.closesTo(o.depth, { id: 'depth', label: 'Depth', weight: 35, cue: 'Lower until your elbows are bent to at least 90°.' }),
    armsLockout(o.lockout, 25),
    C.metricAtMost('forearm', 'atPeak', o.forearm, { id: 'forearms_vertical', label: 'Forearms vertical', weight: 15, cue: 'At the bottom, keep your wrists stacked over your elbows.' }),
    C.controlledLowering(o.lowerSec, { weight: 25 }),
  ],
}));

export const overheadPress = pattern({ lockout: 155, rack: 95, tilt: 20, lowerSec: 1 }, (o) => ({
  ...pushBase,
  movement: 'overhead press',
  startsFlexed: true,
  concentricFirst: true,
  trackPoint: (p) => p.wrist,
  metrics: { torso: M.torsoTilt },
  checks: [
    armsLockout(o.lockout, 30),
    C.closesTo(o.rack, { id: 'full_range', label: 'Full range', weight: 20, cue: 'Bring the weight back down to shoulder height between reps.' }),
    C.metricAtMost('torso', 'max', o.tilt, { id: 'no_back_lean', label: 'Torso upright', weight: 25, cue: 'Squeeze your glutes and keep your ribs down; don’t lean back to press.' }),
    C.controlledLowering(o.lowerSec, { weight: 25 }),
  ],
}));

export const dip = pattern({ depth: 95, lockout: 155, swing: 20, lowerSec: 1 }, (o) => ({
  ...pushBase,
  movement: 'dip',
  metrics: { torso: M.torsoLean },
  checks: [
    C.closesTo(o.depth, { id: 'depth', label: 'Depth', weight: 35, cue: 'Lower until your elbows reach about 90°.' }),
    armsLockout(o.lockout, 25),
    C.noSwing(o.swing, { weight: 15, cue: 'Keep your body steady; don’t rock to get back up.' }),
    C.controlledLowering(o.lowerSec, { weight: 25, cue: 'Take at least one second to lower yourself.' }),
  ],
}));

// ---------- pulling ----------

const hangPullBase = {
  view: 'front',
  joints: ['shoulder', 'elbow', 'wrist'],
  ...ELBOWS,
  count: { extended: 135, flexed: 115 },
  concentricFirst: true,
  metrics: { chinOverHands: M.chinOverHands, asymmetry: M.sideGap(M.elbowAngle) },
};
const evenPull = (weight) => C.evenSides(20, { id: 'even_pull', label: 'Even pull', weight, cue: 'Pull evenly with both arms; one side is doing more of the work.' });
const chinTo = (limit, check) => C.metricAtLeast('chinOverHands', 'max', limit, check, '');

export const pullup = pattern({ hang: 155, lowerSec: 1 }, (o) => ({
  ...hangPullBase,
  movement: 'pull-up',
  trackPoint: shouldersMid,
  checks: [
    chinTo(0, { id: 'chin_over_bar', label: 'Chin over bar', weight: 35, cue: 'Pull until your chin clears the bar.' }),
    C.opensTo(o.hang, { id: 'dead_hang', label: 'Full hang', weight: 25, cue: 'Lower all the way to straight arms between reps.' }),
    evenPull(20),
    C.controlledLowering(o.lowerSec, { weight: 20, cue: 'Take at least one second to lower yourself.' }),
  ],
}));

export const pulldown = pattern({ extension: 150, lowerSec: 1 }, (o) => ({
  ...hangPullBase,
  movement: 'pulldown',
  trackPoint: wristsMid,
  checks: [
    chinTo(0, { id: 'bar_to_chin', label: 'Bar below chin', weight: 35, cue: 'Pull the bar down past your chin, toward your upper chest.' }),
    C.opensTo(o.extension, { id: 'full_extension', label: 'Full stretch', weight: 25, cue: 'Let your arms straighten fully at the top.' }),
    evenPull(20),
    C.controlledLowering(o.lowerSec, { label: 'Controlled return', weight: 20, cue: 'Take at least one second to let the bar back up.' }),
  ],
}));

const rowBase = { ...pushBase, concentricFirst: true, trackPoint: (p) => p.wrist };
const rowSqueeze = (deg, weight) => C.closesTo(deg, { id: 'full_squeeze', label: 'Full pull', weight, cue: 'Pull until your elbow passes your body.' });
const armsLong = (deg, weight) => C.opensTo(deg, { id: 'full_extension', label: 'Full stretch', weight, cue: 'Straighten your arms fully between reps.' });

export const row = pattern({ extension: 150, squeeze: 95, swing: 15, lowerSec: 0.8 }, (o) => ({
  ...rowBase,
  movement: 'row',
  metrics: { torso: M.torsoLean },
  checks: [rowSqueeze(o.squeeze, 30), armsLong(o.extension, 20), C.noSwing(o.swing, { weight: 30 }), C.controlledLowering(o.lowerSec, { weight: 20 })],
}));

export const invertedRow = pattern({ extension: 150, squeeze: 90, sag: 0.08, pike: 0.1, lowerSec: 0.8 }, (o) => ({
  ...rowBase,
  movement: 'inverted row',
  trackPoint: (p) => p.shoulder,
  metrics: { hipOffset: M.hipOffset('ankle') },
  checks: [
    C.closesTo(o.squeeze, { id: 'full_squeeze', label: 'Full pull', weight: 30, cue: 'Pull until your chest is close to the bar.' }),
    armsLong(o.extension, 20),
    C.noSag(o.sag, { weight: 20 }),
    C.noPike(o.pike, { weight: 10 }),
    C.controlledLowering(o.lowerSec, { weight: 20, cue: 'Lower yourself slowly instead of dropping.' }),
  ],
}));

// ---------- arms ----------

export const curl = pattern({ extension: 150, squeeze: 60, elbowDrift: 25, swing: 10, lowerSec: 1 }, (o) => ({
  ...ELBOW,
  movement: 'elbow curl',
  view: 'side',
  joints: ['shoulder', 'elbow', 'wrist', 'hip'],
  count: { extended: 125, flexed: 100 },
  concentricFirst: true,
  trackPoint: (p) => p.wrist,
  forward: (p) => p.wrist.x - p.elbow.x, // the forearm comes up in front of the body
  metrics: { upperArm: M.hangingArmSwing, torso: M.forwardLean },
  checks: [
    C.opensTo(o.extension, { id: 'full_extension', label: 'Full extension', weight: 20, cue: 'Straighten your arm fully at the bottom of every rep.' }),
    C.closesTo(o.squeeze, { id: 'full_squeeze', label: 'Full squeeze', weight: 20, cue: 'Curl all the way up until your forearm nearly touches your biceps.' }),
    C.staysStill('upperArm', o.elbowDrift, { id: 'elbow_pinned', label: 'Elbow pinned', weight: 20, cue: 'Keep your elbow pinned to your side; don’t let it drift forward.' }),
    C.noSwing(o.swing, { weight: 25 }),
    C.controlledLowering(o.lowerSec, { id: 'slow_lowering', weight: 15 }),
  ],
}));

/** `arm`: whether the upper arm hangs 'down' (pushdown, kickback) or points 'up' (overhead, skull crusher). */
export const elbowExtension = pattern({ startsFlexed: false, arm: 'up', lockout: 155, bend: 90, elbowDrift: 25, lowerSec: 1 }, (o) => ({
  ...ELBOW,
  movement: 'triceps extension',
  view: 'side',
  joints: ['shoulder', 'elbow', 'wrist'],
  count: { extended: 135, flexed: 115 },
  startsFlexed: o.startsFlexed,
  concentricFirst: o.startsFlexed,
  trackPoint: (p) => p.wrist,
  metrics: { upperArm: o.arm === 'up' ? M.raisedArmSwing : (p) => M.hangingArmSwing(p, { facing: 1 }) },
  checks: [
    C.lockout(o.lockout, { weight: 30, cue: 'Straighten your arms fully and squeeze your triceps.' }),
    C.closesTo(o.bend, { id: 'full_bend', label: 'Full bend', weight: 25, cue: 'Bend your elbows to at least 90° on every rep.' }),
    C.staysStill('upperArm', o.elbowDrift, { id: 'elbow_pinned', label: 'Upper arm still', weight: 25, cue: 'Keep your upper arms still; only your forearms should move.' }),
    C.controlledLowering(o.lowerSec, { weight: 20 }),
  ],
}));

// ---------- raises ----------

export const raiseBase = {
  joints: ['shoulder', 'elbow', 'wrist'],
  count: { extended: 60, flexed: 40 },
  startsFlexed: true,
  concentricFirst: true,
};
export const raiseHeight = (deg, weight, cue) => C.opensTo(deg, { id: 'raise_height', label: 'Raise height', weight, cue });
export const armsDown = (deg, weight) => C.closesTo(deg, { id: 'arms_down', label: 'Full lowering', weight, cue: 'Lower your arms all the way between reps.' });

export const lateralRaise = pattern({ height: 75, down: 30, asymmetry: 15, lowerSec: 1, heightCue: 'Raise your arms until your elbows are level with your shoulders.' }, (o) => ({
  ...raiseBase,
  ...ARMS,
  movement: 'arm raise to the side',
  view: 'front',
  trackPoint: wristsMid,
  metrics: { asymmetry: M.sideGap(M.armElevation) },
  checks: [
    raiseHeight(o.height, 35, o.heightCue),
    armsDown(o.down, 15),
    C.evenSides(o.asymmetry, { weight: 20 }),
    C.controlledLowering(o.lowerSec, { weight: 30 }),
  ],
}));

export const frontRaise = pattern({ height: 75, down: 30, swing: 10, lowerSec: 1 }, (o) => ({
  ...raiseBase,
  movement: 'arm raise to the front',
  view: 'side',
  primary: M.armElevation,
  primaryLabel: 'Arm',
  primaryJoint: 'shoulder',
  trackPoint: (p) => p.wrist,
  metrics: { torso: M.torsoLean },
  checks: [
    raiseHeight(o.height, 30, 'Raise your arms until they are level with your shoulders.'),
    armsDown(o.down, 15),
    C.noSwing(o.swing, { weight: 30 }),
    C.controlledLowering(o.lowerSec, { weight: 25 }),
  ],
}));
