// Movement patterns for the trunk: sit-ups, leg raises and mat work.
// See shared.js for what a pattern is made of.

import * as C from '../checks.js';
import * as M from '../measures.js';
import { HIP, TORSO, pattern } from './shared.js';

const backFlat = (deg, weight) => C.closesTo(deg, { id: 'full_return', label: 'Full lowering', weight, cue: 'Lower your shoulders all the way to the floor between reps.' });

const trunkBase = {
  ...TORSO,
  view: 'side',
  joints: ['shoulder', 'hip', 'knee'],
  count: { extended: 45, flexed: 25 },
  startsFlexed: true,
  concentricFirst: true,
  trackPoint: (p) => p.shoulder,
};

/** Lying down, the torso lifts off the floor: crunch, sit-up, swan. */
export const trunkRaise = pattern({ height: 70, flat: 18, lowerSec: 1, count: trunkBase.count, heightCue: 'Come all the way up until your chest is near your thighs.' }, (o) => ({
  ...trunkBase,
  movement: 'torso raise from the floor',
  count: o.count,
  metrics: {},
  checks: [
    C.opensTo(o.height, { id: 'raise_height', label: 'Raise height', weight: 45, cue: o.heightCue }),
    backFlat(o.flat, 25),
    C.controlledLowering(o.lowerSec, { weight: 30, cue: 'Lower slowly; don’t drop back to the floor.' }),
  ],
}));

const legsLong = (deg, weight) => C.kneesStraight(deg, { weight });

export const rollUp = pattern({ height: 95, flat: 18, knee: 145, lowerSec: 1.5 }, (o) => ({
  ...trunkBase,
  movement: 'roll-up from lying to sitting with straight legs',
  metrics: { knee: M.kneeAngle },
  checks: [
    C.opensTo(o.height, { id: 'raise_height', label: 'Full roll-up', weight: 35, cue: 'Roll up past sitting and reach toward your toes.' }),
    backFlat(o.flat, 20),
    legsLong(o.knee, 20),
    C.controlledLowering(o.lowerSec, { weight: 25, cue: 'Roll down slowly instead of dropping.' }),
  ],
}));

export const legRaiseBase = {
  ...HIP,
  view: 'side',
  joints: ['shoulder', 'hip', 'knee'],
  count: { extended: 145, flexed: 125 },
  concentricFirst: true,
  trackPoint: (p) => p.knee,
};
export const legsUp = (deg, weight, cue) => C.closesTo(deg, { id: 'raise_height', label: 'Raise height', weight, cue });
const legsDown = (deg, weight) => C.opensTo(deg, { id: 'full_lowering', label: 'Full lowering', weight, cue: 'Lower your legs all the way before the next rep.' });

export const legRaise = pattern({ height: 105, down: 155, knee: 145, lowerSec: 1 }, (o) => ({
  ...legRaiseBase,
  movement: 'lying leg raise',
  metrics: { knee: M.kneeAngle },
  checks: [
    legsUp(o.height, 35, 'Raise your legs until they point close to straight up.'),
    legsDown(o.down, 20),
    legsLong(o.knee, 20),
    C.controlledLowering(o.lowerSec, { weight: 25, cue: 'Lower your legs slowly; don’t let them drop.' }),
  ],
}));

export const hangingRaise = pattern({ height: 100, down: 155, swing: 25, lowerSec: 0.8, straightLegs: true, heightCue: 'Raise your legs until they are level with your hips.' }, (o) => ({
  ...legRaiseBase,
  movement: 'hanging leg or knee raise',
  metrics: { torso: M.torsoLean, knee: M.kneeAngle },
  checks: [
    legsUp(o.height, 35, o.heightCue),
    legsDown(o.down, 20),
    C.noSwing(o.swing, { weight: o.straightLegs ? 15 : 25, cue: 'Start each rep from a still hang; don’t swing.' }),
    ...(o.straightLegs ? [legsLong(140, 10)] : []),
    C.controlledLowering(o.lowerSec, { weight: 20, cue: 'Lower your legs slowly; don’t let them drop.' }),
  ],
}));

/** Torso and legs lift together: V-up, teaser. */
export const vUp = pattern({ fold: 95, open: 155, torso: 35, knee: 145, lowerSec: 0.8 }, (o) => ({
  ...legRaiseBase,
  movement: 'V-up',
  metrics: { knee: M.kneeAngle, torsoLift: M.torsoLift },
  checks: [
    C.closesTo(o.fold, { id: 'full_fold', label: 'Full fold', weight: 30, cue: 'Bring your chest and legs closer together at the top.' }),
    C.metricAtLeast('torsoLift', 'max', o.torso, { id: 'chest_lifted', label: 'Chest lifted', weight: 20, cue: 'Lift your chest as well as your legs.' }),
    C.opensTo(o.open, { id: 'full_lowering', label: 'Full lowering', weight: 15, cue: 'Open out long between reps.' }),
    legsLong(o.knee, 15),
    C.controlledLowering(o.lowerSec, { weight: 20, cue: 'Lower slowly; don’t drop your legs or back.' }),
  ],
}));

/** Lying with the shoulders lifted, one or both legs draw in and reach out. */
export const matLegs = pattern({ height: 80, reach: 125, chest: 12, straightLegs: false, heightCue: 'Draw your knee closer to your chest.' }, (o) => ({
  ...legRaiseBase,
  movement: 'mat leg work with the shoulders lifted',
  count: { extended: 118, flexed: 95 },
  metrics: { knee: M.kneeAngle, torsoLift: M.torsoLift },
  checks: [
    legsUp(o.height, 30, o.heightCue),
    C.opensTo(o.reach, { id: 'full_reach', label: 'Full reach', weight: 20, cue: 'Reach your leg out long and low.' }),
    o.straightLegs ? legsLong(145, 25) : C.metricAtLeast('knee', 'max', 155, { id: 'leg_straightens', label: 'Leg straightens', weight: 25, cue: 'Straighten your leg fully as it reaches away.' }),
    C.metricAtLeast('torsoLift', 'min', o.chest, { id: 'chest_lifted', label: 'Shoulders lifted', weight: 25, cue: 'Keep your head and shoulders curled off the mat throughout.' }),
  ],
}));
