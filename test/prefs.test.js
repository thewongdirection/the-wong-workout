import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { loadPrefs, savePrefs } from '../public/js/prefs.js';

/** Make `value` the only thing in localStorage. */
function stored(value) {
  globalThis.localStorage = { getItem: () => value, setItem: (_, v) => (value = v) };
}
afterEach(() => delete globalThis.localStorage);

describe('saved setup', () => {
  it('comes back as it was saved', () => {
    stored(null);
    savePrefs({ exercise: 'plank', recent: ['plank'] });
    assert.deepEqual(loadPrefs(), { exercise: 'plank', recent: ['plank'] });
  });

  it('is empty when nothing usable is stored', () => {
    for (const value of [null, 'null', '5', 'true', '"squat"', '["squat"]', '{broken']) {
      stored(value);
      assert.deepEqual(loadPrefs(), {}, String(value));
    }
  });

  it('is empty when storage is blocked', () => assert.deepEqual(loadPrefs(), {}));
});
