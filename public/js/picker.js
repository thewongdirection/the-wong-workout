// The exercise picker: a modal <dialog> to search or browse the catalogue, one body
// area at a time. The browser supplies the focus trap, Esc and the inert page behind.

import { $, el } from './dom.js';
import { areaOf, maturityNote, nextTab, recentChoices, rowMeta, searchView } from './exercise-choice.js';
import { getExercise } from './exercises.js';
import { MENU } from './menu.js';

/**
 * Wire up the "Change" button and the dialog.
 * @param {() => {id: string, recent: string[]}} current the selected exercise and the recent ones
 * @param {(id: string) => void} onChoose called once the dialog has closed on a choice
 */
export function initPicker({ current, onChoose }) {
  const dialog = $('picker');
  const search = $('picker-search');
  const tabs = MENU.map((area) => el('button', { type: 'button', role: 'tab', id: `tab-${area.id}`, textContent: area.name }));
  let selectedId = null;

  const choose = (id) => {
    dialog.close();
    onChoose(id);
  };

  /** Exercises as a list of buttons; each row is {id, name, meta}. */
  const rowList = (rows) => el('ul', { className: 'picks' }, ...rows.map(({ id, name, meta }) => {
    const button = el('button', { type: 'button', className: 'pick', ariaCurrent: id === selectedId ? 'true' : null },
      el('span', { textContent: name }), el('small', { textContent: meta }));
    button.addEventListener('click', () => choose(id));
    return el('li', {}, button);
  }));

  function showArea(area) {
    tabs.forEach((tab, i) => {
      const active = MENU[i] === area;
      tab.ariaSelected = String(active);
      tab.tabIndex = active ? 0 : -1;
      if (active) tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    const panel = $('picker-panel');
    panel.setAttribute('aria-labelledby', `tab-${area.id}`);
    panel.replaceChildren(...area.groups.map((group) => el('section', {},
      el('h3', { textContent: group.name }),
      rowList(group.exerciseIds.map(getExercise).map((e) => ({ id: e.id, name: e.name, meta: rowMeta(e) }))))));
  }

  /** Show the area a tab stands for, from its first exercise if the list was scrolled down. */
  function selectTab(i) {
    showArea(MENU[i]);
    const body = $('picker-body');
    body.scrollTop = Math.min(body.scrollTop, $('picker-panel').offsetTop - $('picker-tabs').offsetHeight);
  }

  function showRecent(recent) {
    const choices = recentChoices(recent, selectedId);
    $('picker-recent').hidden = !choices.length;
    $('picker-recent-list').replaceChildren(...choices.map((exercise) => {
      const button = el('button', { type: 'button', className: 'pill', textContent: exercise.name });
      button.addEventListener('click', () => choose(exercise.id));
      return el('li', {}, button);
    }));
  }

  function showSearch() {
    const view = searchView(search.value);
    $('picker-browse').hidden = view !== null;
    $('picker-status').textContent = view?.message ?? '';
    $('picker-results').replaceChildren(...(view?.rows.length ? [rowList(view.rows)] : []));
    $('picker-note').hidden = view?.rows.length === 0;
    $('picker-body').scrollTop = 0;
  }

  function open() {
    const { id, recent } = current();
    selectedId = id;
    search.value = '';
    dialog.showModal();
    showArea(areaOf(id));
    showRecent(recent);
    showSearch();
    $('picker-panel').querySelector('[aria-current]').scrollIntoView({ block: 'center' });
    // Typing straight away is handy with a keyboard; on a phone it would cover the list with one.
    if (matchMedia('(pointer: fine)').matches) search.focus();
    else tabs.find((tab) => tab.tabIndex === 0).focus({ preventScroll: true });
  }

  $('picker-note').textContent = maturityNote();
  $('picker-tabs').append(...tabs);
  tabs.forEach((tab, i) => {
    tab.setAttribute('aria-controls', 'picker-panel');
    tab.addEventListener('click', () => selectTab(i));
    tab.addEventListener('keydown', (e) => {
      const next = nextTab(e.key, i, tabs.length);
      if (next === null) return;
      e.preventDefault();
      selectTab(next);
      tabs[next].focus();
    });
  });
  search.addEventListener('input', showSearch);
  search.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      $($('picker-browse').hidden ? 'picker-results' : 'picker-panel').querySelector('.pick')?.focus();
    }
    if (e.key !== 'Enter') return;
    e.preventDefault(); // or the same key press would go on to press "Change", which gets the focus back
    const top = searchView(search.value)?.rows[0];
    if (top) choose(top.id);
  });
  $('picker-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close(); // the backdrop: the dialog's content fills it
  });
  $('change').addEventListener('click', open);
  dialog.addEventListener('close', () => $('change').focus()); // Safari doesn't focus clicked buttons, so can't restore it itself
}
