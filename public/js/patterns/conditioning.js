// Movement patterns for full-body conditioning.
// See shared.js for what a pattern is made of.

import * as C from '../checks.js';
import { midpoint } from '../geometry.js';
import * as M from '../measures.js';
import { legRaiseBase, legsUp } from './core.js';
import { chestUp, controlledDescent, squatBase, squatDepth, standTall } from './lower.js';
import { ARMS, pattern } from './shared.js';
import { armsDown, raiseBase, raiseHeight } from './upper.js';

export const mountainClimber = pattern({ drive: 95, extension: 150, hipsAbove: 0.15 }, (o) => ({
  ...legRaiseBase,
  movement: 'mountain climber',
  metrics: { hipsHigh: M.heightAbove('hip', 'shoulder') },
  checks: [
    legsUp(o.drive, 40, 'Drive your knee further toward your chest.'),
    C.opensTo(o.extension, { id: 'full_extension', label: 'Leg extended', weight: 25, cue: 'Step your foot all the way back each time.' }),
    C.metricAtMost('hipsHigh', 'max', o.hipsAbove, { id: 'hips_low', label: 'Hips low', weight: 35, cue: 'Keep your hips level with your shoulders; don’t pike up.' }, ''),
  ],
}));

export const highKnees = pattern({ drive: 105, extension: 155, tilt: 20 }, (o) => ({
  ...legRaiseBase,
  movement: 'high knees',
  metrics: { torso: M.torsoTilt },
  checks: [
    legsUp(o.drive, 50, 'Drive your knee up to hip height.'),
    C.opensTo(o.extension, { id: 'full_extension', label: 'Leg extended', weight: 20, cue: 'Straighten your leg under you between knee drives.' }),
    C.metricAtMost('torso', 'max', o.tilt, { id: 'torso_upright', label: 'Torso upright', weight: 30, cue: 'Stay tall; don’t lean back to lift your knees.' }),
  ],
}));

export const thruster = pattern({ depth: 95, lockout: 160, press: 155, lean: 45, lowerSec: 0.8 }, (o) => ({
  ...squatBase,
  movement: 'front squat into overhead press',
  // The press finishes after the legs have locked out, and so after the counted squat.
  followThrough: { elbow: M.elbowAngle },
  checks: [
    squatDepth(o.depth, 25),
    standTall(o.lockout, 15),
    chestUp(o.lean, 20),
    C.metricAtLeast('elbow', 'max', o.press, { id: 'press_lockout', label: 'Press lockout', weight: 25, cue: 'Press the weight all the way up until your arms are straight.' }),
    controlledDescent(o.lowerSec, 15),
  ],
}));

export const jumpSquat = pattern({ depth: 105, extension: 160, jump: 0.04 }, (o) => ({
  ...squatBase,
  movement: 'jump squat',
  joints: ['hip', 'knee', 'ankle', 'toe'],
  count: { extended: 145, flexed: 115 }, // low enough that a normal soft landing isn't a rep
  metrics: { hipBelowKnee: M.hipBelowKnee },
  followThrough: { toeHeight: M.toeHeight },
  checks: [
    squatDepth(o.depth, 35),
    C.lockout(o.extension, { id: 'full_extension', label: 'Full extension', weight: 30, cue: 'Drive all the way through until your legs are straight.' }),
    C.metricAtLeast('toeHeight', 'range', o.jump, { id: 'leaves_floor', label: 'Feet leave the floor', weight: 35, cue: 'Jump: push the floor away until your feet leave it.' }, ''),
  ],
}));

export const burpee = pattern({ horizontal: 72, tall: 15, reach: 1.7 }, (o) => ({
  movement: 'burpee',
  view: 'side',
  joints: ['shoulder', 'hip', 'ankle'],
  primary: M.torsoTilt,
  primaryLabel: 'Torso lean',
  primaryJoint: 'hip',
  count: { extended: 60, flexed: 30 },
  startsFlexed: true,
  concentricFirst: false,
  trackPoint: (p) => p.shoulder,
  metrics: { footReach: M.footReach },
  checks: [
    C.metricAtLeast('footReach', 'max', o.reach, { id: 'full_plank', label: 'Full plank', weight: 40, cue: 'Kick your feet all the way back into a long plank.' }, ''),
    C.opensTo(o.horizontal, { id: 'chest_down', label: 'Chest down', weight: 30, cue: 'Bring your chest down toward the floor.' }),
    C.closesTo(o.tall, { id: 'stand_tall', label: 'Stand tall', weight: 30, cue: 'Stand all the way up before the next rep.' }),
  ],
}));

export const jumpingJack = pattern({ overhead: 140, down: 40, asymmetry: 25, stance: 1.6 }, (o) => ({
  ...raiseBase,
  ...ARMS,
  movement: 'jumping jack',
  view: 'front',
  joints: ['shoulder', 'elbow', 'ankle'],
  count: { extended: 110, flexed: 60 },
  trackPoint: (p) => midpoint(p.L.elbow, p.R.elbow),
  metrics: { asymmetry: M.sideGap(M.armElevation), stance: M.spread('ankle', 'shoulder') },
  checks: [
    raiseHeight(o.overhead, 35, 'Take your arms all the way overhead.'),
    armsDown(o.down, 15),
    C.metricAtLeast('stance', 'max', o.stance, { id: 'legs_wide', label: 'Legs wide', weight: 35, cue: 'Jump your feet out wider than your shoulders.' }, ''),
    C.evenSides(o.asymmetry, { weight: 15 }),
  ],
}));
