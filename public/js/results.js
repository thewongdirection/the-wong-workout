// Puts a report (see report.js) on the results panel.

import { $, el } from './dom.js';
import { GOOD_SCORE } from './report.js';

/**
 * @param {import('./report.js').Report} report
 * @param {string} partsTitle heading of the rep or hold list
 * @param {(startT: number) => void} onPlayFrom called when a rep, hold or break is pressed
 */
export function renderReport(report, partsTitle, onPlayFrom) {
  $('score').textContent = report.score ?? '–';
  $('stats-hint').textContent = report.statsHint ?? '';
  $('stats').replaceChildren(...report.stats.map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))));
  $('warnings').replaceChildren(...report.warnings.map((w) => el('li', { textContent: w })));
  // With nothing to grade, the warning above explains why.
  for (const id of ['score-section', 'checks-section', 'coach-section', 'parts-section', 'save']) $(id).hidden = !report.hasWork;
  $('again').textContent = report.hasWork ? 'Grade another' : 'Try another video';
  $('again').className = report.hasWork ? 'ghost' : 'cta';
  $('checks').replaceChildren(...report.checks.map(checkRow));
  $('trend').textContent = report.trend ?? '';
  $('not-judged').textContent = report.notJudged ?? '';
  $('parts-title').textContent = partsTitle;
  $('parts').replaceChildren(...report.parts.map((part) => el('li', {}, partButton(part, onPlayFrom))));
  $('raw').textContent = JSON.stringify(report.raw, null, 2);
}

function checkRow({ label, tally, pct, weak, note }) {
  const bar = el('div');
  bar.style.width = `${pct ?? 0}%`;
  const row = el('li', { className: `check${pct === null ? ' unmeasured' : weak ? ' weak' : ''}` },
    el('div', { className: 'check-top' }, el('span', { textContent: label }), el('span', { textContent: tally })),
    el('div', { className: 'meter' }, bar));
  if (note) row.append(el('p', { textContent: note }));
  return row;
}

function partButton({ name, detail, startT, score, tags }, onPlayFrom) {
  const button = el('button', { type: 'button', className: 'part' },
    el('span', { className: 'n', textContent: name }),
    el('span', { className: 'hint', textContent: detail }));
  if (score !== null) button.append(el('span', { className: `s ${score >= GOOD_SCORE ? 'good' : 'bad'}`, textContent: String(score) }));
  if (tags.length) button.append(el('span', { className: 'detail' }, ...tags.map((t) => el('span', { className: `tag ${t.kind}`.trim(), textContent: t.text }))));
  button.addEventListener('click', () => onPlayFrom(startT));
  return button;
}

/** Claude's coaching, already validated by the coach contract. */
export function renderCoaching({ headline, strengths, fixes, nextSession }) {
  const labelled = (label, text) => el('p', {}, el('span', { className: 'label', textContent: `${label}: ` }), text);
  $('coach-out').replaceChildren(
    el('p', { className: 'coach-headline', textContent: headline }),
    ...(strengths.length ? [el('ul', {}, ...strengths.map((s) => el('li', { textContent: s })))] : []),
    ...fixes.map((f) => el('div', { className: 'fix' },
      el('b', { textContent: f.issue }), labelled('Cue', f.cue), ...(f.drill ? [labelled('Drill', f.drill)] : []))),
    ...(nextSession ? [labelled('Next session', nextSession)] : []));
}
