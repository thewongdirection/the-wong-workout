import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { THEME_KEY, normaliseTheme, themeAttribute, themeColorMedia } from '../public/js/theme.js';

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const read = (file) => readFile(path.join(PUBLIC, file), 'utf8');

/** styles.css without comments, split into the :root token block and everything else. */
async function readStyles() {
  const css = (await read('styles.css')).replace(/\/\*[\s\S]*?\*\//g, '');
  const [tokens] = css.match(/:root\{[^}]*\}/);
  return { tokens, rest: css.replace(tokens, '') };
}

describe('theme choice', () => {
  it('normalises stored values: only light and dark are explicit', () => {
    assert.equal(normaliseTheme('light'), 'light');
    assert.equal(normaliseTheme('dark'), 'dark');
    for (const v of [null, undefined, '', 'system', 'DARK', 'blue']) assert.equal(normaliseTheme(v), 'system');
  });

  it('maps a theme to the data-theme attribute, with none for system', () => {
    assert.deepEqual(['system', 'light', 'dark'].map(themeAttribute), [null, 'light', 'dark']);
  });

  it('selects the theme-color that matches the theme', () => {
    assert.equal(themeColorMedia('dark', 'system'), '(prefers-color-scheme: dark)');
    assert.equal(themeColorMedia('dark', 'dark'), 'all');
    assert.equal(themeColorMedia('light', 'dark'), 'not all');
  });
});

describe('theme-boot.js', () => {
  /** Run the boot script against a fake page; returns the data-theme it sets. */
  async function boot(getItem) {
    const dataset = {};
    vm.runInNewContext(await read('js/theme-boot.js'), { localStorage: { getItem }, document: { documentElement: { dataset } } });
    return dataset.theme ?? null;
  }

  it('agrees with theme.js on the storage key and the allowed values', async () => {
    for (const value of ['light', 'dark', 'system', 'DARK', '', null]) {
      const applied = await boot((key) => (key === THEME_KEY ? value : null));
      assert.equal(applied, themeAttribute(normaliseTheme(value)), String(value));
    }
  });

  it('follows the system when storage throws', async () => {
    assert.equal(await boot(() => { throw new Error('blocked'); }), null);
  });

  it('is loaded render-blocking in <head>, before the stylesheet', async () => {
    const head = (await read('index.html')).split('</head>')[0];
    const script = head.indexOf('<script src="js/theme-boot.js"></script>');
    assert.ok(script > 0);
    assert.ok(script < head.indexOf('<link rel="stylesheet"'));
  });
});

describe('page markup and styles', () => {
  it('has nothing inline that the CSP would block', async () => {
    const html = await read('index.html');
    for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      assert.match(attrs, /\bsrc=/);
      assert.equal(body.trim(), '');
    }
    assert.doesNotMatch(html, /<style\b/i);
    assert.doesNotMatch(html, /\sstyle\s*=/i);
    assert.doesNotMatch(html, /\son\w+\s*=/i);
  });

  it('offers system, light and dark, with system the default', async () => {
    const inputs = (await read('index.html')).match(/<input[^>]*name="theme"[^>]*>/g);
    assert.deepEqual(inputs.map((i) => i.match(/value="(\w+)"/)[1]), ['system', 'light', 'dark']);
    assert.deepEqual(inputs.map((i) => /\bchecked\b/.test(i)), [true, false, false]);
  });

  it('keeps every colour in the :root token block', async () => {
    const { rest } = await readStyles();
    const named = 'black|white|red|green|blue|gr[ae]y|silver|orange|yellow|purple|pink|navy|teal|brown|gold|tomato|coral|crimson';
    const values = [...rest.matchAll(/:([^:;{}]+)(?=[;}])/g)].map((m) => m[1]);
    assert.ok(values.length > 100, 'expected to find the declarations');
    const literal = new RegExp(`#[0-9a-f]{3,8}\\b|\\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|light-dark)\\(|(?<![\\w-])(?:${named})(?![\\w-])`, 'i');
    for (const value of values) assert.doesNotMatch(value, literal);
  });

  it('draws the edges of controls at 3:1 or more in both themes', async () => {
    const { tokens } = await readStyles();
    const colors = (name) => tokens.match(new RegExp(`--${name}:light-dark\\((#\\w{6}),(#\\w{6})\\)`)).slice(1);
    const luminance = (hex) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    for (const behind of ['bg', 'surface']) {
      colors('line-strong').forEach((color, theme) => {
        const ratio = contrast(luminance(color), luminance(colors(behind)[theme]));
        assert.ok(ratio >= 3, `${color} on --${behind}: ${ratio.toFixed(2)}`);
      });
    }
  });

  it('repeats the --bg token exactly in the theme-color metas and the manifest', async () => {
    const { tokens } = await readStyles();
    const [, light, dark] = tokens.match(/--bg:light-dark\((#\w+),(#\w+)\)/);
    const html = await read('index.html');
    for (const [scheme, color] of [['light', light], ['dark', dark]]) {
      assert.ok(html.includes(`<meta name="theme-color" media="(prefers-color-scheme: ${scheme})" content="${color}" data-scheme="${scheme}">`), scheme);
    }
    const manifest = JSON.parse(await read('manifest.webmanifest'));
    assert.deepEqual([manifest.background_color, manifest.theme_color], [light, light]);
  });

  it('uses only tokens that exist, so removed ones (--band, --sel, --card) stay gone', async () => {
    const { tokens } = await readStyles();
    const defined = new Set([...tokens.matchAll(/(--[\w-]+):/g)].map((m) => m[1]));
    const scripts = (await readdir(path.join(PUBLIC, 'js'), { recursive: true }))
      .filter((f) => f.endsWith('.js'))
      .map((f) => `js/${f}`);
    for (const file of ['index.html', 'styles.css', ...scripts]) {
      const text = await read(file);
      for (const [, name] of text.matchAll(/var\(\s*(--[\w-]+)/g)) assert.ok(defined.has(name), `${file}: ${name}`);
      assert.doesNotMatch(text, /--(?:band|band-ink|sel|card)\b/, file);
    }
  });
});
