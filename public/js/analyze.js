// Turns per-frame pose landmarks into reps, per-rep checks and a session score.
// Pure: no DOM, no MediaPipe — just numbers in, numbers out.

import { distance, maxOf, mean, midpoint, minOf, percentile, round, smooth } from './geometry.js';
import { getExercise, LM, sideIndices } from './exercises.js';

export const MIN_VISIBILITY = 0.5;
/** A rep boundary is where movement starts: within this many degrees of the local extreme. */
const ONSET_TOLERANCE_DEG = 3;
/** Body length for distance scaling: this percentile of the per-frame lengths, so a few glitched frames can't skew it. */
const SCALE_PERCENTILE = 0.9;
/** Standard body proportions as a fraction of standing height (Drillis & Contini). */
const SHOULDER_TO_ANKLE_FRACTION = 0.779;
const SHOULDER_TO_HIP_FRACTION = 0.288;

const toPixel = (lm, width, height) => ({ x: lm.x * width, y: lm.y * height, v: lm.visibility ?? 1 });

function visibleEnough(points) {
  return points.every((p) => p && p.v >= MIN_VISIBILITY);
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
 * aren't visible. The head is optional: `head` is null when it can't be seen.
 */
export function posePoints(landmarks, exercise, side, width, height) {
  if (!landmarks) return null;
  const at = (i) => (landmarks[i] ? toPixel(landmarks[i], width, height) : null);
  const pick = (s) => Object.fromEntries(Object.entries(sideIndices(s)).map(([j, i]) => [j, at(i)]));

  const p = exercise.bilateral ? { L: pick('left'), R: pick('right') } : pick(side);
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
          return keys.every((k) => p[k] && p[k].v >= MIN_VISIBILITY) ? chain(p, keys) : NaN;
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
      const speed = Math.abs(dy) / dt;
      if (!(speed <= peakSpeed)) peakSpeed = speed;
    }
  }
  return { travelCm: (maxOf(ys) - minOf(ys)) * cmPerPx, peakSpeedCmS: peakSpeed * cmPerPx };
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
 * @param {{frames: {t: number, landmarks: {x:number,y:number,visibility?:number}[]|null}[],
 *          width: number, height: number, exerciseId: string, heightCm?: number}} input
 */
export function analyzeSession({ frames, width, height, exerciseId, heightCm }) {
  const exercise = getExercise(exerciseId);
  const side = exercise.bilateral ? 'both' : chooseSide(frames, exercise.joints);
  const poses = frames.map((f) => posePoints(f.landmarks, exercise, side, width, height));
  const times = frames.map((f) => f.t);
  const context = { facing: estimateFacing(poses, exercise) };

  const primary = smooth(poses.map((p) => (p ? exercise.primary(p) : NaN)));
  const metricSeries = Object.fromEntries(
    Object.entries(exercise.metrics).map(([k, fn]) => [k, smooth(poses.map((p) => (p ? fn(p, context) : NaN)))]),
  );
  const trackY = smooth(poses.map((p) => (p ? exercise.trackPoint(p).y : NaN)));
  const cmPerPx = estimateScale(poses, heightCm, exercise);

  const windows = repWindows(primary, findReps(primary, exercise.count), exercise.count);
  const reps = windows.map((win, i) => {
    const firstHalf = times[win.peak] - times[win.start];
    const secondHalf = times[win.end] - times[win.peak];
    const rep = {
      index: i + 1,
      startT: times[win.start],
      peakT: times[win.peak],
      endT: times[win.end],
      minPrimary: primary[win.peak],
      // Extension must be reached both before and after the peak.
      maxPrimary: Math.min(maxOf(primary.slice(win.start, win.peak + 1)), maxOf(primary.slice(win.peak, win.end + 1))),
      concentricSec: exercise.concentricFirst ? firstHalf : secondHalf,
      eccentricSec: exercise.concentricFirst ? secondHalf : firstHalf,
      metrics: Object.fromEntries(Object.entries(metricSeries).map(([k, s]) => [k, windowStats(s, win)])),
      ...trackStats(trackY, times, win, cmPerPx),
    };
    return { ...rep, ...gradeRep(exercise, rep) };
  });

  const tracked = poses.filter(Boolean).length;
  return {
    exerciseId,
    side,
    facing: context.facing,
    cmPerPx,
    coverage: frames.length ? tracked / frames.length : 0,
    durationSec: times.length ? times[times.length - 1] - times[0] : 0,
    reps,
    summary: summarize(exercise, reps),
    timeline: frames.map((f, i) => ({
      t: f.t,
      angle: round(primary[i]),
      repsDone: reps.filter((r) => r.endT <= f.t).length,
    })),
    warnings: buildWarnings(frames.length ? tracked / frames.length : 0, reps.length, cmPerPx, heightCm),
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

function buildWarnings(coverage, repCount, cmPerPx, heightCm) {
  const w = [];
  if (coverage < 0.6) w.push('Your body was only tracked in part of the video. Make sure your whole body is in frame and well lit.');
  if (repCount === 0) w.push('No complete reps were found. Check you picked the right exercise and the camera angle matches the filming tip.');
  else if (repCount < 3) w.push('Fewer than 3 reps were found; scores are more reliable with 3 or more.');
  if (heightCm && !cmPerPx && repCount > 0) w.push('Distances could not be measured because not enough of your body was visible.');
  return w;
}
