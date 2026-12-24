// What the exercise picker shows, worked out without the DOM: which exercise is
// selected, the recent ones, each row's quiet meta text, and search.

import { EXERCISES, getExercise } from './exercises.js';
import { MENU, searchExercises } from './menu.js';

export const DEFAULT_EXERCISE_ID = 'curl';
const RECENT_SHOWN = 4;
/** One more than is shown, because the selected exercise isn't repeated under "Recent". */
const RECENT_KEPT = RECENT_SHOWN + 1;

const isKnown = (id) => typeof id === 'string' && Object.hasOwn(EXERCISES, id);
const joinMeta = (...parts) => parts.filter(Boolean).join(' · ');
const beta = (exercise) => exercise.maturity === 'beta' && 'Beta';

/** A saved exercise id if it still exists, else the default. */
export const knownExerciseId = (id) => (isKnown(id) ? id : DEFAULT_EXERCISE_ID);

/** A saved recent list with everything unusable removed: unknown ids, repeats, or not a list at all. */
export const cleanRecent = (saved) => [...new Set(Array.isArray(saved) ? saved.filter(isKnown) : [])].slice(0, RECENT_KEPT);

/** The recent list, newest first, after using an exercise. */
export const addRecent = (recent, id) => cleanRecent([id, ...recent]);

/** The recent exercises to offer: the selected one is already on screen. */
export const recentChoices = (recent, currentId) =>
  recent.filter((id) => id !== currentId).slice(0, RECENT_SHOWN).map(getExercise);

/** Under the selected exercise's name, e.g. "Side view · Timed hold · Beta". */
export const choiceMeta = (exercise) =>
  joinMeta(exercise.view === 'side' ? 'Side view' : 'Front view', exercise.mode === 'hold' && 'Timed hold', beta(exercise));

/** Beside a row while browsing: only what differs from a side-view rep exercise. */
export const rowMeta = (exercise) =>
  joinMeta(exercise.view !== 'side' && 'Front view', exercise.mode === 'hold' && 'Hold', beta(exercise));

/** The tab to open on: the area the selected exercise is in. */
export const areaOf = (id) => MENU.find((area) => area.id === getExercise(id).area);

/**
 * The search results for what was typed, or null while there is nothing to search for
 * (blank or only punctuation), when the picker shows the browse view.
 */
export function searchView(query) {
  if (!/[\p{L}\p{N}]/u.test(query)) return null;
  const results = searchExercises(query);
  const message = results.length
    ? `${results.length} ${results.length === 1 ? 'match' : 'matches'}`
    : `No matches for “${query.trim()}”. Try another name, or clear the search to browse.`;
  return { message, rows: results.map((e) => ({ id: e.id, name: e.name, meta: `${e.area.name} › ${e.group.name}` })) };
}

/** The tab an arrow, Home or End key moves to, or null for any other key. */
export function nextTab(key, index, count) {
  const moves = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: count - 1 };
  return Object.hasOwn(moves, key) ? (moves[key] + count) % count : null;
}
