// Draws the skeleton, live joint angle and rep or hold HUD on a canvas over the video.

import { sideIndices } from './exercises.js';
import { GOOD_SCORE } from './report.js';
import { formatClock } from './units.js';

const BODY_LINKS = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32],
];
const MIN_VIS = 0.5;
/** Smallest scale at which the labels (15 px at 1) are readable, in on-screen pixels. */
const MIN_LABEL_SCALE = 0.85;

export const OVERLAY_COLORS = Object.freeze({
  bone: 'rgba(255,255,255,0.85)',
  focus: '#ffd23f',
  good: '#3ddc97',
  bad: '#ff5a5f',
  panel: 'rgba(12,14,20,0.78)',
  text: '#ffffff',
});

/** Index of the sampled frame closest to time t (frames are sorted by t). */
export function frameIndexAt(frames, t) {
  let lo = 0;
  let hi = frames.length - 1;
  if (hi < 0) return -1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && Math.abs(frames[lo - 1].t - t) < Math.abs(frames[lo].t - t) ? lo - 1 : lo;
}

/** The check to coach on screen after a rep: the failed check that costs the most points, or null. */
export function cueCheck(rep) {
  return (rep?.checks ?? [])
    .filter((c) => c.status === 'fail')
    .reduce((best, c) => (!best || c.weight > best.weight ? c : best), null);
}

/** Greedy word wrap: lines that each fit maxWidth as measured by ctx (a single long word gets its own line). */
export function wrapText(ctx, text, maxWidth) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Joints that the current exercise measures, drawn in the focus colour. */
function focusIndices(exercise, side) {
  const sides = exercise.bilateral ? ['left', 'right'] : [side];
  return new Set(sides.flatMap((s) => exercise.joints.map((j) => sideIndices(s)[j])));
}

/** Size of lines and text for a video, so they look the same at any resolution. */
const videoScale = ({ width, height }) => Math.max(1, Math.min(width, height) / 400);

/** How much to enlarge the text on a canvas that is shown smaller than its video, e.g. on a phone. */
export function labelZoom(canvas) {
  const shown = Math.min(canvas.clientWidth / canvas.width, canvas.clientHeight / canvas.height);
  return shown > 0 ? Math.max(1, MIN_LABEL_SCALE / (videoScale(canvas) * shown)) : 1;
}

/**
 * @param ctx 2-D context sized to the video's pixel dimensions
 * @param state {frames, analysis, exercise} from a finished analysis
 * @param t current playback time in seconds
 * @param zoom enlarges the text only (see labelZoom)
 */
export function drawOverlay(ctx, { frames, analysis, exercise }, t, zoom = 1) {
  const { width, height } = ctx.canvas;
  const i = frameIndexAt(frames, t);
  const frame = frames[i];
  const scale = videoScale(ctx.canvas);
  const textScale = scale * zoom;
  const focus = focusIndices(exercise, analysis.side);

  if (frame?.landmarks) {
    const pt = (k) => ({ x: frame.landmarks[k].x * width, y: frame.landmarks[k].y * height, v: frame.landmarks[k].visibility ?? 1 });
    ctx.lineCap = 'round';
    for (const [a, b] of BODY_LINKS) {
      const p = pt(a);
      const q = pt(b);
      if (p.v < MIN_VIS || q.v < MIN_VIS) continue;
      const hot = focus.has(a) && focus.has(b);
      ctx.strokeStyle = hot ? OVERLAY_COLORS.focus : OVERLAY_COLORS.bone;
      ctx.lineWidth = (hot ? 5 : 3) * scale;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
      ctx.stroke();
    }
    for (const k of focus) {
      const p = pt(k);
      if (p.v < MIN_VIS) continue;
      ctx.fillStyle = OVERLAY_COLORS.focus;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5 * scale, 0, Math.PI * 2);
      ctx.fill();
    }
    drawAngleTag(ctx, frame, exercise, analysis, i, textScale);
  }
  if (analysis.summary.kind === 'hold') drawPanel(ctx, holdHud(analysis.timeline[i]), textScale);
  else drawRepHud(ctx, analysis, t, textScale);
}

function drawAngleTag(ctx, frame, exercise, analysis, i, scale) {
  const angle = analysis.timeline[i]?.angle;
  if (angle === null || angle === undefined) return;
  const { width, height } = ctx.canvas;
  const sides = exercise.bilateral ? ['left', 'right'] : [analysis.side];
  const idx = sides.map((s) => sideIndices(s)[exercise.primaryJoint]);
  const pts = idx.map((k) => frame.landmarks[k]).filter((p) => (p.visibility ?? 1) >= MIN_VIS);
  if (!pts.length) return;
  const x = (pts.reduce((s, p) => s + p.x, 0) / pts.length) * width + 12 * scale;
  const y = (pts.reduce((s, p) => s + p.y, 0) / pts.length) * height - 12 * scale;
  label(ctx, `${exercise.primaryLabel} ${angle}°`, x, y, scale, OVERLAY_COLORS.focus);
}

/** HUD lines at one point of a timed hold: time held so far, and whether it is counting. */
export function holdHud(point) {
  return [
    { text: `Hold ${formatClock(point?.heldSec ?? 0)}`, color: OVERLAY_COLORS.text },
    point?.holding ? { text: 'In position', color: OVERLAY_COLORS.good } : { text: 'Out of position', color: OVERLAY_COLORS.bad },
  ];
}

function drawRepHud(ctx, analysis, t, scale) {
  const done = analysis.reps.filter((r) => r.endT <= t);
  const last = done[done.length - 1];
  const pad = 12 * scale;
  const lines = [{ text: `Reps ${done.length}/${analysis.reps.length}`, color: OVERLAY_COLORS.text }];
  if (last) lines.push({ text: `Rep ${last.index}: ${last.score}/100`, color: last.score >= GOOD_SCORE ? OVERLAY_COLORS.good : OVERLAY_COLORS.bad });
  drawPanel(ctx, lines, scale);
  // Show the most important fix briefly after a rep that failed a check.
  const cue = cueCheck(last);
  if (cue && t - last.endT < 1.5) {
    label(ctx, cue.cue, pad, ctx.canvas.height - pad, scale, OVERLAY_COLORS.bad, ctx.canvas.width - pad * 2);
  }
}

/** Lines of {text, color} on a dark panel in the top left corner. */
function drawPanel(ctx, lines, scale) {
  const pad = 12 * scale;
  ctx.font = `700 ${18 * scale}px system-ui, sans-serif`;
  const w = Math.max(...lines.map((l) => ctx.measureText(l.text).width)) + pad * 2;
  const h = lines.length * 24 * scale + pad;
  ctx.fillStyle = OVERLAY_COLORS.panel;
  ctx.fillRect(pad, pad, w, h);
  lines.forEach((l, k) => {
    ctx.fillStyle = l.color;
    ctx.fillText(l.text, pad * 2, pad + (k + 1) * 24 * scale - 4 * scale);
  });
}

/** Text on a dark panel whose bottom-left is near (x, y), wrapped to maxWidth (panel included). */
function label(ctx, text, x, y, scale, color, maxWidth = Infinity) {
  ctx.font = `700 ${15 * scale}px system-ui, sans-serif`;
  const pad = 6 * scale;
  const lineHeight = 20 * scale;
  const lines = wrapText(ctx, text, maxWidth - pad * 2);
  const w = Math.min(Math.max(...lines.map((l) => ctx.measureText(l).width)), maxWidth - pad * 2) + pad * 2;
  const h = lines.length * lineHeight + 2 * scale + pad;
  const left = Math.min(Math.max(0, x), ctx.canvas.width - w);
  const top = Math.min(Math.max(0, y - h), ctx.canvas.height - h);
  ctx.fillStyle = OVERLAY_COLORS.panel;
  ctx.fillRect(left, top, w, h);
  ctx.fillStyle = color;
  lines.forEach((l, k) => ctx.fillText(l, left + pad, top + pad / 2 + (k + 1) * lineHeight - 4 * scale, w - pad * 2));
}
