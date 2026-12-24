// UI wiring: setup form → track → analyse → results, coaching and export.

import { analyzeSession } from './analyze.js';
import { buildCoachPayload } from './coach-contract.js';
import { EXERCISES, getExercise } from './exercises.js';
import { drawOverlay } from './overlay.js';
import { requestCoaching, saveFile } from './platform.js';
import { extensionFor, recordAnnotatedVideo } from './recorder.js';
import { initTheme } from './theme.js';
import { parseHeight } from './units.js';
import { loadVideo } from './video.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const STORAGE_KEY = 'wong-workout:setup';
const state = {
  file: null,
  videoUrl: null,
  abort: null, // AbortController for grading in progress
  // The results on screen. `session` is aborted when they go away (reset), so any
  // coaching request or video render started for them stops or is ignored.
  frames: null,
  analysis: null,
  exercise: null,
  heightCm: null,
  session: null,
  coaching: false,
  rendering: false,
  raf: 0,
};

// ---------- remembered setup (one viewer's convenience only) ----------
function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    return {};
  }
}
function savePrefs() {
  try {
    const form = $('setup-form');
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      exercise: form.exercise.value, unit: form.unit.value, quality: form.quality.value,
      cm: $('cm').value, ft: $('ft').value, inches: $('in').value,
    }));
  } catch { /* storage unavailable: fine */ }
}

// ---------- setup ----------
function renderExerciseChoices(selected) {
  const list = $('exercise-list');
  for (const ex of Object.values(EXERCISES)) {
    const input = el('input', { type: 'radio', name: 'exercise', value: ex.id, checked: ex.id === selected });
    list.append(el('label', { className: 'chip' }, input, el('strong', { textContent: ex.name }),
      el('small', { textContent: ex.view === 'side' ? 'Side view' : 'Front or back view' })));
  }
  if (!list.querySelector('input:checked')) list.querySelector('input').checked = true;
  updateFilmingTip();
}

function updateFilmingTip() {
  $('filming-tip').textContent = getExercise($('setup-form').exercise.value).filming;
}

function updateUnit() {
  const ftin = $('setup-form').unit.value === 'ftin';
  $('height-cm').hidden = ftin;
  $('height-ftin').hidden = !ftin;
}

function readHeight() {
  const form = $('setup-form');
  const result = parseHeight({ unit: form.unit.value, cm: $('cm').value, ft: $('ft').value, inches: $('in').value });
  $('height-error').textContent = result.error ?? '';
  return result;
}

function setFile(file) {
  if (!file) return;
  if (!file.type.startsWith('video/') && !/\.(mp4|mov|m4v|webm)$/i.test(file.name)) {
    $('setup-error').textContent = 'Please choose a video file.';
    return;
  }
  state.file = file;
  $('setup-error').textContent = '';
  $('drop').classList.add('has-file');
  $('drop-title').textContent = file.name;
  $('drop-sub').textContent = `${(file.size / 1e6).toFixed(1)} MB. Tap to choose a different video.`;
  $('grade').disabled = false;
}

// ---------- progress ----------
function show(section) {
  for (const id of ['setup', 'progress', 'results']) $(id).hidden = id !== section;
  if (section !== 'results') cancelAnimationFrame(state.raf);
  if (section !== 'setup') $(section).scrollIntoView({ block: 'start' });
}

function setProgress(label, fraction, detail = '') {
  $('progress-label').textContent = label;
  $('progress-fill').style.width = `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`;
  $('progress-detail').textContent = detail;
}

const mb = (bytes) => (bytes / 1e6).toFixed(1);

async function grade(event) {
  event.preventDefault();
  const height = readHeight();
  if (height.error) return;
  if (!state.file) return;
  savePrefs();

  const form = $('setup-form');
  const exercise = getExercise(form.exercise.value);
  const quality = form.quality.value;
  state.abort = new AbortController();
  const { signal } = state.abort;
  show('progress');
  setProgress('Loading the AI model…', 0, 'Downloaded once, then cached by your browser.');

  try {
    const { PoseTracker, QUALITY } = await import('./pose.js');
    const tracker = await PoseTracker.load(quality, (got, total) => {
      setProgress('Loading the AI model…', total ? got / total : 0, total ? `${mb(got)} of ${mb(total)} MB` : `${mb(got)} MB`);
    }, signal);

    const video = $('video');
    if (state.videoUrl) URL.revokeObjectURL(state.videoUrl);
    state.videoUrl = URL.createObjectURL(state.file);
    await loadVideo(video, state.videoUrl, { signal });

    setProgress('Tracking your reps…', 0);
    const frames = await tracker.track(video, {
      fps: QUALITY[quality].fps,
      signal,
      onProgress: (f) => setProgress('Tracking your reps…', f, `${Math.round(f * 100)} / 100`),
    });

    state.frames = frames;
    state.exercise = exercise;
    state.heightCm = height.cm;
    state.analysis = analyzeSession({
      frames, width: video.videoWidth, height: video.videoHeight, exerciseId: exercise.id, heightCm: height.cm ?? undefined,
    });
    renderResults();
  } catch (err) {
    show('setup');
    if (err?.name !== 'AbortError') $('setup-error').textContent = err?.message || 'Something went wrong while grading.';
  } finally {
    state.abort = null;
  }
}

// ---------- results ----------
const fmt = (v, unit, digits = 0) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : `${v.toFixed(digits)}${unit}`);

function renderResults() {
  const { analysis, exercise } = state;
  const { summary } = analysis;
  startSession();
  show('results');

  $('score').textContent = summary.score ?? '–';
  $('stats').replaceChildren(...[
    ['Reps', String(summary.repCount)],
    ['Lift / lower', `${fmt(summary.avgConcentricSec, 's', 1)} / ${fmt(summary.avgEccentricSec, 's', 1)}`],
    ['Travel per rep', fmt(summary.avgTravelCm, ' cm')],
    ['Peak speed', summary.avgPeakSpeedCmS === null ? '–' : fmt(summary.avgPeakSpeedCmS / 100, ' m/s', 2)],
  ].map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))));

  $('warnings').replaceChildren(...analysis.warnings.map((w) => el('li', { textContent: w })));
  // With no reps there is nothing to grade; the warning above explains why.
  for (const id of ['checks-section', 'reps-section']) $(id).hidden = summary.repCount === 0;
  $('checks').replaceChildren(...summary.checks.map(renderCheck));
  $('reps').replaceChildren(...analysis.reps.map((r) => el('li', {}, renderRep(r, exercise))));

  $('raw').textContent = JSON.stringify({ summary, reps: analysis.reps, side: analysis.side, coverage: analysis.coverage }, null, 2);
  $('coach-out').replaceChildren();
  $('coach-note').textContent = 'Sends only your rep counts, angles and timings. Never your video.';
  $('save-status').textContent = '';

  const video = $('video');
  const canvas = $('overlay');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  video.currentTime = 0;
  startOverlayLoop();
}

/** One form check across the set. `total` counts only reps where it could be measured. */
function renderCheck(c) {
  const measured = c.total > 0;
  const pct = measured ? c.passed / c.total : 0;
  const bar = el('div');
  bar.style.width = `${Math.round(pct * 100)}%`;
  const tally = measured ? `${c.passed}/${c.total} reps${c.unmeasured ? ` (${c.unmeasured} not measured)` : ''}` : 'Not measured';
  const li = el('li', { className: `check${!measured ? ' unmeasured' : pct < 0.8 ? ' weak' : ''}` },
    el('div', { className: 'check-top' }, el('span', { textContent: c.label }), el('span', { textContent: tally })),
    el('div', { className: 'meter' }, bar));
  if (!measured) li.append(el('p', { textContent: 'Couldn’t be seen clearly enough in this video to check. It doesn’t affect your score.' }));
  else if (c.passed < c.total) li.append(el('p', { textContent: c.cue }));
  return li;
}

function renderRep(r, exercise) {
  const failed = r.checks.filter((c) => c.status === 'fail');
  const unmeasured = r.checks.filter((c) => c.status === 'unmeasured');
  const tags = [
    ...failed.map((c) => el('span', { className: 'tag', textContent: c.label })),
    ...unmeasured.map((c) => el('span', { className: 'tag na', textContent: `${c.label}: not measured` })),
  ];
  if (!failed.length) tags.unshift(el('span', { className: 'tag ok', textContent: 'Clean rep' }));
  const btn = el('button', { type: 'button', className: 'rep', disabled: state.rendering },
    el('span', { className: 'n', textContent: `Rep ${r.index}` }),
    el('span', { className: 'hint', textContent: `${fmt(r.concentricSec, 's', 1)} up · ${fmt(r.eccentricSec, 's', 1)} down · ${exercise.primaryLabel.toLowerCase()} ${fmt(r.minPrimary, '°')}–${fmt(r.maxPrimary, '°')}` }),
    el('span', { className: `s ${r.score >= 80 ? 'good' : 'bad'}`, textContent: String(r.score) }),
    el('span', { className: 'detail' }, ...tags));
  btn.addEventListener('click', () => {
    const video = $('video');
    video.currentTime = Math.max(0, r.startT - 0.3);
    video.play().catch(() => {});
  });
  return btn;
}

// ---------- results session: coaching and rendering belong to the results on screen ----------
function startSession() {
  endSession();
  state.session = new AbortController();
  updateCoachButton();
}

function endSession() {
  state.session?.abort();
  state.session = null;
  state.coaching = false;
  setRendering(false);
}

/** The Coach button's state, decided in one place from the results on screen. */
function updateCoachButton() {
  $('coach').disabled = !state.session || state.coaching || !(state.analysis?.summary.repCount > 0);
}

/** While the graded video renders, the player and rep shortcuts would disturb the recording. */
function setRendering(on) {
  state.rendering = on;
  $('save').disabled = on;
  $('video').controls = !on;
  for (const button of $('reps').querySelectorAll('button')) button.disabled = on;
}

function startOverlayLoop() {
  const video = $('video');
  const ctx = $('overlay').getContext('2d');
  cancelAnimationFrame(state.raf);
  const tick = () => {
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    drawOverlay(ctx, state, video.currentTime);
    state.raf = requestAnimationFrame(tick);
  };
  tick();
}

async function coach() {
  const { signal } = state.session;
  state.coaching = true;
  updateCoachButton();
  $('coach-note').textContent = 'Claude is reviewing your set…';
  try {
    const c = await requestCoaching(buildCoachPayload(state.analysis, state.heightCm), { signal });
    if (signal.aborted) return;
    const out = [el('p', { className: 'coach-headline', textContent: c.headline })];
    if (c.strengths.length) out.push(el('ul', {}, ...c.strengths.map((s) => el('li', { textContent: s }))));
    out.push(...c.fixes.map((f) => el('div', { className: 'fix' },
      el('b', { textContent: f.issue }),
      el('p', {}, el('span', { className: 'label', textContent: 'Cue: ' }), f.cue),
      ...(f.drill ? [el('p', {}, el('span', { className: 'label', textContent: 'Drill: ' }), f.drill)] : []))));
    if (c.nextSession) out.push(el('p', {}, el('span', { className: 'label', textContent: 'Next session: ' }), c.nextSession));
    $('coach-out').replaceChildren(...out);
    $('coach-note').textContent = 'Written by Claude from your rep data. Not medical advice.';
  } catch (err) {
    if (!signal.aborted) $('coach-note').textContent = err?.message || 'Coaching failed. Please try again.';
  } finally {
    // A reply for results that are gone must not touch the new ones.
    if (!signal.aborted) {
      state.coaching = false;
      updateCoachButton();
    }
  }
}

async function saveVideo() {
  const { signal } = state.session;
  // Draw from these results even if the state moves on mid-render.
  const view = { frames: state.frames, analysis: state.analysis, exercise: state.exercise };
  const status = $('save-status');
  setRendering(true);
  cancelAnimationFrame(state.raf);
  try {
    const blob = await recordAnnotatedVideo($('video'), (ctx, t) => drawOverlay(ctx, view, t), {
      signal,
      onProgress: (f) => (status.textContent = `Rendering video… ${Math.round(f * 100)}%`),
    });
    const filename = `wong-workout-${view.exercise.id}.${extensionFor(blob.type)}`;
    status.textContent = saveFile(blob, filename)
      ? `Download started: ${filename}. If nothing appears (for example inside Instagram or TikTok), open this page in Safari or Chrome.`
      : 'This browser can’t download files from this page. Open it in Safari or Chrome and try again.';
  } catch (err) {
    if (!signal.aborted) status.textContent = err?.message || 'Could not save the video.';
  } finally {
    if (!signal.aborted) {
      setRendering(false);
      startOverlayLoop();
    }
  }
}

function reset() {
  endSession();
  const video = $('video');
  video.pause();
  video.removeAttribute('src');
  video.load();
  if (state.videoUrl) URL.revokeObjectURL(state.videoUrl);
  Object.assign(state, { file: null, videoUrl: null, frames: null, analysis: null });
  $('file').value = '';
  $('drop').classList.remove('has-file');
  $('drop-title').textContent = 'Drop your workout video here';
  $('drop-sub').textContent = 'or tap to choose one from your camera roll. 3+ reps, up to 60 seconds.';
  $('grade').disabled = true;
  $('save-status').textContent = '';
  show('setup');
}

// ---------- boot ----------
initTheme();
{
  const prefs = loadPrefs();
  const form = $('setup-form');
  renderExerciseChoices(prefs.exercise);
  for (const [name, value] of [['unit', prefs.unit], ['quality', prefs.quality]]) {
    const input = value && form.querySelector(`input[name="${name}"][value="${CSS.escape(value)}"]`);
    if (input) input.checked = true;
  }
  $('cm').value = prefs.cm ?? '';
  $('ft').value = prefs.ft ?? '';
  $('in').value = prefs.inches ?? '';
  updateUnit();

  $('exercise-list').addEventListener('change', updateFilmingTip);
  form.addEventListener('change', (e) => {
    if (e.target.name === 'unit') updateUnit();
  });
  for (const id of ['cm', 'ft', 'in']) $(id).addEventListener('input', readHeight);
  $('file').addEventListener('change', (e) => setFile(e.target.files?.[0]));
  const drop = $('drop');
  drop.addEventListener('dragenter', () => drop.classList.add('over'));
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', () => drop.classList.remove('over'));
  form.addEventListener('submit', grade);
  $('cancel').addEventListener('click', () => state.abort?.abort());
  $('coach').addEventListener('click', coach);
  $('save').addEventListener('click', saveVideo);
  $('again').addEventListener('click', reset);
}
