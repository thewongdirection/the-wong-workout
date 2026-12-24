// The theme switch: System (default), Light or Dark. A saved choice is applied
// before first paint by theme-boot.js; this module keeps the page in step after that.

export const THEME_KEY = 'wong-workout:theme';
const EXPLICIT = ['light', 'dark'];

/** The theme for a stored or chosen value; anything unknown means 'system'. */
export const normaliseTheme = (value) => (EXPLICIT.includes(value) ? value : 'system');

/** The `data-theme` attribute (and stored value) for a theme, or null for none. */
export const themeAttribute = (theme) => (theme === 'system' ? null : theme);

/** The `media` that makes the browser use the theme-color <meta> of the right scheme. */
export function themeColorMedia(scheme, theme) {
  if (theme === 'system') return `(prefers-color-scheme: ${scheme})`;
  return scheme === theme ? 'all' : 'not all';
}

function readTheme() {
  try {
    return normaliseTheme(localStorage.getItem(THEME_KEY));
  } catch {
    return 'system';
  }
}

function saveTheme(theme) {
  try {
    const value = themeAttribute(theme);
    if (value) localStorage.setItem(THEME_KEY, value);
    else localStorage.removeItem(THEME_KEY);
  } catch { /* storage unavailable: the choice lasts for this visit */ }
}

function applyTheme(theme) {
  const root = document.documentElement;
  const value = themeAttribute(theme);
  if (value) root.dataset.theme = value;
  else delete root.dataset.theme;
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    meta.media = themeColorMedia(meta.dataset.scheme, theme);
  }
}

/** Show the current theme in the switch and follow changes to it. */
export function initTheme() {
  const theme = readTheme();
  applyTheme(theme);
  for (const input of document.querySelectorAll('input[name="theme"]')) {
    input.checked = input.value === theme;
    input.addEventListener('change', () => {
      const chosen = normaliseTheme(input.value);
      applyTheme(chosen);
      saveTheme(chosen);
    });
  }
}
