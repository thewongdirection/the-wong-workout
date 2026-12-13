import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const read = (file) => readFile(path.join(PUBLIC, file), 'utf8');

describe('page and script stay in step', () => {
  it('every element id app.js looks up exists once in index.html', async () => {
    const [html, app] = await Promise.all([read('index.html'), read('js/app.js')]);
    const used = new Set([...app.matchAll(/\$\('([\w-]+)'\)/g)].map((m) => m[1]));
    // ids passed through loops, e.g. for (const id of ['setup', 'progress']) $(id)
    for (const m of app.matchAll(/of \[([^\]]+)\]\) \$\(id\)/g)) {
      for (const id of m[1].matchAll(/'([\w-]+)'/g)) used.add(id[1]);
    }
    assert.ok(used.size > 20, 'expected to find the ids app.js uses');
    for (const id of used) {
      assert.equal(html.split(`id="${id}"`).length - 1, 1, `#${id} should appear exactly once`);
    }
  });
});
