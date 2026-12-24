// The remembered setup, in this browser only: one viewer's convenience.

const STORAGE_KEY = 'wong-workout:setup';

/** The saved setup, or {} when there is none. Values are untrusted: they may be from an older version. */
export function loadPrefs() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch {
    return {};
  }
}

export function savePrefs(prefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch { /* storage unavailable: fine */ }
}
