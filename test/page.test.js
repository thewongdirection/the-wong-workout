import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { QUALITY } from '../public/js/models.js';

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const read = (file) => readFile(path.join(PUBLIC, file), 'utf8');

/** Every script of the app as [file, source]. */
async function scripts() {
  const files = (await readdir(path.join(PUBLIC, 'js'), { recursive: true })).filter((f) => f.endsWith('.js'));
  return Promise.all(files.map(async (f) => [f, await read(`js/${f}`)]));
}

/** The element ids a script looks up with $(). */
function idsUsed(source) {
  const ids = new Set([...source.matchAll(/\$\('([\w-]+)'\)/g)].map((m) => m[1]));
  // ids passed through loops, e.g. for (const id of ['setup', 'progress']) $(id)
  for (const m of source.matchAll(/of \[([^\]]+)\]\) \$\(id\)/g)) {
    for (const id of m[1].matchAll(/'([\w-]+)'/g)) ids.add(id[1]);
  }
  return ids;
}

const timesInPage = (html, id) => html.split(`id="${id}"`).length - 1;

describe('page and scripts stay in step', () => {
  it('every element id a script looks up exists once in index.html', async () => {
    const html = await read('index.html');
    const used = new Map((await scripts()).map(([file, source]) => [file, idsUsed(source)]));
    for (const file of ['app.js', 'picker.js', 'results.js']) assert.ok(used.get(file).size > 5, `expected to find the ids ${file} uses`);
    for (const [file, ids] of used) {
      for (const id of ids) assert.equal(timesInPage(html, id), 1, `${file}: #${id} should appear exactly once`);
    }
  });

  it('every id a label refers to exists', async () => {
    const html = await read('index.html');
    const refs = [...html.matchAll(/aria-(?:labelledby|controls|describedby)="([^"]+)"/g)].flatMap((m) => m[1].split(' '));
    assert.ok(refs.length > 3);
    for (const id of refs) assert.equal(timesInPage(html, id), 1, `#${id}`);
  });

  it('preloads exactly the scripts the page starts with', async () => {
    const needed = new Set();
    const visit = async (file) => {
      if (needed.has(file)) return;
      needed.add(file);
      const source = await read(file);
      for (const [, from] of source.matchAll(/^(?:import|export)\b[^;]*?from '(\.[^']+)'/gm)) await visit(path.posix.join(path.posix.dirname(file), from));
    };
    await visit('js/app.js');
    const listed = [...(await read('index.html')).matchAll(/rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual([...listed].sort(), [...needed].sort());
    assert.ok(!listed.includes('js/pose.js')); // loaded once there is a video
  });

  it('starts on the more accurate tracking, on every device', async () => {
    const checked = [...(await read('index.html')).matchAll(/name="quality" value="(\w+)" checked/g)].map((m) => m[1]);
    assert.deepEqual(checked, ['best']);
  });

  it('describes the faster tracking as it is', async () => {
    assert.ok((await read('index.html')).includes('Faster checks half as many frames.'));
    assert.equal(QUALITY.fast.fps, QUALITY.best.fps / 2);
  });

  it('builds the page from elements and text, never from HTML strings', async () => {
    for (const [file, source] of await scripts()) {
      assert.doesNotMatch(source, /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/, file);
    }
  });
});
