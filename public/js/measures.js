// What can be measured on one tracked body: angles and positions built from named
// joints. Every measure takes one body side ({ shoulder, elbow, … } in pixels; from the
// side, `far` holds the other one) and
// returns NaN when a joint it needs isn't visible, so checks built on joints an
// exercise doesn't strictly need (say, the ankle behind a barbell plate) turn into
// "not measured" instead of losing the frame.

import { angleFromVertical, distance, jointAngle, midpoint } from './geometry.js';

/** A landmark the pose model is less sure of than this counts as not visible. */
export const MIN_VISIBILITY = 0.5;

const RAD_TO_DEG = 180 / Math.PI;

export const isVisible = (point) => Boolean(point) && point.v >= MIN_VISIBILITY;

/** Make a one-side measure from the joints it needs and a function of those points. */
const measure = (joints, fn) => (side, ...rest) => {
  const points = joints.map((j) => side[j]);
  return points.every(isVisible) ? fn(...points, ...rest) : NaN;
};

// ---------- joint angles (0–180°, 180 = straight) ----------
export const elbowAngle = measure(['shoulder', 'elbow', 'wrist'], jointAngle);
export const hipAngle = measure(['shoulder', 'hip', 'knee'], jointAngle);
export const kneeAngle = measure(['hip', 'knee', 'ankle'], jointAngle);
export const ankleAngle = measure(['knee', 'ankle', 'toe'], jointAngle);

/** The less open of hip and knee: high only while both are straight at once. */
export const hipAndKneeOpen = (side) => Math.min(hipAngle(side), kneeAngle(side));
/** Elbow angle while the hand is above the shoulder; 0 while it is lower. */
export const overheadReach = measure(['shoulder', 'elbow', 'wrist'], (shoulder, elbow, wrist) =>
  (wrist.y < shoulder.y ? jointAngle(shoulder, elbow, wrist) : 0));

// ---------- segments against gravity ----------
/** Torso away from upright, signed: positive toward screen-right. */
export const torsoLean = measure(['hip', 'shoulder'], angleFromVertical);
/** Torso away from upright in either direction: 0 = upright, 90 = horizontal. */
export const torsoTilt = (side) => Math.abs(torsoLean(side));
/** Lean toward the way the lifter faces: positive = leaning forward. */
export const forwardLean = (side, { facing }) => facing * torsoLean(side);
/** Upper arm swing for an arm that hangs down: 0 = straight down, positive = elbow toward the front. */
export const hangingArmSwing = measure(['elbow', 'shoulder'], (elbow, shoulder, { facing }) => -(facing * angleFromVertical(elbow, shoulder)));
/** Upper arm swing for an arm held up: 0 = straight up. */
export const raisedArmSwing = measure(['shoulder', 'elbow'], angleFromVertical);
/** Upper arm off plumb, whichever way: 0 = elbow straight below (or above) the shoulder, 90 = level. */
export const upperArmOffPlumb = measure(['shoulder', 'elbow'], (shoulder, elbow) => {
  const tilt = Math.abs(angleFromVertical(shoulder, elbow));
  return Math.min(tilt, 180 - tilt);
});
/** Forearm off plumb: 0 = wrist straight above the elbow. */
export const forearmTilt = measure(['elbow', 'wrist'], (elbow, wrist) => Math.abs(angleFromVertical(elbow, wrist)));
/** How high the upper arm is raised: 0 = hanging down, 90 = level with the shoulder, 180 = overhead. */
export const armElevation = measure(['shoulder', 'elbow'], (shoulder, elbow) => 180 - Math.abs(angleFromVertical(shoulder, elbow)));
/** Hang swing: how far hip and hands are from being in one vertical line. */
export const hangTilt = measure(['hip', 'wrist'], (hip, wrist) => Math.abs(angleFromVertical(hip, wrist)));

/** Angle of from→to above the horizontal: 90 = straight up, 0 = level, negative = pointing down. */
const elevation = (from, to) => Math.atan2(from.y - to.y, Math.abs(to.x - from.x)) * RAD_TO_DEG;
export const legLift = measure(['hip', 'ankle'], elevation);
/** Thigh slope: 0 = level, positive = hip higher than the knee. */
export const thighSlope = measure(['knee', 'hip'], elevation);
/**
 * Torso raised from lying: 0 = flat on the floor, 90 = sitting upright, above 90 =
 * folded over the legs. Measured from the direction away from the knees, so it
 * works lying on the back or the front and keeps rising past upright.
 */
export const torsoLift = measure(['shoulder', 'hip', 'knee'], (shoulder, hip, knee) =>
  jointAngle(shoulder, hip, { x: hip.x - (Math.sign(knee.x - hip.x) || 1), y: hip.y }));

// ---------- positions, as a fraction of a body length ----------
/** Signed distance of point p from line a→b, as a fraction of |ab|. Positive = below the line on screen. */
function offsetFromLine(p, a, b) {
  const len = distance(a, b);
  if (len === 0) return NaN;
  const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  // Make the sign independent of which way the person faces.
  return (b.x >= a.x ? cross : -cross) / (len * len);
}
/** Hip off the straight line from shoulder to `end`: > 0 = sagging below it, < 0 = piked up. */
export const hipOffset = (end) => measure(['hip', 'shoulder', end], offsetFromLine);
/** > 0 when the hip is below the knee, as a fraction of thigh length. */
export const hipBelowKnee = measure(['hip', 'knee'], (hip, knee) => (hip.y - knee.y) / (distance(hip, knee) || NaN));
/** How far `upper` is above `lower`, as a fraction of torso length. */
export const heightAbove = (upper, lower) =>
  measure([upper, lower, 'shoulder', 'hip'], (u, l, shoulder, hip) => (l.y - u.y) / (distance(shoulder, hip) || NaN));
/** Sideways distance from shoulder to ankle in torso lengths: ~0 standing, ~2.5 in a full plank. */
export const footReach = measure(['shoulder', 'ankle', 'hip'], (shoulder, ankle, hip) =>
  Math.abs(shoulder.x - ankle.x) / (distance(shoulder, hip) || NaN));
/** Toe height in body heights, from an arbitrary zero: only its change means anything. */
export const toeHeight = measure(['toe'], (toe, { heightPerPx }) => (heightPerPx ? -toe.y * heightPerPx : NaN));
/** Toe position along the floor in body heights, from an arbitrary zero: only its change means anything. */
export const toeAdvance = measure(['toe'], (toe, { heightPerPx }) => (heightPerPx ? toe.x * heightPerPx : NaN));
/** A measure taken only while the torso leans no more than `deg` from upright. */
export const whenUpright = (deg) => (fn) => (side, context) => (torsoTilt(side) <= deg ? fn(side, context) : NaN);

// ---------- both legs from the side (`far` is the leg away from the camera) ----------
/** A knee this open is a straight leg, whatever the other one does. */
const STRAIGHT_KNEE_DEG = 150;
/** The larger knee angle of the two legs. The far leg is often hidden as the legs pass; a straight near leg then settles it. */
const straighterOf = (angle) => (side) => {
  const near = angle(side);
  const far = angle(side.far);
  return Number.isFinite(far) || !(near >= STRAIGHT_KNEE_DEG) ? Math.max(near, far) : near;
};
/** Angle of the straighter knee, whichever leg it is on. */
export const straighterKnee = straighterOf(kneeAngle);
/** A hip within this many shin lengths of straight above the ankle is standing on that leg. */
const STANDING_OFFSET = 0.5;
const kneeIfStoodOn = measure(['hip', 'knee', 'ankle'], (hip, knee, ankle) =>
  (Math.abs(hip.x - ankle.x) <= STANDING_OFFSET * distance(knee, ankle) ? jointAngle(hip, knee, ankle) : 0));
/** Knee angle of the leg being stood on, not one reaching out for the next step; NaN between steps. */
export const standingKnee = (side) => straighterOf(kneeIfStoodOn)(side) || NaN;
const aboveToe = measure(['knee', 'ankle', 'toe'], (knee, ankle, toe) => (toe.y - knee.y) / (distance(knee, ankle) || NaN));
/**
 * Height of the lower knee above its own toes, in shin lengths: ~1 standing, ~0.1
 * kneeling. Its own toes, because the two feet are at different depths and so not level on screen.
 */
export const lowerKneeHeight = (side) => {
  if (![side.knee, side.far.knee].every(isVisible)) return NaN;
  return aboveToe(side.knee.y > side.far.knee.y ? side : side.far);
};
/** How far one foot is ahead of the other, in torso lengths. */
export const footStagger = (side) =>
  ([side.ankle, side.far.ankle, side.shoulder, side.hip].every(isVisible)
    ? Math.abs(side.ankle.x - side.far.ankle.x) / (distance(side.shoulder, side.hip) || NaN) : NaN);

// ---------- both sides together (front view: { L, R }) ----------
export const bothSides = (fn) => (pose) => (fn(pose.L) + fn(pose.R)) / 2;
export const sideGap = (fn) => (pose) => Math.abs(fn(pose.L) - fn(pose.R));
/** The less bent (or less raised) of the two sides. */
export const lowerOfSides = (fn) => (pose) => Math.min(fn(pose.L), fn(pose.R));
/** The body's midline as if it were one side: each joint halfway between left and right. */
export const midline = (fn) => (pose) =>
  fn(Object.fromEntries(Object.keys(pose.L).map((j) => {
    const [l, r] = [pose.L[j], pose.R[j]];
    return [j, l && r ? { ...midpoint(l, r), v: Math.min(l.v, r.v) } : null];
  })));
/** The side whose shoulder is nearer the floor, e.g. the supporting arm in a side plank. */
export const supportingSide = (fn) => (pose) => fn(pose.L.shoulder.y > pose.R.shoulder.y ? pose.L : pose.R);

/** Left and right joints' horizontal separation, compared with another pair's. */
export const spread = (joint, reference) => (pose) => {
  const points = [pose.L[joint], pose.R[joint], pose.L[reference], pose.R[reference]];
  return points.every(isVisible) ? Math.abs(points[0].x - points[1].x) / (Math.abs(points[2].x - points[3].x) || NaN) : NaN;
};
/** Angle between the two legs, each taken hip to ankle: 0 = legs together. */
export const legSpread = ({ L, R }) => {
  if (![L.hip, L.ankle, R.hip, R.ankle].every(isVisible)) return NaN;
  const vector = ({ hip, ankle }) => ({ x: ankle.x - hip.x, y: ankle.y - hip.y });
  return jointAngle(vector(L), { x: 0, y: 0 }, vector(R));
};
/** > 0 when the head is above the hands, as a fraction of shoulder width; NaN when the head isn't visible. */
export const chinOverHands = ({ L, R, head }) =>
  (head ? (midpoint(L.wrist, R.wrist).y - head.y) / (distance(L.shoulder, R.shoulder) || NaN) : NaN);
