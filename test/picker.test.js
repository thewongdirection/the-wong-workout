import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_EXERCISE_ID, addRecent, areaOf, choiceMeta, cleanRecent, knownExerciseId, maturityNote, nextTab, recentChoices, rowMeta, searchView,
} from '../public/js/exercise-choice.js';
import { EXERCISE_IDS, getExercise } from '../public/js/exercises.js';
import { MENU } from '../public/js/menu.js';
import { wordingFor } from '../public/js/wording.js';

describe('the remembered exercise', () => {
  it('is kept while it exists and falls back to the default otherwise', () => {
    assert.equal(knownExerciseId('plank'), 'plank');
    for (const id of ['removedexercise', 'constructor', '', null, undefined, 7, ['plank']]) {
      assert.equal(knownExerciseId(id), DEFAULT_EXERCISE_ID, String(id));
    }
    assert.ok(EXERCISE_IDS.includes(DEFAULT_EXERCISE_ID));
  });
});

describe('recent exercises', () => {
  it('puts the latest first without repeating it', () => {
    assert.deepEqual(addRecent(['squat', 'plank', 'curl'], 'plank'), ['plank', 'squat', 'curl']);
    assert.deepEqual(addRecent([], 'curl'), ['curl']);
  });

  it('drops unknown ids, repeats and anything that is not a list', () => {
    assert.deepEqual(cleanRecent(['gone', 'squat', 'toString', null, 'squat', 3, 'curl']), ['squat', 'curl']);
    for (const saved of [undefined, null, 'squat', { 0: 'squat' }]) assert.deepEqual(cleanRecent(saved), []);
  });

  it('offers at most four, leaving out the selected one, however many are used', () => {
    const recent = EXERCISE_IDS.slice(0, 9).reduce(addRecent, []);
    assert.deepEqual(recentChoices(recent, recent[0]).map((e) => e.id), recent.slice(1, 5));
    assert.equal(recentChoices(recent, 'plank').length, 4);
    assert.deepEqual(recentChoices(['curl'], 'curl'), []);
  });
});

describe('picker rows and tabs', () => {
  it('describes the selected exercise', () => {
    const meta = (id) => choiceMeta(getExercise(id));
    assert.equal(meta('squat'), 'Side view');
    assert.equal(meta('pullup'), 'Front view');
    assert.equal(meta('plank'), 'Side view · Timed hold · Beta');
  });

  it('shows only what is out of the ordinary beside a row', () => {
    const meta = (id) => rowMeta(getExercise(id));
    assert.equal(meta('squat'), '');
    assert.equal(meta('plank'), '');
    assert.equal(meta('sumosquat'), 'Front view');
  });

  it('names the exercises that are not beta, once, under the list', () => {
    assert.equal(maturityNote(), 'Push-up, Pull-up, Bicep curl and Squat are the most tested. The rest are beta: their form checks are estimates.');
  });

  it('opens on the area that lists the selected exercise', () => {
    for (const id of EXERCISE_IDS) {
      assert.ok(areaOf(id).groups.some((g) => g.exerciseIds.includes(id)), id);
    }
    assert.equal(areaOf('hundred'), MENU.find((a) => a.name === 'Pilates'));
  });

  it('moves between tabs with the arrow keys, wrapping round, and Home and End', () => {
    assert.equal(nextTab('ArrowRight', 0, 5), 1);
    assert.equal(nextTab('ArrowRight', 4, 5), 0);
    assert.equal(nextTab('ArrowLeft', 0, 5), 4);
    assert.equal(nextTab('Home', 3, 5), 0);
    assert.equal(nextTab('End', 1, 5), 4);
    for (const key of ['Tab', 'Enter', 'ArrowDown', 'toString']) assert.equal(nextTab(key, 1, 5), null);
  });
});

describe('picker search', () => {
  it('shows the browse view until there is a letter or digit to look for', () => {
    for (const query of ['', '   ', '-', '›!']) assert.equal(searchView(query), null, query);
  });

  it('lists matches, best first, with where each one lives', () => {
    const { message, rows } = searchView('front squat');
    assert.deepEqual(rows[0], { id: 'frontsquat', name: 'Front squat', meta: 'Lower body › Squat & lunge' });
    assert.equal(message, rows.length === 1 ? '1 match' : `${rows.length} matches`);
  });

  it('says so when nothing matches', () => {
    const { message, rows } = searchView(' zzz ');
    assert.deepEqual(rows, []);
    assert.match(message, /^No matches for “zzz”/);
  });
});

describe('wording', () => {
  it('has the same words for both modes, and never mentions reps for a hold', () => {
    const [reps, hold] = ['squat', 'plank'].map((id) => wordingFor(getExercise(id)));
    assert.deepEqual(Object.keys(hold), Object.keys(reps));
    for (const text of Object.values(hold)) assert.doesNotMatch(text, /\breps?\b/i);
    assert.equal(hold.grade, 'Grade my hold');
  });
});
