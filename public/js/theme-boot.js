// Applies a saved theme before first paint. A classic, render-blocking script in
// <head>, because modules run too late and the CSP allows no inline script.
// theme.js owns the switch; test/theme.test.js keeps the key and values in step.
try {
  const saved = localStorage.getItem('wong-workout:theme');
  if (saved === 'light' || saved === 'dark') document.documentElement.dataset.theme = saved;
} catch { /* storage unavailable: follow the system */ }
