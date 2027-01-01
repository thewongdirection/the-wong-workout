// What every movement pattern builds on. Patterns for exercises graded rep by rep are
// in lower.js, upper.js, core.js, conditioning.js and hyrox.js; timed holds are in holds.js.
// An exercise in catalogue.js names a pattern and, where it differs, overrides some
// of its options.
//
// A pattern is { defaults, build(options) }; build returns:
//   movement       what the lifter does, for the coach prompt
//   view           'side' (the body side facing the camera) or 'front' (both sides)
//   joints         joints that must be visible in a frame; highlighted on the video
//   primary        the angle that defines a rep, with its label and the joint it sits on
//   count          thresholds on that angle that decide what counts as a rep
//   startsFlexed   false: a rep goes open → closed → open (squat, curl);
//                  true: closed → open → closed (overhead press, raise, deadlift)
//   concentricFirst  whether the first half of the rep is the lifting half
//   trackPoint     the point whose height gives travel and speed
//   forward        optional: > 0 when the lifter faces screen-right
//   metrics        other per-frame measurements, called as fn(pose, context)
//   followThrough  optional: metrics that happen just after the counted part of a
//                  rep (jumping, pressing overhead), taken from its turning point
//                  to the next rep's
//   followPastDip  optional: after the last rep, keep following through a dip that isn't
//                  deep enough to be another rep
//   quick          optional: short extremes matter, so at low frame rates smooth less
//   checks         the strict standards; weights sum to 100
//
// Both `count` thresholds sit well short of the matching standard, so short reps
// are still counted one by one and then fail that check, instead of merging into
// one long rep or vanishing.

import { midpoint } from '../geometry.js';
import * as M from '../measures.js';

export const pattern = (defaults, build) => ({ defaults, build });

// ---------- primary angles ----------
export const KNEE = { primary: M.kneeAngle, primaryLabel: 'Knee', primaryJoint: 'knee' };
export const HIP = { primary: M.hipAngle, primaryLabel: 'Hip', primaryJoint: 'hip' };
export const ELBOW = { primary: M.elbowAngle, primaryLabel: 'Elbow', primaryJoint: 'elbow' };
export const ELBOWS = { primary: M.bothSides(M.elbowAngle), primaryLabel: 'Elbows', primaryJoint: 'elbow' };
export const ARMS = { primary: M.bothSides(M.armElevation), primaryLabel: 'Arms', primaryJoint: 'shoulder' };
export const TORSO = { primary: M.torsoLift, primaryLabel: 'Torso', primaryJoint: 'hip' };

export const kneeOverFoot = (p) => p.knee.x - p.ankle.x;
export const shouldersMid = (p) => midpoint(p.L.shoulder, p.R.shoulder);
export const wristsMid = (p) => midpoint(p.L.wrist, p.R.wrist);
