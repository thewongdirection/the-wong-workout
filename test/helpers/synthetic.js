// Synthetic pose generator for tests: builds MediaPipe-shaped landmark frames
// for known joint-angle curves, so analysis results can be checked exactly.

import { LM } from '../../public/js/exercises.js';

export const SIZE = 1000; // frames are analysed as SIZE × SIZE pixels
export const FPS = 30;

/** Point P such that the angle ref–vertex–P is `deg`, |vertex P| = len. dir = ±1 picks the side. */
export function rotateFrom(vertex, ref, deg, len, dir = 1) {
  const base = Math.atan2(ref.y - vertex.y, ref.x - vertex.x);
  const a = base + dir * (deg * Math.PI) / 180;
  return { x: vertex.x + len * Math.cos(a), y: vertex.y + len * Math.sin(a) };
}

/** 33 landmarks; named points visible, everything else barely visible. */
export function landmarks(points, { hidden = 0.1 } = {}) {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: hidden }));
  for (const [name, p] of Object.entries(points)) lm[LM[name]] = { x: p.x, y: p.y, z: 0, visibility: 0.99 };
  return lm;
}

/**
 * Angle curve made of linear segments: [[seconds, fromDeg, toDeg], ...].
 * Returns {t, angle}[] sampled at FPS (sample times offset by half a frame, like the app).
 */
export function angleCurve(segments, fps = FPS) {
  const out = [];
  const total = segments.reduce((s, [d]) => s + d, 0);
  for (let t = 0.5 / fps; t < total; t += 1 / fps) {
    let acc = 0;
    for (const [d, from, to] of segments) {
      if (t < acc + d || acc + d >= total) {
        const f = Math.min(1, (t - acc) / d);
        out.push({ t, angle: from + (to - from) * f });
        break;
      }
      acc += d;
    }
  }
  return out;
}

/** n reps of: hold top, move top→bottom over `first`, bottom→top over `second`, hold. */
export function repCurve({ reps = 3, top, bottom, first = 1.5, second = 1.5, hold = 0.5 }) {
  const segs = [[hold, top, top]];
  for (let i = 0; i < reps; i++) segs.push([first, top, bottom], [second, bottom, top], [hold, top, top]);
  return angleCurve(segs);
}

/** Mirror frames left↔right, as if the same set were filmed facing the other way. */
export function mirror(frames) {
  return frames.map((f) => ({ ...f, landmarks: f.landmarks && f.landmarks.map((l) => ({ ...l, x: 1 - l.x })) }));
}

/**
 * Bicep curl seen from the left side, facing +x. Optional torso sway (± degrees,
 * oscillating), elbow drift (degrees) and `torso(t)`: forward lean in degrees at time t.
 */
export function curlFrames(curve, { sway = 0, drift = 0, torso = () => 0 } = {}) {
  return curve.map(({ t, angle }, i) => {
    const phase = Math.sin((i / curve.length) * Math.PI * 12);
    const hip = { x: 0.5, y: 0.6 };
    const shoulder = rotateFrom(hip, { x: 0.5, y: 0 }, sway * phase + torso(t), 0.3);
    const elbow = rotateFrom(shoulder, { x: shoulder.x, y: 1 }, drift * Math.max(0, phase), 0.15);
    const wrist = rotateFrom(elbow, shoulder, angle, 0.14);
    const knee = { x: 0.5, y: 0.8 };
    const ankle = { x: 0.5, y: 0.98 };
    return { t, landmarks: landmarks({ leftShoulder: shoulder, leftElbow: elbow, leftWrist: wrist, leftHip: hip, leftKnee: knee, leftAnkle: ankle }) };
  });
}

/** Squat seen from the right side; `lean` is torso angle from vertical at the bottom. */
export function squatFrames(curve, { lean = 30 } = {}) {
  return curve.map(({ t, angle }) => {
    const ankle = { x: 0.5, y: 0.95 };
    const knee = { x: 0.56, y: 0.75 };
    const hip = rotateFrom(knee, ankle, angle, 0.21, -1);
    const depth = (180 - angle) / 100; // 0 standing → ~1 deep
    const shoulder = rotateFrom(hip, { x: hip.x, y: 0 }, lean * depth, 0.3, 1);
    return { t, landmarks: landmarks({ rightShoulder: shoulder, rightHip: hip, rightKnee: knee, rightAnkle: ankle }) };
  });
}

/** Push-up seen from the left side; `sag` > 0 drops the hips below the shoulder–ankle line. */
export function pushupFrames(curve, { sag = 0 } = {}) {
  return curve.map(({ t, angle }) => {
    const shoulder = { x: 0.3, y: 0.55 };
    const ankle = { x: 0.85, y: 0.6 };
    const elbow = { x: 0.32, y: 0.66 };
    const wrist = rotateFrom(elbow, shoulder, angle, 0.12);
    const hip = { x: 0.575, y: 0.575 + sag * 0.55 };
    return { t, landmarks: landmarks({ leftShoulder: shoulder, leftElbow: elbow, leftWrist: wrist, leftHip: hip, leftAnkle: ankle }) };
  });
}

/**
 * Pull-up from the front: hands fixed on the bar; `lag` degrees makes the right arm bend less.
 * `head`: 'front' shows the nose, 'back' only the ears (filmed from behind), 'none' neither.
 */
export function pullupFrames(curve, { lag = 0, head = 'front' } = {}) {
  return curve.map(({ t, angle }) => {
    const lw = { x: 0.38, y: 0.2 };
    const rw = { x: 0.62, y: 0.2 };
    const le = { x: 0.4, y: 0.32 };
    const re = { x: 0.6, y: 0.32 };
    const ls = rotateFrom(le, lw, angle, 0.12, -1);
    const rs = rotateFrom(re, rw, Math.min(180, angle + lag), 0.12, 1);
    const headY = (ls.y + rs.y) / 2 - 0.07;
    const headPoints = {
      front: { nose: { x: 0.5, y: headY } },
      back: { leftEar: { x: 0.46, y: headY }, rightEar: { x: 0.54, y: headY } },
      none: {},
    }[head];
    return {
      t,
      landmarks: landmarks({ ...headPoints, leftShoulder: ls, rightShoulder: rs, leftElbow: le, rightElbow: re, leftWrist: lw, rightWrist: rw }),
    };
  });
}
