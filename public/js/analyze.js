// Turns per-frame pose landmarks into reps, per-rep checks and a session score
// (timed holds are graded in holds.js from the same tracked poses).
// Pure: no DOM, no MediaPipe — just numbers in, numbers out.

import { distance, maxOf, mean, midpoint, minOf, percentile, round, smooth } from './geometry.js';
import { getExercise, LM, sideIndices } from './exercises.js';
import { analyzeHold } from './holds.js';
import { isVisible } from './measures.js';

/** A rep boundary is where movement starts: within this many degrees of the local extreme. */
const ONSET_TOLERANCE_DEG = 3;
/** Frames averaged on each side of every measurement. */
const SMOOTHING_RADIUS = 2;
/** What that comes to at 30 frames a second. */
const QUICK_SMOOTHING_SEC = SMOOTHING_RADIUS / 30;
/** Body length for distance scaling: this percentile of the per-frame lengths, so a few glitched frames can't skew it. */
const SCALE_PERCENTILE = 0.9;
/** Standard body proportions as a fraction of standing height (Drillis & Contini). */
const SHOULDER_TO_ANKLE_FRACTION = 0.779;
const SHOULDER_TO_HIP_FRACTION = 0.288;
/** No tracked joint moves faster, or higher in one rep, than this: anything more is a landmark jumping to the wrong place. */
const MAX_SPEED_CM_S = 1000;
const MAX_TRAVEL_CM = 300;

const toPixel = (lm, width, height) => ({ x: lm.x * width, y: lm.y * height, v: lm.visibility ?? 1 });

const visibleEnough = (points) => points.every(isVisible);

/** Frames to smooth over on each side for a quick exercise: the usual number at 30 frames a second, fewer at low rates. */
function quickRadius(times) {
  const frameSec = (times.at(-1) - times[0]) / (times.length - 1);
  return frameSec > 0 ? Math.min(SMOOTHING_RADIUS, Math.max(1, Math.round(QUICK_SMOOTHING_SEC / frameSec))) : SMOOTHING_RADIUS;
}

/** Pick the body side facing the camera: the one whose key joints are most visible. */
export function chooseSide(frames, joints) {
  const score = (side) => {
    const idx = sideIndices(side);
    return mean(frames.flatMap((f) => (f.landmarks ? joints.map((j) => f.landmarks[idx[j]]?.visibility ?? 0) : [])));
  };
  const left = score('left');
  const right = score('right');
  return (Number.isFinite(right) && right > left) || !Number.isFinite(left) ? 'right' : 'left';
}

/** Top of the head: the nose, or the midpoint of the ears (e.g. filmed from behind); null if neither is visible. */
function headPoint(at) {
  const nose = at(LM.nose);
  if (visibleEnough([nose])) return nose;
  const ears = [at(LM.leftEar), at(LM.rightEar)];
  return visibleEnough(ears) ? { ...midpoint(...ears), v: Math.min(ears[0].v, ears[1].v) } : null;
}

/**
 * Named pixel points for one frame, or null if the joints this exercise needs
 * aren't visible. A side view gives the body side nearest the camera ({ shoulder,
 * elbow, … }) with the other one as `far`, which may be hidden; a front view gives
 * both ({ L, R }), and then both must be visible. The head is optional: `head` is null when it can't be seen.
 */
export function posePoints(landmarks, exercise, side, width, height) {
  if (!landmarks) return null;
  const at = (i) => (landmarks[i] ? toPixel(landmarks[i], width, height) : null);
  const pick = (s) => Object.fromEntries(Object.entries(sideIndices(s)).map(([j, i]) => [j, at(i)]));

  const p = exercise.bilateral ? { L: pick('left'), R: pick('right') } : { ...pick(side), far: pick(side === 'left' ? 'right' : 'left') };
  const needed = exercise.bilateral ? exercise.joints.flatMap((j) => [p.L[j], p.R[j]]) : exercise.joints.map((j) => p[j]);
  if (!visibleEnough(needed)) return null;
  p.head = headPoint(at);
  return p;
}

/** +1 if the lifter faces screen-right, −1 if screen-left, from the exercise's `forward` direction. */
export function estimateFacing(poses, exercise) {
  if (!exercise.forward) return 1;
  return mean(poses.map((p) => (p ? exercise.forward(p) : NaN))) < 0 ? -1 : 1;
}

/**
 * Find complete reps in an angle series using hysteresis: a rep must go from
 * extended (≥ extended°) to flexed (≤ flexed°) and back to extended.
 * Returns, per rep, `down`: the last extended frame before it, `peak`: the
 * most-flexed frame, and `up`: the frame where it was extended again.
 */
export function findReps(series, { extended, flexed }) {
  const reps = [];
  let state = 'waiting'; // waiting → extended → flexed → (extended again = 1 rep)
  let lastExtended = -1;
  let rep = null;
  series.forEach((v, i) => {
    if (!Number.isFinite(v)) return;
    if (state === 'flexed') {
      if (v < series[rep.peak]) rep.peak = i;
      if (v >= extended) {
        reps.push({ ...rep, up: i });
        state = 'extended';
        lastExtended = i;
      }
    } else if (v >= extended) {
      state = 'extended';
      lastExtended = i;
    } else if (state === 'extended' && v <= flexed) {
      state = 'flexed';
      rep = { down: lastExtended, peak: i };
    }
  });
  return reps;
}

/** Last index of the run of extended (or untracked) frames that contains i, walking in direction step. */
function extendedRunEdge(series, i, step, extended) {
  while (i + step >= 0 && i + step < series.length && !(series[i + step] < extended)) i += step;
  return i;
}

/**
 * Expand each rep into a {start, peak, end} window bounded by movement onset/finish.
 * A rep starts where the angle leaves its top and ends where it gets back to it.
 * The search stays between neighbouring reps' peaks and, before the first and
 * after the last rep, inside the run of extended frames around the rep's own
 * crossings, so setup and racking aren't absorbed. The top is the lower of the
 * two sides' highest angles: a higher extension on one side (picking the weight
 * up, slowly relaxing after the set) doesn't stretch the rep to reach it.
 */
export function repWindows(series, reps, { extended }) {
  return reps.map(({ down, peak, up }, k) => {
    const lo = k > 0 ? reps[k - 1].peak : extendedRunEdge(series, down, -1, extended);
    const hi = k < reps.length - 1 ? reps[k + 1].peak : extendedRunEdge(series, up, 1, extended);
    const top = Math.min(maxOf(series.slice(lo, peak + 1)), maxOf(series.slice(peak, hi + 1))) - ONSET_TOLERANCE_DEG;
    let start = peak;
    while (start > lo && !(series[start] >= top)) start--;
    let end = peak;
    while (end < hi && !(series[end] >= top)) end++;
    return { start, peak, end };
  });
}

function windowStats(series, { start, peak, end }) {
  const slice = series.slice(start, end + 1);
  const min = minOf(slice);
  const max = maxOf(slice);
  return { min, max, range: max - min, atPeak: series[peak] };
}

/** From each rep's turning point to the next rep's (after the last rep, until the angle falls below `lowest`). */
function followThroughWindows(series, windows, lowest) {
  return windows.map(({ peak, end }, k) => ({ start: peak, peak, end: windows[k + 1]?.peak ?? extendedRunEdge(series, end, 1, lowest) }));
}

/**
 * The angle series and thresholds as findReps expects them: starting extended.
 * An exercise that starts flexed (overhead press, raise, deadlift) is the same
 * cycle seen in the mirror, so its angles are measured down from 180° instead.
 */
function countable(exercise, primary) {
  const { extended, flexed } = exercise.count;
  if (!exercise.startsFlexed) return { series: primary, thresholds: exercise.count, toAngles: (rest, turn) => ({ minPrimary: turn, maxPrimary: rest }) };
  return {
    series: primary.map((v) => 180 - v),
    thresholds: { extended: 180 - flexed, flexed: 180 - extended },
    toAngles: (rest, turn) => ({ minPrimary: 180 - rest, maxPrimary: 180 - turn }),
  };
}

/**
 * Centimetres per pixel, from the user's height and how long a body chain
 * (shoulder–hip–knee–ankle, else shoulder–hip) looks when most stretched out.
 * A high percentile rather than the maximum, so one glitched landmark can't halve every distance.
 */
export function estimateScale(poses, heightCm, exercise) {
  if (!Number.isFinite(heightCm) || heightCm <= 0) return null;
  const sides = exercise.bilateral ? ['L', 'R'] : [null];
  const chain = (p, keys) => keys.slice(1).reduce((sum, k, i) => sum + distance(p[keys[i]], p[k]), 0);
  const longest = (keys) =>
    percentile(
      poses.flatMap((pose) =>
        pose ? sides.map((s) => {
          const p = s ? pose[s] : pose;
          return keys.every((k) => isVisible(p[k])) ? chain(p, keys) : NaN;
        }) : [],
      ),
      SCALE_PERCENTILE,
    );
  const full = longest(['shoulder', 'hip', 'knee', 'ankle']);
  if (Number.isFinite(full) && full > 0) return (heightCm * SHOULDER_TO_ANKLE_FRACTION) / full;
  const torso = longest(['shoulder', 'hip']);
  if (Number.isFinite(torso) && torso > 0) return (heightCm * SHOULDER_TO_HIP_FRACTION) / torso;
  return null;
}

function trackStats(trackY, times, win, cmPerPx) {
  if (!cmPerPx) return { travelCm: null, peakSpeedCmS: null };
  const ys = trackY.slice(win.start, win.end + 1);
  let peakSpeed = NaN;
  for (let i = win.start + 1; i <= win.end; i++) {
    const dt = times[i] - times[i - 1];
    const dy = trackY[i] - trackY[i - 1];
    if (dt > 0 && Number.isFinite(dy)) {
      const speed = (Math.abs(dy) / dt) * cmPerPx;
      if (speed <= MAX_SPEED_CM_S && !(speed <= peakSpeed)) peakSpeed = speed;
    }
  }
  const travel = (maxOf(ys) - minOf(ys)) * cmPerPx;
  return { travelCm: travel <= MAX_TRAVEL_CM ? travel : null, peakSpeedCmS: peakSpeed };
}

/**
 * Run every check on a rep. status: 'pass' | 'fail' | 'unmeasured'. A check is
 * unmeasured when its value isn't a finite number (what it looks at wasn't
 * visible); it neither passes nor costs points.
 */
function gradeRep(exercise, rep) {
  const checks = exercise.checks.map((c) => {
    const { pass, value, unit } = c.test(rep);
    const status = !Number.isFinite(value) ? 'unmeasured' : pass ? 'pass' : 'fail';
    return { id: c.id, label: c.label, status, value: round(value, unit === 's' ? 1 : unit ? 0 : 2), unit, cue: c.cue, weight: c.weight };
  });
  const score = Math.max(0, 100 - checks.filter((c) => c.status === 'fail').reduce((s, c) => s + c.weight, 0));
  return { checks, score };
}

/**
 * Analyse one set. Rep exercises return `reps` and a rep summary; timed holds return
 * `holds` and a summary with `kind: 'hold'` (see README, "Result of a timed hold").
 *
 * @param {{frames: {t: number, landmarks: {x:number,y:number,visibility?:number}[]|null}[],
 *          width: number, height: number, exerciseId: string, heightCm?: number}} input
 */
export function analyzeSession({ frames, width, height, exerciseId, heightCm }) {
  const exercise = getExercise(exerciseId);
  const side = exercise.bilateral ? 'both' : chooseSide(frames, exercise.joints);
  const poses = frames.map((f) => posePoints(f.landmarks, exercise, side, width, height));
  const times = frames.map((f) => f.t);
  const context = { facing: estimateFacing(poses, exercise), heightPerPx: estimateScale(poses, 1, exercise) };

  const radius = exercise.quick ? quickRadius(times) : SMOOTHING_RADIUS;
  const measureAll = (measures) =>
    Object.fromEntries(Object.entries(measures).map(([k, fn]) => [k, smooth(poses.map((p) => (p ? fn(p, context) : NaN)), radius)]));
  const { primary } = measureAll({ primary: exercise.primary });
  const metrics = measureAll(exercise.metrics);
  const cmPerPx = estimateScale(poses, heightCm, exercise);
  const coverage = frames.length ? poses.filter(Boolean).length / frames.length : 0;

  const session = {
    exerciseId,
    side,
    facing: context.facing,
    cmPerPx,
    coverage,
    durationSec: times.length ? times[times.length - 1] - times[0] : 0,
  };

  if (exercise.mode === 'hold') {
    const { holds, summary, heldSecAt } = analyzeHold(exercise, metrics, times);
    return {
      ...session,
      holds,
      summary,
      timeline: times.map((t, i) => ({
        t,
        angle: round(primary[i]),
        holding: holds.some((h) => t >= h.startT && t <= h.endT),
        heldSec: round(heldSecAt(t), 1),
      })),
      warnings: [...trackingWarnings(exercise, coverage), ...holdWarnings(exercise, holds)],
    };
  }

  const trackY = smooth(poses.map((p) => (p ? exercise.trackPoint(p).y : NaN)), radius);
  const { series, thresholds, toAngles } = countable(exercise, primary);
  const windows = repWindows(series, findReps(series, thresholds), thresholds);
  const followThrough = measureAll(exercise.followThrough ?? {});
  const followWindows = followThroughWindows(series, windows, exercise.followPastDip ? thresholds.flexed : thresholds.extended);
  const statsOver = (measured, win) => Object.fromEntries(Object.entries(measured).map(([k, s]) => [k, windowStats(s, win)]));

  const reps = windows.map((win, i) => {
    const firstHalf = times[win.peak] - times[win.start];
    const secondHalf = times[win.end] - times[win.peak];
    // The resting end of the range must be reached both before and after the turn.
    const rest = Math.min(maxOf(series.slice(win.start, win.peak + 1)), maxOf(series.slice(win.peak, win.end + 1)));
    const rep = {
      index: i + 1,
      startT: times[win.start],
      peakT: times[win.peak],
      endT: times[win.end],
      ...toAngles(rest, series[win.peak]),
      concentricSec: exercise.concentricFirst ? firstHalf : secondHalf,
      eccentricSec: exercise.concentricFirst ? secondHalf : firstHalf,
      metrics: { ...statsOver(metrics, win), ...statsOver(followThrough, followWindows[i]) },
      ...trackStats(trackY, times, win, cmPerPx),
    };
    return { ...rep, ...gradeRep(exercise, rep) };
  });

  return {
    ...session,
    reps,
    summary: summarize(exercise, reps),
    timeline: frames.map((f, i) => ({
      t: f.t,
      angle: round(primary[i]),
      repsDone: reps.filter((r) => r.endT <= f.t).length,
    })),
    warnings: [...trackingWarnings(exercise, coverage), ...repWarnings(exercise, reps.length, cmPerPx, heightCm)],
  };
}

/** Per-check totals count only the reps where the check could be measured. */
export function summarize(exercise, reps) {
  const checkStats = exercise.checks.map((c) => {
    const statuses = reps.map((r) => r.checks.find((x) => x.id === c.id)?.status);
    const count = (status) => statuses.filter((s) => s === status).length;
    const unmeasured = count('unmeasured');
    return { id: c.id, label: c.label, cue: c.cue, passed: count('pass'), total: reps.length - unmeasured, unmeasured };
  });
  return {
    repCount: reps.length,
    score: reps.length ? Math.round(mean(reps.map((r) => r.score))) : null,
    checks: checkStats,
    avgConcentricSec: round(mean(reps.map((r) => r.concentricSec)), 1),
    avgEccentricSec: round(mean(reps.map((r) => r.eccentricSec)), 1),
    avgTravelCm: round(mean(reps.map((r) => r.travelCm)), 0),
    avgPeakSpeedCmS: round(mean(reps.map((r) => r.peakSpeedCmS)), 0),
    topFix: checkStats.filter((c) => c.passed < c.total).sort((a, b) => a.passed / a.total - b.passed / b.total)[0] ?? null,
  };
}

function trackingWarnings(exercise, coverage) {
  if (coverage >= 0.6) return [];
  return [
    'Your body was only tracked in part of the video. Make sure your whole body is in frame and well lit.',
    ...(exercise.lying ? ['Lying positions are harder to track. Raise the camera a little, use a plain floor and wear clothes that stand out from the mat.'] : []),
  ];
}

/** Said on the results screen, where the filming tip itself is out of sight. */
const filmedAsShown = ({ view }) => `you filmed from the ${view}, as shown in step 1`;

function repWarnings(exercise, repCount, cmPerPx, heightCm) {
  const w = [];
  if (repCount === 0) w.push(`No complete reps were found. Check that you picked the right exercise and that ${filmedAsShown(exercise)}.`);
  else if (repCount < 3) w.push(`Only ${repCount} ${repCount === 1 ? 'rep' : 'reps'} found. Scores are more reliable with 3 or more.`);
  if (heightCm && !cmPerPx && repCount > 0) w.push('Distances could not be measured because not enough of your body was visible.');
  return w;
}

const holdWarnings = (exercise, holds) =>
  (holds.length ? [] : [`No hold was found. Check that you picked the right exercise, held it for more than a second, and that ${filmedAsShown(exercise)}.`]);
