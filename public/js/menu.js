// What an exercise picker needs: the area → group → exercise tree and search.
// Pure data and functions, no DOM.

import { CATALOGUE } from './catalogue.js';
import { EXERCISES } from './exercises.js';

/**
 * @typedef {object} ExerciseSummary
 * @property {string} id
 * @property {string} name
 * @property {'reps'|'hold'} mode counted reps, or a timed hold
 * @property {'side'|'front'} view where to film from
 * @property {string} setup one or two sentences on how to film it
 * @property {'calibrated'|'beta'} maturity
 * @property {string|null} equipment
 * @property {boolean} alternating left and right take turns; one rep is a full left-right cycle
 * @property {{id: string, name: string}} area
 * @property {{id: string, name: string}} group
 */

/**
 * The menu, in display order. Group ids are unique across areas, and every group
 * has one mode, so holds can be shown differently.
 * @type {{id: string, name: string, groups: {id: string, name: string, mode: 'reps'|'hold', exerciseIds: string[]}[]}[]}
 */
export const MENU = CATALOGUE.map((area) => ({
  id: area.id,
  name: area.name,
  groups: area.groups.map((group) => ({
    id: group.id,
    name: group.name,
    mode: EXERCISES[group.exercises[0].id].mode,
    exerciseIds: group.exercises.map((e) => e.id),
  })),
}));

const SUMMARIES = MENU.flatMap((area) => area.groups.flatMap((group) => group.exerciseIds.map((id) => {
  const { name, mode, view, setup, maturity, equipment, alternating } = EXERCISES[id];
  return Object.freeze({
    id, name, mode, view, setup, maturity, equipment, alternating,
    area: { id: area.id, name: area.name },
    group: { id: group.id, name: group.name },
  });
})));

/** Every exercise in menu order. @returns {ExerciseSummary[]} */
export function listExercises() {
  return [...SUMMARIES];
}

/** Lowercase words without accents or punctuation: "Press-ups" → "press ups". */
const normalize = (text) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const compact = (text) => text.replaceAll(' ', '');

/** Names to match per exercise: the normalised name first, then its aliases. */
const SEARCH_TERMS = SUMMARIES.map((exercise) => ({
  exercise,
  terms: [exercise.name, ...EXERCISES[exercise.id].aliases].map(normalize),
}));

/** 0 = exact, 1 = starts with it, 2 = a word starts with it, 3 = contains it, Infinity = no match. Spaces and hyphens are optional. */
function matchRank(term, query) {
  if (compact(term) === compact(query)) return 0;
  if (compact(term).startsWith(compact(query))) return 1;
  if (` ${term}`.includes(` ${query}`)) return 2;
  return compact(term).includes(compact(query)) ? 3 : Infinity;
}

/**
 * Find exercises by name or alias, ignoring case, accents, hyphens and spaces.
 * Best matches first: exact, then prefix, word start, substring; a match on the name
 * beats the same match on an alias, and ties keep menu order.
 * An empty query returns every exercise.
 * @param {string} query
 * @returns {ExerciseSummary[]}
 */
export function searchExercises(query) {
  const q = normalize(query);
  if (!q) return listExercises();
  return SEARCH_TERMS
    .map(({ exercise, terms }) => ({ exercise, rank: Math.min(...terms.map((t, i) => matchRank(t, q) + (i ? 0.5 : 0))) }))
    .filter(({ rank }) => rank < Infinity)
    .sort((a, b) => a.rank - b.rank)
    .map(({ exercise }) => exercise);
}
