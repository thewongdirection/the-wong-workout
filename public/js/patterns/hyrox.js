// Movement patterns for Hyrox stations, graded against the race's movement rules
// (singles rulebook, season 2025/26) as far as one camera can see them. What it can't
// see is said in catalogue.js, under `notJudged`. None has a tempo check: these are raced,
// which is also why all are `quick`.
// See shared.js for what a pattern is made of.

import * as C from '../checks.js';
import * as M from '../measures.js';
import { chestUp, squatBase, standTall, uprightTorso } from './lower.js';
import { pattern } from './shared.js';

export const wallBall = pattern({ hipBelowKnee: -0.05, lockout: 160, hips: 150, lean: 45, reach: 145 }, (o) => ({
  ...squatBase,
  quick: true,
  movement: 'wall ball: a squat into an overhead throw at a target',
  metrics: { ...squatBase.metrics, tall: M.hipAndKneeOpen },
  // The throw finishes after the legs have locked out, and so after the counted squat.
  followThrough: { reach: M.overheadReach },
  checks: [
    // The rule is hips lower than knees; the small allowance is for tracking error.
    // By hip height alone: a deep knee bend with the hips still above the knees is a no-rep.
    C.metricAtLeast('hipBelowKnee', 'max', o.hipBelowKnee, { id: 'depth', label: 'Hips below knees', weight: 30, cue: 'Sit lower, until your hips drop below your knees.' }, ''),
    standTall(o.lockout, 15),
    C.metricAtLeast('tall', 'max', o.hips, { id: 'hips_open', label: 'Hips open', weight: 15, cue: 'Stand up straight between squats, with your hips fully open.' }),
    chestUp(o.lean, 15),
    C.metricAtLeast('reach', 'max', o.reach, { id: 'throw_reach', label: 'Full throw', weight: 25, cue: 'Finish the throw with your arms long above your head.' }),
  ],
}));

/**
 * Lunges that travel and change legs. The straighter of the two knees only bends at
 * the bottom of a lunge and opens whenever one leg is stood on, so every lunge is one
 * rep, whichever leg leads and whether or not the feet meet in between.
 */
export const walkingLunge = pattern({ kneeHeight: 0.25, lockout: 155, lean: 30 }, (o) => ({
  ...squatBase,
  quick: true,
  movement: 'walking lunge carrying a load on the shoulders; every lunge is one rep, whichever leg leads',
  joints: ['hip', 'knee', 'ankle'], // the load can hide the shoulder
  primary: M.straighterKnee,
  primaryLabel: 'Straighter knee',
  metrics: { torso: M.torsoTilt, kneeHeight: M.lowerKneeHeight, standingKnee: M.standingKnee },
  checks: [
    C.metricAtMost('kneeHeight', 'min', o.kneeHeight, { id: 'back_knee_down', label: 'Back knee down', weight: 45, cue: 'Lower until your back knee touches the floor.' }, ''),
    // Not the counted angle: the leg reaching for the next step is straight even in a crouch.
    C.metricAtLeast('standingKnee', 'max', o.lockout, { id: 'stand_tall', label: 'Stand tall', weight: 35, cue: 'Stand all the way up on your front leg before the next lunge.' }),
    uprightTorso(o.lean, 20),
  ],
}));

/** Leaning no further than this, the lifter is on their feet with their hands off the floor. */
const ON_FEET_DEG = 55;
const onFeet = M.whenUpright(ON_FEET_DEG);

export const burpeeBroadJump = pattern({ chestHeight: 0.35, jump: 0.3, stagger: 0.5 }, (o) => ({
  quick: true,
  movement: 'burpee, then a two-footed jump forward',
  view: 'side',
  joints: ['shoulder', 'hip', 'ankle'],
  primary: M.torsoTilt,
  primaryLabel: 'Torso lean',
  primaryJoint: 'hip',
  // Jumpers stay crouched, so standing tall isn't needed for a rep, but landing in a deep crouch must not count as one.
  count: { extended: 72, flexed: 45 },
  startsFlexed: true,
  concentricFirst: false,
  trackPoint: (p) => p.shoulder,
  metrics: { chestHeight: M.heightAbove('shoulder', 'toe') },
  followPastDip: true, // the crouch before take-off
  followThrough: { advance: onFeet(M.toeAdvance), stagger: onFeet(M.footStagger) },
  checks: [
    C.metricAtMost('chestHeight', 'min', o.chestHeight, { id: 'chest_down', label: 'Chest down', weight: 45, cue: 'Lower all the way, until your chest is on the floor.' }, ''),
    C.metricAtLeast('advance', 'range', o.jump, { id: 'jump_forward', label: 'Jump forward', weight: 30, cue: 'Jump forward off both feet after every burpee.' }, ''),
    C.metricAtMost('stagger', 'max', o.stagger, { id: 'feet_level', label: 'Feet level', weight: 25, cue: 'Take off and land with your feet side by side; don’t step.' }, ''),
  ],
}));
