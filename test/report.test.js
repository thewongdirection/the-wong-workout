import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeSession } from '../public/js/analyze.js';
import { getExercise } from '../public/js/exercises.js';
import { OVERLAY_COLORS, drawOverlay, holdHud } from '../public/js/overlay.js';
import { describeResults, driftText } from '../public/js/report.js';
import { formatClock, formatDuration } from '../public/js/units.js';
import { holdFrames } from './helpers/patterns.js';
import { SIZE, repCurve, squatFrames } from './helpers/synthetic.js';

const plank = getExercise('plank');
const squat = getExercise('squat');
const analyze = (exercise, frames) => analyzeSession({ frames, width: SIZE, height: SIZE, exerciseId: exercise.id });
const report = (exercise, frames) => describeResults(analyze(exercise, frames), exercise);

describe('times', () => {
  it('formats a place in the video', () => {
    assert.deepEqual([0, 2.9, 31, 60, 83.9, 605].map(formatClock), ['0:00', '0:02', '0:31', '1:00', '1:23', '10:05']);
  });

  it('formats a length of time, with tenths only when short', () => {
    assert.deepEqual([0, 0.6, 9.94, 9.96, 29.4, 59.6, 72].map(formatDuration), ['0s', '0.6s', '9.9s', '10s', '29s', '1:00', '1:12']);
  });
});

describe('hold report', () => {
  // In position for 15 s apart from 5–7 s; the hips sag after the break.
  const frames = holdFrames(plank, 15, (t) => (t >= 5 && t < 7 ? null : { sag: t < 7 ? 0 : 0.1 }));
  const r = report(plank, frames);

  it('has the held time, longest hold and breaks as stats', () => {
    assert.equal(r.hasWork, true);
    assert.deepEqual(r.stats.map(([label]) => label), ['Held', 'Longest hold', 'Breaks']);
    assert.equal(r.stats[0][1], '13s');
    assert.equal(r.stats[2][1], '1');
  });

  it('lists holds and breaks in order, breaks without a score', () => {
    assert.deepEqual(r.parts.map((p) => p.name), ['Hold 1', 'Break', 'Hold 2']);
    assert.match(r.parts[0].detail, /^0:00–0:05 · (4\.9|5)s$/);
    assert.equal(r.parts[1].score, null);
    assert.ok(r.parts[0].score > r.parts[2].score);
  });

  it('shows each check as a share of the hold, with the cue only when it failed', () => {
    const { checks } = analyze(plank, frames).summary;
    checks.forEach((c, i) => {
      assert.equal(r.checks[i].tally, `${c.heldPct}% of held time`);
      assert.equal(r.checks[i].weak, c.status === 'fail');
      assert.equal(r.checks[i].note, c.status === 'fail' ? c.cue : null);
    });
    assert.ok(r.checks.some((c) => c.weak) && r.checks.some((c) => !c.weak));
  });

  it('reports a check that could not be seen as not measured', () => {
    const analysis = analyze(plank, frames);
    Object.assign(analysis.summary.checks[0], { status: 'unmeasured', heldPct: null, average: null });
    const [check] = describeResults(analysis, plank).checks;
    assert.deepEqual([check.tally, check.pct, check.weak], ['Not measured', null, false]);
  });

  it('has nothing to grade when no hold was found, and says why', () => {
    const none = report(plank, holdFrames(plank, 5, () => null));
    assert.deepEqual([none.hasWork, none.score, none.trend, none.parts], [false, null, null, []]);
    assert.ok(none.warnings.some((w) => w.startsWith('No hold was found')));
  });

  it('puts the change in form into words, ignoring small ones', () => {
    const drift = (first, last) => driftText({ firstThirdScore: first, lastThirdScore: last, change: last - first });
    assert.equal(driftText(null), null);
    assert.equal(drift(90, 86), 'Form held steady from start to finish.');
    assert.equal(drift(92, 71), 'Form faded towards the end: 92 → 71.');
    assert.equal(drift(71, 92), 'Form improved as you went: 71 → 92.');
  });
});

describe('rep report', () => {
  const r = report(squat, squatFrames(repCurve({ reps: 3, top: 172, bottom: 80 })));

  it('has the rep stats, one part per rep, and no trend', () => {
    assert.deepEqual(r.stats.map(([label]) => label), ['Reps', 'Lift / lower', 'Travel per rep', 'Peak speed']);
    assert.equal(r.stats[0][1], '3');
    assert.equal(r.stats[2][1], '–'); // no height given
    assert.deepEqual(r.parts.map((p) => p.name), ['Rep 1', 'Rep 2', 'Rep 3']);
    assert.match(r.parts[0].detail, /^\d\.\ds up · \d\.\ds down · knee \d+°–\d+°$/);
    assert.equal(r.trend, null);
  });

  it('tags a rep with its failed checks, or as clean', () => {
    const shallow = report(squat, squatFrames(repCurve({ reps: 3, top: 172, bottom: 115 })));
    assert.ok(shallow.parts[0].tags.some((t) => t.kind === ''));
    assert.ok(shallow.parts[0].tags.every((t) => t.kind !== 'ok'));
    assert.ok(shallow.checks.some((c) => c.weak && c.note));
    const analysis = analyze(squat, squatFrames(repCurve({ reps: 1, top: 172, bottom: 80 })));
    analysis.reps[0].checks = [{ label: 'Depth', status: 'pass' }, { label: 'Heels', status: 'unmeasured' }];
    assert.deepEqual(describeResults(analysis, squat).parts[0].tags, [{ text: 'Clean rep', kind: 'ok' }, { text: 'Heels: not measured', kind: 'na' }]);
  });
});

describe('overlay HUD', () => {
  /** The text drawOverlay writes at time t, using a canvas context that only records it. */
  function drawnText(exercise, frames, t) {
    const texts = [];
    const ctx = new Proxy({ canvas: { width: SIZE, height: SIZE } }, {
      get: (target, key) => target[key] ?? ({ measureText: (s) => ({ width: s.length }), fillText: (s) => texts.push(s) }[key] ?? (() => {})),
    });
    drawOverlay(ctx, { frames, analysis: analyze(exercise, frames), exercise }, t);
    return texts;
  }

  it('shows the time held and whether it is counting', () => {
    const frames = holdFrames(plank, 15, (t) => (t >= 5.5 && t < 7 ? null : {}));
    assert.deepEqual(drawnText(plank, frames, 3.5).slice(-2), ['Hold 0:03', 'In position']);
    assert.deepEqual(drawnText(plank, frames, 6).slice(-2), ['Hold 0:05', 'Out of position']);
  });

  it('starts from zero, also without a tracked frame', () => {
    assert.deepEqual(holdHud(undefined).map((l) => l.text), ['Hold 0:00', 'Out of position']);
    assert.equal(holdHud({ holding: true, heldSec: 61 })[1].color, OVERLAY_COLORS.good);
  });

  it('still counts reps for a rep exercise', () => {
    assert.ok(drawnText(squat, squatFrames(repCurve({ reps: 3, top: 172, bottom: 80 })), 0).includes('Reps 0/3'));
  });
});
