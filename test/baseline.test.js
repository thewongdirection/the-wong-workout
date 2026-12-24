import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { analyzeSession } from '../public/js/analyze.js';
import { BASELINE_CASES, comparable } from './helpers/baseline-cases.js';
import { SIZE } from './helpers/synthetic.js';

const baseline = JSON.parse(await readFile(new URL('./fixtures/calibrated-baseline.json', import.meta.url), 'utf8'));

describe('the four calibrated exercises analyse exactly as before patterns were introduced', () => {
  it('has an expected result for every case', () => assert.deepEqual(Object.keys(BASELINE_CASES), Object.keys(baseline)));

  for (const [name, [exerciseId, frames]] of Object.entries(BASELINE_CASES)) {
    it(name, () => {
      const analysis = analyzeSession({ frames, width: SIZE, height: SIZE, exerciseId, heightCm: 178 });
      assert.deepEqual(comparable(analysis), baseline[name]);
    });
  }
});
