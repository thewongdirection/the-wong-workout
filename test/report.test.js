import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeSession } from '../public/js/analyze.js';
import { getExercise } from '../public/js/exercises.js';
import { OVERLAY_COLORS, drawOverlay, holdHud, labelZoom } from '../public/js/overlay.js';
import { describeResults, driftText } from '../public/js/report.js';
import { formatClock, formatDuration } from '../public/js/units.js';
import { holdFrames, repFrames } from './helpers/patterns.js';
import { SIZE, repCurve, squatFrames } from './helpers/synthetic.js';

const plank = getExercise('plank');
const squat = getExercise('squat');
const analyze = (exercise, frames, heightCm) => analyzeSession({ frames, width: SIZE, height: SIZE, exerciseId: exercise.id, heightCm });
const report = (exercise, frames, heightCm) => describeResults(analyze(exercise, frames, heightCm), exercise, heightCm);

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
    assert.ok(none.warnings.some((w) => /^No hold was found.*from the side, as shown in step 1\.$/.test(w)));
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
  const squats = (reps) => squatFrames(repCurve({ reps, top: 172, bottom: 80 }));
  const r = report(squat, squats(3), 178);

  it('has the rep stats, one part per rep, and no trend', () => {
    assert.deepEqual(r.stats.map(([label]) => label), ['Reps', 'Up / down', 'Travel per rep', 'Peak speed']);
    assert.equal(r.stats[0][1], '3');
    assert.match(r.stats[2][1], /^\d+ cm$/);
    assert.equal(r.statsHint, null);
    assert.deepEqual(r.parts.map((p) => p.name), ['Rep 1', 'Rep 2', 'Rep 3']);
    assert.match(r.parts[0].detail, /^\d\.\ds up · \d\.\ds down · knee \d+°–\d+°$/);
    assert.equal(r.trend, null);
  });

  it('says what the camera cannot judge, for the exercises that have such a thing', () => {
    const ball = getExercise('wallball');
    assert.equal(report(ball, repFrames(ball), null).notJudged, 'Not judged: whether the ball hits the target, or whether you throw with both hands.');
    assert.equal(r.notJudged, null);
  });

  it('names the two halves of a rep after what the exercise does', () => {
    const [stat, detail] = ['latpulldown', 'legpress', 'seatedcablerow'].map(getExercise).reduce(([stats, details], exercise) => {
      const { stats: s, parts } = describeResults(analyze(squat, squats(3)), exercise);
      return [[...stats, s[1][0]], [...details, parts[0].detail]];
    }, [[], []]);
    assert.deepEqual(stat, ['Down / up', 'Out / in', 'In / out']);
    assert.match(detail[0], /s down · \d\.\ds up/);
    assert.match(detail[1], /s out · \d\.\ds in/);
  });

  it('without a height, leaves distance and speed out and says how to get them', () => {
    const { stats, statsHint } = report(squat, squats(3));
    assert.deepEqual(stats.map(([label]) => label), ['Reps', 'Up / down']);
    assert.match(statsHint, /^Add your height/);
  });

  it('warns when there are few reps or none', () => {
    const warning = (reps) => report(squat, squats(reps), 178).warnings;
    assert.deepEqual(warning(1), ['Only 1 rep found. Scores are more reliable with 3 or more.']);
    assert.deepEqual(warning(2), ['Only 2 reps found. Scores are more reliable with 3 or more.']);
    const none = report(squat, squatFrames(repCurve({ reps: 3, top: 172, bottom: 165 })), 178);
    assert.equal(none.hasWork, false);
    assert.match(none.warnings[0], /^No complete reps were found.*from the side, as shown in step 1\.$/);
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
  /** What drawOverlay draws at time t, using a canvas context that only records it: texts, fonts and line widths. */
  function drawn(exercise, frames, t, zoom) {
    const log = { texts: [], fonts: [], lineWidths: [] };
    const ctx = {
      canvas: { width: SIZE, height: SIZE },
      measureText: (s) => ({ width: s.length }),
      fillText: (s) => log.texts.push(s),
      stroke: () => log.lineWidths.push(ctx.lineWidth),
      set font(font) { log.fonts.push(Number(font.match(/([\d.]+)px/)[1])); },
    };
    for (const method of ['beginPath', 'moveTo', 'lineTo', 'arc', 'fill', 'fillRect']) ctx[method] = () => {};
    drawOverlay(ctx, { frames, analysis: analyze(exercise, frames), exercise }, t, zoom);
    return log;
  }
  const drawnText = (...args) => drawn(...args).texts;

  it('shows the time held and whether it is counting', () => {
    const frames = holdFrames(plank, 15, (t) => (t >= 5.5 && t < 7 ? null : {}));
    assert.deepEqual(drawnText(plank, frames, 3.5).slice(-2), ['Hold 0:03', 'In position']);
    assert.deepEqual(drawnText(plank, frames, 6).slice(-2), ['Hold 0:05', 'Out of position']);
  });

  it('starts from zero, also without a tracked frame', () => {
    assert.deepEqual(holdHud(undefined).map((l) => l.text), ['Hold 0:00', 'Out of position']);
    assert.equal(holdHud({ holding: true, heldSec: 61 })[1].color, OVERLAY_COLORS.good);
  });

  it('enlarges text on a small screen until it is readable', () => {
    const zoom = (width, height, shownAs) => labelZoom({ width, height, clientWidth: width * shownAs, clientHeight: height * shownAs });
    assert.equal(zoom(1280, 720, 1), 1);
    assert.equal(zoom(1280, 720, 0.5), 1);
    const phone = zoom(1280, 720, 0.28);
    assert.ok(15 * (720 / 400) * 0.28 * phone >= 12.7, `label font in screen pixels, zoom ${phone}`);
    assert.equal(zoom(1280, 720, 0), 1); // not laid out yet
  });

  it('zooms the text only, and nothing in the saved video, which passes no zoom', () => {
    const frames = holdFrames(plank, 5);
    const [saved, same, zoomed] = [undefined, 1, 2].map((zoom) => drawn(plank, frames, 3, zoom));
    assert.deepEqual(saved, same);
    assert.deepEqual(zoomed.lineWidths, saved.lineWidths);
    assert.deepEqual(zoomed.fonts, saved.fonts.map((size) => size * 2));
  });

  it('still counts reps for a rep exercise', () => {
    assert.ok(drawnText(squat, squatFrames(repCurve({ reps: 3, top: 172, bottom: 80 })), 0).includes('Reps 0/3'));
  });
});
