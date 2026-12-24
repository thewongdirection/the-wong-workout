import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { angleFromVertical, jointAngle, mean, percentile, round, smooth } from '../public/js/geometry.js';
import { EXERCISE_IDS, sideIndices } from '../public/js/exercises.js';
import { cueCheck, frameIndexAt, wrapText } from '../public/js/overlay.js';
import { extensionFor, pickRecordingType } from '../public/js/recorder.js';
import { parseHeight } from '../public/js/units.js';

describe('geometry', () => {
  it('measures joint angles', () => {
    assert.equal(round(jointAngle({ x: 0, y: -1 }, { x: 0, y: 0 }, { x: 1, y: 0 })), 90);
    assert.equal(round(jointAngle({ x: 0, y: -1 }, { x: 0, y: 0 }, { x: 0, y: 1 })), 180);
    assert.ok(Number.isNaN(jointAngle({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 })));
  });

  it('measures a signed angle from vertical: right of vertical positive, left negative', () => {
    assert.equal(round(angleFromVertical({ x: 0, y: 0 }, { x: 0, y: -5 })), 0);
    assert.equal(round(angleFromVertical({ x: 0, y: 0 }, { x: 3, y: -3 })), 45);
    assert.equal(round(angleFromVertical({ x: 0, y: 0 }, { x: -3, y: -3 })), -45);
    assert.ok(Number.isNaN(angleFromVertical({ x: 1, y: 1 }, { x: 1, y: 1 })));
  });

  it('takes percentiles of finite values', () => {
    assert.equal(percentile([5, 1, NaN, 3, 2, 4], 0.5), 3);
    assert.equal(percentile([10, 20], 0.9), 19);
    assert.equal(percentile([7], 0.9), 7);
    assert.ok(Number.isNaN(percentile([NaN], 0.9)));
  });

  it('smooths while bridging NaN gaps', () => {
    assert.deepEqual(smooth([1, NaN, 3], 1), [1, 2, 3]);
    assert.ok(Number.isNaN(smooth([NaN, NaN], 1)[0]));
  });

  it('mean and round ignore non-finite values', () => {
    assert.equal(mean([1, NaN, 3]), 2);
    assert.ok(Number.isNaN(mean([])));
    assert.equal(round(NaN), null);
    assert.equal(round(1.26, 1), 1.3);
  });
});

describe('exercises', () => {
  it('maps body sides to BlazePose indices', () => {
    assert.deepEqual(sideIndices('left'), { shoulder: 11, elbow: 13, wrist: 15, hip: 23, knee: 25, ankle: 27, toe: 31 });
    assert.equal(sideIndices('right').knee, 26);
  });

  it('still lists the original four exercises', () => {
    for (const id of ['curl', 'squat', 'pushup', 'pullup']) assert.ok(EXERCISE_IDS.includes(id), id);
  });
});

describe('parseHeight', () => {
  it('accepts centimetres', () => assert.deepEqual(parseHeight({ unit: 'cm', cm: '178' }), { cm: 178, error: null }));
  it('treats an empty field as no height', () => assert.deepEqual(parseHeight({ unit: 'cm', cm: ' ' }), { cm: null, error: null }));
  it('converts feet and inches', () => assert.deepEqual(parseHeight({ unit: 'ftin', ft: '5', inches: '10' }), { cm: 177.8, error: null }));
  it('allows feet without inches', () => assert.equal(parseHeight({ unit: 'ftin', ft: '6', inches: '' }).cm, 182.9));
  it('rejects 12+ inches', () => assert.match(parseHeight({ unit: 'ftin', ft: '5', inches: '12' }).error, /0 to 11/));
  it('rejects out-of-range heights', () => assert.match(parseHeight({ unit: 'cm', cm: '20' }).error, /between/));
  it('rejects non-numbers', () => assert.match(parseHeight({ unit: 'cm', cm: 'tall' }).error, /number/));
});

describe('overlay frameIndexAt', () => {
  const frames = [0, 0.1, 0.2, 0.3].map((t) => ({ t }));
  it('finds the nearest frame', () => {
    assert.equal(frameIndexAt(frames, 0.14), 1);
    assert.equal(frameIndexAt(frames, 0.16), 2);
    assert.equal(frameIndexAt(frames, -1), 0);
    assert.equal(frameIndexAt(frames, 9), 3);
    assert.equal(frameIndexAt([], 1), -1);
  });
});

describe('overlay cue', () => {
  const check = (id, status, weight) => ({ id, status, weight, cue: `${id} cue` });

  it('shows the failed check that costs the most points, whatever its position', () => {
    const rep = { checks: [check('a', 'fail', 15), check('b', 'pass', 40), check('c', 'fail', 30), check('d', 'unmeasured', 35)] };
    assert.equal(cueCheck(rep).id, 'c');
    assert.equal(cueCheck({ checks: [check('a', 'pass', 20), check('b', 'unmeasured', 35)] }), null);
    assert.equal(cueCheck(undefined), null);
  });

  it('wraps long text to the width instead of squeezing it', () => {
    const ctx = { measureText: (t) => ({ width: t.length * 10 }) }; // 10 px per character
    const lines = wrapText(ctx, 'Keep your elbow pinned to your side; don’t let it drift forward.', 200);
    assert.deepEqual(lines, ['Keep your elbow', 'pinned to your side;', 'don’t let it drift', 'forward.']);
    assert.deepEqual(wrapText(ctx, 'Supercalifragilistic word', 100), ['Supercalifragilistic', 'word']);
  });
});

describe('recorder format choice', () => {
  it('prefers mp4, falls back to webm, or null', () => {
    assert.equal(pickRecordingType(() => true), 'video/mp4;codecs=avc1');
    assert.equal(pickRecordingType((t) => t.startsWith('video/webm')), 'video/webm;codecs=vp9');
    assert.equal(pickRecordingType(() => false), null);
    assert.equal(extensionFor('video/mp4'), 'mp4');
    assert.equal(extensionFor('video/webm'), 'webm');
  });
});
