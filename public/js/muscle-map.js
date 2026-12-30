// The muscle map on the results screen: a front and a back figure with the muscles
// an exercise works filled in, and the same in words. Loaded once there are results.

import { $, el, svg } from './dom.js';
import { musclesFor } from './muscle-data.js';
import { BODY, MUSCLE_PATHS, VIEW_BOX } from './muscle-paths.js';

/** Which muscles to fill in and what to say about them; null without data for the exercise. */
export function describeMuscles(exerciseId) {
  const muscles = musclesFor(exerciseId);
  if (!muscles) return null;
  const { main, also } = muscles;
  return {
    roles: Object.fromEntries([...also.map((m) => [m, 'also']), ...main.map((m) => [m, 'main'])]),
    lines: [
      { role: 'main', label: 'Mainly', text: main.join(', ') },
      ...(also.length ? [{ role: 'also', label: 'Also', text: also.join(', ') }] : []),
    ],
  };
}

function figure(side, roles) {
  const { body, head, ears, accents } = BODY[side];
  const shape = (className) => (d) => svg('path', { class: className, d });
  // The words beside the map say the same, so a screen reader skips the drawing.
  return svg('svg', { viewBox: VIEW_BOX, 'aria-hidden': 'true' },
    ...[body, ...ears, head].map(shape('body')),
    ...accents.map(shape('accent')),
    ...Object.entries(MUSCLE_PATHS[side]).flatMap(([muscle, paths]) => paths.map(shape(`muscle ${roles[muscle] ?? ''}`.trim()))));
}

/** Show the muscles of an exercise, or hide the section when we have no data for it. */
export function renderMuscleMap(exerciseId) {
  const muscles = describeMuscles(exerciseId);
  $('muscles-section').hidden = !muscles;
  if (!muscles) return;
  $('muscle-figures').replaceChildren(figure('front', muscles.roles), figure('back', muscles.roles));
  $('muscle-list').replaceChildren(...muscles.lines.map(({ role, label, text }) =>
    el('li', { className: role }, el('strong', { textContent: `${label}: ` }), text)));
}
