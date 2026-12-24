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

/** What to match per exercise: its name, its other names, and what finds its whole group or area. All normalised. */
const SEARCH_TERMS = CATALOGUE.flatMap((area) => area.groups.flatMap((group) => {
  const categories = [area, group].flatMap(({ name, keywords = [] }) => [name, ...keywords]).map(normalize);
  return group.exercises.map(({ id }) => ({
    exercise: SUMMARIES.find((e) => e.id === id),
    name: normalize(EXERCISES[id].name),
    aliases: EXERCISES[id].aliases.map(normalize),
    categories,
  }));
}));

/** Shorter queries match across a word break by accident: "rdl" is in "forward lunge". */
const MIN_CROSS_WORD_LENGTH = 4;
/** Nor should one or two letters bring up a whole area. */
const MIN_CATEGORY_LENGTH = 3;

/** 0 = exact, 1 = starts with it, 2 = a word starts with it, 3 = contains it, Infinity = no match. Spaces and hyphens are optional. */
function matchRank(term, query) {
  if (compact(term) === compact(query)) return 0;
  if (compact(term).startsWith(compact(query))) return 1;
  if (` ${term}`.includes(` ${query}`)) return 2;
  const crossWord = compact(query).length >= MIN_CROSS_WORD_LENGTH && compact(term).includes(compact(query));
  return crossWord || term.includes(query) ? 3 : Infinity;
}

const EXACT_ALIAS = 0.5;
const ALIAS = 10;
const CATEGORY = 20;

/** Lower is better: an exact name or alias, then the rest of the names, then of the aliases, then the group or area. */
function searchRank({ name, aliases, categories }, query) {
  const alias = Math.min(...aliases.map((a) => matchRank(a, query)));
  const inCategory = query.length >= MIN_CATEGORY_LENGTH && categories.some((c) => c.startsWith(query));
  return Math.min(matchRank(name, query), alias === 0 ? EXACT_ALIAS : ALIAS + alias, inCategory ? CATEGORY : Infinity);
}

/**
 * Find exercises by name, alias, or the group or area they are in, ignoring case,
 * accents, hyphens and spaces. Best matches first (see searchRank); ties keep menu order.
 * An empty query returns every exercise.
 * @param {string} query
 * @returns {ExerciseSummary[]}
 */
export function searchExercises(query) {
  const q = normalize(query);
  if (!q) return listExercises();
  return SEARCH_TERMS
    .map((terms) => ({ exercise: terms.exercise, rank: searchRank(terms, q) }))
    .filter(({ rank }) => rank < Infinity)
    .sort((a, b) => a.rank - b.rank)
    .map(({ exercise }) => exercise);
}
