import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { EXERCISE_IDS } from '../public/js/exercises.js';
import { EXERCISE_MUSCLES, musclesFor, NO_MUSCLE_DATA } from '../public/js/muscle-data.js';
import { describeMuscles, renderMuscleMap } from '../public/js/muscle-map.js';
import { BODY, MUSCLE_PATHS } from '../public/js/muscle-paths.js';

/** Just enough of a page for renderMuscleMap: elements that keep their attributes and children. */
function fakePage(...ids) {
  const node = (tag) => ({
    tag, attributes: {}, children: [],
    setAttribute(name, value) { this.attributes[name] = value; },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
  });
  const page = Object.fromEntries(ids.map((id) => [id, node('div')]));
  globalThis.document = { getElementById: (id) => page[id], createElement: node, createElementNS: (_, tag) => node(tag) };
  return page;
}

const drawn = new Set(Object.values(MUSCLE_PATHS).flatMap(Object.keys));

describe('muscle data', () => {
  it('covers every exercise exactly once: with muscles, or listed as having no data', () => {
    assert.deepEqual([...Object.keys(EXERCISE_MUSCLES), ...NO_MUSCLE_DATA].sort(), [...EXERCISE_IDS].sort());
  });

  it('names at least one main muscle each, only muscles the map can draw, and none twice', () => {
    for (const [id, { source, main, also }] of Object.entries(EXERCISE_MUSCLES)) {
      for (const s of [source].flat()) assert.match(s, /^[a-z0-9-]+$/, id);
      assert.ok(main.length > 0, id);
      for (const muscle of [...main, ...also]) assert.ok(drawn.has(muscle), `${id}: ${muscle}`);
      assert.equal(new Set([...main, ...also]).size, main.length + also.length, id);
    }
  });

  it('has nothing for an unknown id or a property every object has', () => {
    for (const id of ['nosuch', 'constructor', 'toString']) assert.equal(musclesFor(id), null);
  });
});

describe('muscle map', () => {
  it('tells main muscles from helping ones', () => {
    assert.deepEqual(describeMuscles('pullup'), {
      roles: { Biceps: 'also', Trapezius: 'also', Back: 'main' },
      lines: [{ role: 'main', label: 'Mainly', text: 'Back' }, { role: 'also', label: 'Also', text: 'Biceps, Trapezius' }],
    });
  });

  it('leaves the second line out when no other muscle helps', () => {
    assert.deepEqual(describeMuscles('crunch').lines.map((l) => l.role), ['main']);
  });

  it('shows no map for an exercise without data', () => {
    for (const id of NO_MUSCLE_DATA) assert.equal(describeMuscles(id), null, id);
  });

  it('fills in the right muscles on both figures, and hides again without data', (t) => {
    t.after(() => delete globalThis.document);
    const page = fakePage('muscles-section', 'muscle-figures', 'muscle-list');
    const filled = (figure, role) => figure.children.filter((c) => c.attributes.class === `muscle ${role}`).map((c) => c.attributes.d);

    renderMuscleMap('pullup');
    const [front, back] = page['muscle-figures'].children;
    assert.equal(page['muscles-section'].hidden, false);
    assert.deepEqual(filled(front, 'main'), []); // the back muscles don't show from the front
    assert.deepEqual(filled(back, 'main'), MUSCLE_PATHS.back.Back);
    assert.deepEqual(filled(front, 'also').sort(), [...MUSCLE_PATHS.front.Biceps, ...MUSCLE_PATHS.front.Trapezius].sort());

    renderMuscleMap('squat');
    assert.equal(page['muscle-figures'].children.length, 2); // replaced, not added to
    renderMuscleMap('hundred');
    assert.equal(page['muscles-section'].hidden, true);
  });

  it('draws both sides from plain path data', () => {
    for (const side of ['front', 'back']) {
      const { body, head, ears, accents } = BODY[side];
      for (const d of [body, head, ...ears, ...accents, ...Object.values(MUSCLE_PATHS[side]).flat()]) assert.match(d, /^M[\d\s.,A-Za-z-]+$/);
    }
  });

  it('credits MoveKit where the map is shown and in the notices', async () => {
    const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
    const section = html.slice(html.indexOf('id="muscles-section"'), html.indexOf('id="warnings"'));
    // As text: the page links nothing off-site (see server.test.js).
    for (const credit of ['MoveKit (https://movekit.com)', 'CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)']) assert.ok(section.includes(credit), credit);
    const notices = await readFile(new URL('../THIRD_PARTY_NOTICES.md', import.meta.url), 'utf8');
    assert.ok(notices.includes('CC BY 4.0') && notices.includes('Copyright (c) 2026 MoveKit'));
  });
});
