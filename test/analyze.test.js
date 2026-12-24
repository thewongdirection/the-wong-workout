import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeSession, chooseSide, findReps, repWindows } from '../public/js/analyze.js';
import { buildCoachPayload, buildCoachPrompt, validateCoachPayload } from '../public/js/coach-contract.js';
import { getExercise } from '../public/js/exercises.js';
import * as S from './helpers/synthetic.js';

const analyze = (exerciseId, frames, heightCm = 178) =>
  analyzeSession({ frames, width: S.SIZE, height: S.SIZE, exerciseId, heightCm });
const idsWith = (status) => (rep) => rep.checks.filter((c) => c.status === status).map((c) => c.id);
const failedIds = idsWith('fail');
const unmeasuredIds = idsWith('unmeasured');
const near = (actual, expected, tolerance, what) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual} not within ${tolerance} of ${expected}`);

describe('findReps: counting', () => {
  const findRepPeaks = (series, thresholds) => findReps(series, thresholds).map((r) => r.peak);

  it('counts only full extended → flexed → extended cycles', () => {
    const series = [170, 160, 120, 80, 60, 90, 150, 170, 150, 100, 70, 100, 160];
    assert.deepEqual(findRepPeaks(series, { extended: 150, flexed: 100 }), [4, 10]);
  });

  it('ignores a final rep that never returns to extended', () => {
    assert.deepEqual(findRepPeaks([170, 90, 170, 90, 80], { extended: 150, flexed: 100 }), [1]);
  });

  it('needs an extended start before counting', () => {
    assert.deepEqual(findRepPeaks([90, 80, 170], { extended: 150, flexed: 100 }), []);
  });

  it('skips NaN gaps without breaking the cycle', () => {
    assert.deepEqual(findRepPeaks([170, NaN, 80, NaN, 170], { extended: 150, flexed: 100 }), [2]);
  });

  it('ignores noise that stays inside the hysteresis band', () => {
    assert.deepEqual(findRepPeaks([170, 140, 120, 140, 110, 160], { extended: 150, flexed: 100 }), []);
  });
});

describe('findReps: crossings', () => {
  it('reports where each rep left and regained the extended state', () => {
    const series = [170, 170, 160, 120, 80, 60, 90, 150, 170, 150, 100, 70, 100, 160, 120];
    assert.deepEqual(findReps(series, { extended: 150, flexed: 100 }), [
      { down: 2, peak: 5, up: 7 },
      { down: 9, peak: 11, up: 13 },
    ]);
  });
});

describe('repWindows', () => {
  const thresholds = { extended: 150, flexed: 100 };
  const windows = (series) => repWindows(series, findReps(series, thresholds), thresholds);

  it('bounds each rep by where movement starts and ends', () => {
    assert.deepEqual(windows([170, 170, 170, 140, 100, 60, 100, 140, 170, 170]), [{ start: 2, peak: 5, end: 8 }]);
  });

  it('ignores a higher extension before the set and slow relaxing after it', () => {
    // 178° while picking the weight up, settles at 165°, two reps, then slowly relaxes to 178°.
    const series = [178, 178, 172, 165, 165, 165, 130, 90, 60, 90, 130, 165, 165, 130, 90, 60, 90, 130, 165, 165, 168, 171, 174, 178];
    assert.deepEqual(windows(series), [{ start: 5, peak: 8, end: 11 }, { start: 12, peak: 15, end: 18 }]);
  });

  it('stops at the edge of the extended state around the set', () => {
    // Before the set the arm was bent (picking up the weight), above `extended` only from index 3.
    const series = [120, 140, 145, 170, 165, 165, 120, 80, 120, 165, 165, 140, 175, 175];
    assert.deepEqual(windows(series), [{ start: 5, peak: 7, end: 9 }]);
  });
});

describe('chooseSide', () => {
  it('picks the side whose joints are more visible', () => {
    const frames = S.squatFrames(S.repCurve({ reps: 1, top: 170, bottom: 90 }));
    assert.equal(chooseSide(frames, ['shoulder', 'hip', 'knee', 'ankle']), 'right');
  });
});

describe('analyzeSession: bicep curl', () => {
  it('scores clean reps 100 with correct count and tempo', () => {
    const a = analyze('curl', S.curlFrames(S.repCurve({ top: 165, bottom: 40 })));
    assert.equal(a.side, 'left');
    assert.equal(a.summary.repCount, 3);
    assert.equal(a.summary.score, 100);
    assert.deepEqual(a.warnings, []);
    for (const r of a.reps) {
      assert.ok(Math.abs(r.concentricSec - 1.5) < 0.1, `concentric ${r.concentricSec}`);
      assert.ok(Math.abs(r.eccentricSec - 1.5) < 0.1, `eccentric ${r.eccentricSec}`);
      assert.ok(r.travelCm > 30 && r.travelCm < 70, `travel ${r.travelCm}`);
    }
  });

  it('flags a partial curl', () => {
    const a = analyze('curl', S.curlFrames(S.repCurve({ top: 165, bottom: 80 })));
    assert.equal(a.summary.repCount, 3);
    for (const r of a.reps) assert.deepEqual(failedIds(r), ['full_squeeze']);
    assert.equal(a.summary.topFix.id, 'full_squeeze');
  });

  it('flags torso swing', () => {
    const a = analyze('curl', S.curlFrames(S.repCurve({ top: 165, bottom: 40 }), { sway: 15 }));
    assert.ok(a.reps.every((r) => failedIds(r).includes('no_swing')));
  });

  it('measures a swing either side of vertical as its full range', () => {
    // ±8° is 16° of swing: more than the 10° allowed, even though neither side passes 8°.
    const a = analyze('curl', S.curlFrames(S.repCurve({ top: 165, bottom: 40 }), { sway: 8 }));
    assert.equal(a.summary.repCount, 3);
    for (const r of a.reps) {
      assert.ok(r.metrics.torso.range > 14, `range ${r.metrics.torso.range}`);
      assert.ok(failedIds(r).includes('no_swing'));
    }
  });

  it('grades the same set identically whichever way the lifter faces', () => {
    for (const options of [{}, { sway: 8 }, { drift: 35 }, { torso: () => 12 }]) {
      const frames = S.curlFrames(S.repCurve({ top: 165, bottom: 40 }), options);
      const [a, b] = [analyze('curl', frames), analyze('curl', S.mirror(frames))];
      assert.equal(b.summary.repCount, a.summary.repCount);
      assert.deepEqual(b.reps.map(failedIds), a.reps.map(failedIds), JSON.stringify(options));
      a.reps.forEach((r, i) => {
        for (const [k, m] of Object.entries(r.metrics)) near(b.reps[i].metrics[k].max, m.max, 1e-6, k);
      });
    }
  });

  it('times the first rep from its own start, not from movement before the set', () => {
    // Bend over to pick the weight up (arm straight at 178°), stand up, settle at 165°, then 3 reps.
    const leadIn = [[1, 178, 178], [1, 178, 178], [0.5, 178, 165], [1, 165, 165]];
    const curve = S.angleCurve([...leadIn, ...[1, 2, 3].flatMap(() => [[1.5, 165, 40], [1.5, 40, 165], [0.5, 165, 165]])]);
    const frames = S.curlFrames(curve, { torso: (t) => (t < 1 ? 35 : t < 2 ? 35 * (2 - t) : 0) });
    const a = analyze('curl', frames);
    assert.equal(a.summary.repCount, 3);
    near(a.reps[0].concentricSec, 1.5, 0.1, 'first rep lift');
    near(a.reps[0].startT, 3.5, 0.1, 'first rep start');
    for (const r of a.reps) assert.deepEqual(failedIds(r), []);
  });

  it('does not credit slow relaxing after the set as a controlled last lowering', () => {
    const reps = [[1.5, 165, 40], [1.5, 40, 165], [0.5, 165, 165], [1.5, 165, 40], [1.5, 40, 165], [0.5, 165, 165]];
    const lastRep = [[1.5, 165, 40], [0.4, 40, 165], [3, 165, 178], [2, 178, 178]];
    const a = analyze('curl', S.curlFrames(S.angleCurve([[1, 165, 165], ...reps, ...lastRep])));
    assert.equal(a.summary.repCount, 3);
    assert.deepEqual(a.reps.map(failedIds), [[], [], ['slow_lowering']]);
    near(a.reps[2].eccentricSec, 0.4, 0.15, 'last rep lowering');
  });

  it('keeps tempo exact with long idle stretches before and after the set', () => {
    const curve = S.angleCurve([[4, 165, 165], ...[1, 2, 3].flatMap(() => [[1.5, 165, 40], [1.5, 40, 165], [0.5, 165, 165]]), [4, 165, 165]]);
    const a = analyze('curl', S.curlFrames(curve));
    assert.equal(a.summary.repCount, 3);
    for (const r of a.reps) {
      near(r.concentricSec, 1.5, 0.1, 'lift');
      near(r.eccentricSec, 1.5, 0.1, 'lower');
    }
  });

  it('keeps distance scaling stable when one frame has a glitched landmark', () => {
    const frames = S.curlFrames(S.repCurve({ top: 165, bottom: 40 }));
    const clean = analyze('curl', frames).cmPerPx;
    const glitched = structuredClone(frames);
    glitched[40].landmarks[27] = { x: 0.5, y: 2.5, z: 0, visibility: 0.99 }; // left ankle far off-screen
    near(analyze('curl', glitched).cmPerPx, clean, clean * 0.02, 'cm per px');
  });

  it('flags elbow drift', () => {
    const a = analyze('curl', S.curlFrames(S.repCurve({ top: 165, bottom: 40 }), { drift: 35 }));
    assert.ok(a.reps.every((r) => failedIds(r).includes('elbow_pinned')));
  });

  it('flags a dropped (fast) lowering phase', () => {
    const a = analyze('curl', S.curlFrames(S.repCurve({ top: 165, bottom: 40, second: 0.4 })));
    for (const r of a.reps) assert.deepEqual(failedIds(r), ['slow_lowering']);
  });

  it('timeline reports reps completed so far', () => {
    const a = analyze('curl', S.curlFrames(S.repCurve({ top: 165, bottom: 40 })));
    assert.equal(a.timeline[0].repsDone, 0);
    assert.equal(a.timeline.at(-1).repsDone, 3);
  });
});

describe('analyzeSession: squat', () => {
  it('passes deep, upright squats', () => {
    const a = analyze('squat', S.squatFrames(S.repCurve({ top: 172, bottom: 80 }), { lean: 30 }));
    assert.equal(a.side, 'right');
    assert.equal(a.summary.repCount, 3);
    assert.equal(a.summary.score, 100);
  });

  it('counts but fails a half squat on depth', () => {
    const a = analyze('squat', S.squatFrames(S.repCurve({ top: 172, bottom: 125 })));
    assert.equal(a.summary.repCount, 3);
    assert.ok(a.reps.every((r) => failedIds(r).includes('depth')));
  });

  it('flags excessive forward lean', () => {
    const a = analyze('squat', S.squatFrames(S.repCurve({ top: 172, bottom: 80 }), { lean: 65 }));
    assert.ok(a.reps.every((r) => failedIds(r).includes('chest_up')));
  });

  it('measures forward lean the same whichever way the lifter faces', () => {
    for (const lean of [30, 65]) {
      const frames = S.squatFrames(S.repCurve({ top: 172, bottom: 80 }), { lean });
      const [a, b] = [analyze('squat', frames), analyze('squat', S.mirror(frames))];
      assert.deepEqual(b.reps.map(failedIds), a.reps.map(failedIds));
      for (const [i, r] of b.reps.entries()) {
        near(r.metrics.torso.max, a.reps[i].metrics.torso.max, 1e-6, 'lean');
        assert.ok(r.metrics.torso.max > lean * 0.8, `forward lean is positive: ${r.metrics.torso.max}`);
      }
    }
  });
});

describe('analyzeSession: push-up', () => {
  it('passes full push-ups with a straight body', () => {
    const a = analyze('pushup', S.pushupFrames(S.repCurve({ top: 165, bottom: 80 })));
    assert.equal(a.summary.repCount, 3);
    assert.equal(a.summary.score, 100);
  });

  it('flags sagging hips', () => {
    const a = analyze('pushup', S.pushupFrames(S.repCurve({ top: 165, bottom: 80 }), { sag: 0.12 }));
    for (const r of a.reps) assert.deepEqual(failedIds(r), ['no_sag']);
  });

  it('flags piked hips', () => {
    const a = analyze('pushup', S.pushupFrames(S.repCurve({ top: 165, bottom: 80 }), { sag: -0.15 }));
    for (const r of a.reps) assert.deepEqual(failedIds(r), ['no_pike']);
  });
});

describe('analyzeSession: pull-up', () => {
  it('passes full, even pull-ups', () => {
    const a = analyze('pullup', S.pullupFrames(S.repCurve({ top: 170, bottom: 30 })));
    assert.equal(a.side, 'both');
    assert.equal(a.summary.repCount, 3);
    assert.equal(a.summary.score, 100);
  });

  it('flags chin not over the bar and an uneven pull', () => {
    const a = analyze('pullup', S.pullupFrames(S.repCurve({ top: 170, bottom: 70 }), { lag: 30 }));
    for (const r of a.reps) assert.deepEqual(failedIds(r).sort(), ['chin_over_bar', 'even_pull']);
  });

  it('grades pull-ups filmed from behind using the ears', () => {
    const good = analyze('pullup', S.pullupFrames(S.repCurve({ top: 170, bottom: 30 }), { head: 'back' }));
    assert.equal(good.summary.repCount, 3);
    assert.equal(good.summary.score, 100);
    const short = analyze('pullup', S.pullupFrames(S.repCurve({ top: 170, bottom: 70 }), { head: 'back' }));
    for (const r of short.reps) assert.deepEqual(failedIds(r), ['chin_over_bar']);
  });

  it('still counts reps when the head is never visible, and marks the chin check as not measured', () => {
    const a = analyze('pullup', S.pullupFrames(S.repCurve({ top: 170, bottom: 30 }), { head: 'none' }));
    assert.equal(a.coverage, 1);
    assert.equal(a.summary.repCount, 3);
    for (const r of a.reps) {
      assert.deepEqual(unmeasuredIds(r), ['chin_over_bar']);
      assert.deepEqual(failedIds(r), []);
      assert.equal(r.score, 100); // not penalised
    }
    const chin = a.summary.checks.find((c) => c.id === 'chin_over_bar');
    assert.deepEqual([chin.passed, chin.total, chin.unmeasured], [0, 0, 3]);
    assert.equal(a.summary.topFix, null);

    const payload = validateCoachPayload(buildCoachPayload(a, 178));
    assert.deepEqual(payload.checks.find((c) => c.id === 'chin_over_bar'), { id: 'chin_over_bar', passed: 0, total: 0 });
    assert.match(buildCoachPrompt(payload), /Chin over bar: not measured/);
  });

  it('warns when distances cannot be scaled', () => {
    const a = analyze('pullup', S.pullupFrames(S.repCurve({ top: 170, bottom: 30 })));
    assert.equal(a.cmPerPx, null);
    assert.ok(a.warnings.some((w) => w.includes('Distances')));
  });
});

describe('analyzeSession: partial lockout', () => {
  // Reps that stop 10° short of each exercise's lockout standard must still be
  // counted one by one (not merged into one long rep) and fail that standard.
  for (const [exerciseId, checkId, top, bottom, frames] of [
    ['curl', 'full_extension', 140, 40, S.curlFrames],
    ['squat', 'lockout', 150, 80, S.squatFrames],
    ['pushup', 'lockout', 145, 80, S.pushupFrames],
    ['pullup', 'dead_hang', 145, 30, S.pullupFrames],
  ]) {
    it(`${exerciseId}: counts each short rep and fails ${checkId}`, () => {
      const a = analyze(exerciseId, frames(S.repCurve({ top, bottom })));
      assert.equal(a.summary.repCount, 3);
      for (const r of a.reps) assert.deepEqual(failedIds(r), [checkId]);
    });
  }
});

describe('analyzeSession: robustness', () => {
  it('handles a video with no person in it', () => {
    const frames = Array.from({ length: 60 }, (_, i) => ({ t: i / 30, landmarks: null }));
    const a = analyze('curl', frames);
    assert.equal(a.coverage, 0);
    assert.equal(a.summary.repCount, 0);
    assert.equal(a.summary.score, null);
    assert.equal(a.summary.topFix, null);
    assert.equal(a.warnings.length, 2);
  });

  it('handles an empty frame list', () => {
    const a = analyze('squat', []);
    assert.equal(a.summary.repCount, 0);
    assert.equal(a.durationSec, 0);
  });

  it('bridges short tracking dropouts', () => {
    const frames = S.curlFrames(S.repCurve({ top: 165, bottom: 40 }));
    for (let i = 20; i < frames.length; i += 25) frames[i] = { ...frames[i], landmarks: null };
    const a = analyze('curl', frames);
    assert.equal(a.summary.repCount, 3);
    assert.ok(a.coverage > 0.9);
  });

  it('treats low-visibility joints as untracked', () => {
    const frames = S.curlFrames(S.repCurve({ top: 165, bottom: 40 })).map((f) => ({
      ...f,
      landmarks: f.landmarks.map((l) => ({ ...l, visibility: 0.2 })),
    }));
    assert.equal(analyze('curl', frames).coverage, 0);
  });

  it('leaves out distances and speeds that only a tracking glitch can produce', () => {
    // A small lifter whose whole skeleton jumps across the picture twice a second.
    const at = (scale, offset) => (l) => ({ ...l, x: l.x * scale + offset, y: l.y * scale + offset });
    const frames = S.curlFrames(S.repCurve({ top: 165, bottom: 40 }))
      .map((f, i) => ({ t: f.t, landmarks: f.landmarks.map(i % 15 ? at(0.05, 0) : at(0.05, 0.9)) }));
    const { summary } = analyze('curl', frames);
    assert.ok(summary.repCount > 0);
    assert.equal(summary.avgTravelCm, null);
    assert.ok(summary.avgPeakSpeedCmS < 1000, `${summary.avgPeakSpeedCmS} cm/s`);
  });

  it('sends the coach nothing the server would refuse for being out of range', () => {
    const a = analyze('curl', S.curlFrames(S.repCurve({ top: 165, bottom: 40 })));
    Object.assign(a.summary, { avgTravelCm: 1168, avgPeakSpeedCmS: 35038 });
    const payload = validateCoachPayload(buildCoachPayload(a, 178));
    assert.deepEqual([payload.avgTravelCm, payload.avgPeakSpeedCmS], [null, null]);
    assert.match(buildCoachPrompt(payload), /range of travel: not measured; average peak speed: not measured/);
  });

  it('skips distance measurement without a height', () => {
    const a = analyze('curl', S.curlFrames(S.repCurve({ top: 165, bottom: 40 })), null);
    assert.equal(a.cmPerPx, null);
    assert.equal(a.reps[0].travelCm, null);
    assert.equal(a.summary.avgTravelCm, null);
    assert.deepEqual(a.warnings, []);
  });

  it('rejects an unknown exercise', () => {
    assert.throws(() => analyze('juggling', []), /Unknown exercise/);
  });

  it('every check weight set sums to 100', () => {
    for (const id of ['curl', 'squat', 'pushup', 'pullup']) {
      assert.equal(getExercise(id).checks.reduce((s, c) => s + c.weight, 0), 100, id);
    }
  });
});
