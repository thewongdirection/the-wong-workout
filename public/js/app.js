// UI wiring: setup form → track → analyse → results, coaching and export.

import { analyzeSession } from './analyze.js';
import { buildCoachPayload, hasWork } from './coach-contract.js';
import { $ } from './dom.js';
import { addRecent, choiceMeta, cleanRecent, knownExerciseId } from './exercise-choice.js';
import { getExercise } from './exercises.js';
import { drawOverlay, labelZoom } from './overlay.js';
import { QUALITY } from './models.js';
import { initPicker } from './picker.js';
import { coachErrorText, defaultQuality, keepScreenOn, requestCoaching, saveFile, savesData } from './platform.js';
import { loadPrefs, savePrefs } from './prefs.js';
import { extensionFor, recordAnnotatedVideo } from './recorder.js';
import { describeResults } from './report.js';
import { renderCoaching, renderReport } from './results.js';
import { initTheme } from './theme.js';
import { parseHeight } from './units.js';
import { fitWithin, loadVideo, MAX_OUTPUT_SIDE, onEachFrame, unloadVideo } from './video.js';
import { wordingFor } from './wording.js';

const state = {
  // The setup form: the exercise selected for the next video, and recently used ones.
  choice: null,
  recent: [],
  file: null,
  videoUrl: null,
  tracking: null, // the quality chosen by hand, if any
  abort: null, // AbortController for grading in progress
  // The results on screen. `session` is aborted when they go away (reset), so any
  // coaching request or video render started for them stops or is ignored.
  frames: null,
  analysis: null,
  exercise: null,
  heightCm: null,
  session: null,
  coaching: false,
  stopOverlay: null,
};

// ---------- setup ----------
function saveSetup() {
  const form = $('setup-form');
  savePrefs({
    exercise: state.choice.id, recent: state.recent, unit: form.unit.value, tracking: state.tracking,
    cm: $('cm').value, ft: $('ft').value, inches: $('in').value,
  });
}

/** Select an exercise and put it, and everything worded for it, on the setup screen. */
function setChoice(id) {
  state.choice = getExercise(id);
  const words = wordingFor(state.choice);
  $('choice-name').textContent = state.choice.name;
  $('choice-meta').textContent = choiceMeta(state.choice);
  $('filming-tip').textContent = state.choice.setup;
  $('length-tip').textContent = words.lengthTip;
  $('grade').textContent = words.grade;
  renderDrop();
}

/** Note that an exercise was used, for the picker's "Recent" row and the next visit. */
function rememberExercise(id) {
  state.recent = addRecent(state.recent, id);
  saveSetup();
}

function renderDrop() {
  const { file } = state;
  $('drop').classList.toggle('has-file', Boolean(file));
  $('drop-title').textContent = file ? file.name : 'Choose your workout video';
  $('drop-sub').textContent = file
    ? `${mb(file.size)} MB. Tap to choose a different video.`
    : `or drop it here. ${wordingFor(state.choice).clip}`;
  $('grade').disabled = !file;
}

/** Once there is a video, fetch the model while the rest is filled in. Errors are left to `grade`, which tries again. */
async function loadModelEarly() {
  if (!state.file || savesData()) return;
  try {
    const { PoseTracker } = await import('./pose.js');
    await PoseTracker.load($('setup-form').quality.value);
  } catch {}
}

function updateUnit() {
  const ftin = $('setup-form').unit.value === 'ftin';
  $('height-cm').hidden = ftin;
  $('height-ftin').hidden = !ftin;
  readHeight(); // an error about the other unit's fields no longer applies
}

function readHeight() {
  const form = $('setup-form');
  const result = parseHeight({ unit: form.unit.value, cm: $('cm').value, ft: $('ft').value, inches: $('in').value });
  $('height-error').textContent = result.error ?? '';
  for (const id of ['cm', 'ft', 'in']) $(id).ariaInvalid = String(Boolean(result.error));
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
  renderDrop();
  loadModelEarly();
}

// ---------- progress ----------
function show(section) {
  for (const id of ['setup', 'progress', 'results']) $(id).hidden = id !== section;
  if (section !== 'results') stopOverlay();
}

/** Show a section from its top, with the keyboard focus on one of its elements. */
function goTo(section, focusId) {
  show(section);
  $(section).scrollIntoView({ block: 'start' });
  $(focusId).focus({ preventScroll: true });
}

function setProgress(label, fraction, detail = '') {
  // Only a new label is announced, not every step.
  if ($('progress-label').textContent !== label) $('progress-label').textContent = label;
  const percent = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
  $('progress-bar').ariaValueNow = String(percent);
  $('progress-fill').style.width = `${percent}%`;
  $('progress-detail').textContent = detail;
}

const mb = (bytes) => (bytes / 1e6).toFixed(1);

async function grade(event) {
  event.preventDefault();
  const height = readHeight();
  if (height.error) return;
  if (!state.file) return;

  const form = $('setup-form');
  const exercise = state.choice;
  const { tracking } = wordingFor(exercise);
  const quality = form.quality.value;
  rememberExercise(exercise.id);
  state.abort = new AbortController();
  const { signal } = state.abort;
  goTo('progress', 'cancel');
  const allowSleep = keepScreenOn();
  setProgress('Loading the AI model…', 0, 'Downloaded once, then cached by your browser.');

  try {
    const { PoseTracker } = await import('./pose.js');
    const tracker = await PoseTracker.load(quality, { signal, onProgress: (got, total) => {
      setProgress('Loading the AI model…', total ? got / total : 0, total ? `${mb(got)} of ${mb(total)} MB` : `${mb(got)} MB`);
    } });

    if (state.videoUrl) URL.revokeObjectURL(state.videoUrl);
    state.videoUrl = URL.createObjectURL(state.file);
    await loadVideo($('scan'), state.videoUrl, { signal });

    setProgress(tracking, 0);
    const frames = await tracker.track($('scan'), {
      fps: QUALITY[quality].fps,
      signal,
      onProgress: (f) => setProgress(tracking, f, `${Math.round(f * 100)}%`),
    });

    unloadVideo($('scan')); // phones may only decode one large video at a time
    const video = $('video');
    await loadVideo(video, state.videoUrl, { signal });

    state.frames = frames;
    state.exercise = exercise;
    state.heightCm = height.cm;
    state.analysis = analyzeSession({
      frames, width: video.videoWidth, height: video.videoHeight, exerciseId: exercise.id, heightCm: height.cm ?? undefined,
    });
    renderResults();
  } catch (err) {
    show('setup');
    $('grade').focus();
    if (err?.name !== 'AbortError') $('setup-error').textContent = err?.message || 'Something went wrong while grading.';
  } finally {
    unloadVideo($('scan'));
    allowSleep();
    state.abort = null;
  }
}

// ---------- results ----------
function renderResults() {
  const { analysis, exercise } = state;
  const words = wordingFor(exercise);
  startSession();
  $('results-title').textContent = `${exercise.name} · results`;
  renderReport(describeResults(analysis, exercise, state.heightCm), words.parts, playFrom);
  $('coach-out').replaceChildren();
  $('coach-note').textContent = words.coachSends;
  $('coach-error').textContent = '';
  $('save-status').textContent = '';

  const video = $('video');
  const canvas = $('overlay');
  Object.assign(canvas, fitWithin(video, MAX_OUTPUT_SIDE));
  video.currentTime = 0;
  goTo('results', 'results-title');
  startOverlay();
  showMuscles();
}

/** The muscle map is an extra: it loads after the results are up, and they stand without it. */
async function showMuscles() {
  const { session, exercise, analysis } = state;
  $('muscles-section').hidden = true;
  if (!hasWork(analysis.summary)) return;
  try {
    const { renderMuscleMap } = await import('./muscle-map.js');
    if (state.session === session) renderMuscleMap(exercise.id);
  } catch (err) {
    console.warn('The muscle map could not be loaded.', err);
  }
}

/** Play from just before a rep, hold or break. */
function playFrom(startT) {
  const video = $('video');
  video.currentTime = Math.max(0, startT - 0.3);
  video.play().catch(() => {});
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
  $('coach').disabled = !state.session || state.coaching || !hasWork(state.analysis.summary);
}

/** While the graded video renders, the player and its shortcuts would disturb the recording. */
function setRendering(on) {
  $('save').disabled = on;
  $('video').controls = !on;
  for (const button of $('parts').querySelectorAll('button')) button.disabled = on;
}

function stopOverlay() {
  state.stopOverlay?.();
}

/** Keep the overlay in step with the picture. */
function startOverlay() {
  const video = $('video');
  const ctx = $('overlay').getContext('2d');
  stopOverlay();
  let shown = 0;
  const draw = (t = shown) => {
    shown = t;
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    drawOverlay(ctx, state, t, labelZoom(ctx.canvas));
  };
  const stopFrames = onEachFrame(video, draw);
  const onResize = () => draw(); // the labels are sized to the screen
  window.addEventListener('resize', onResize);
  state.stopOverlay = () => {
    stopFrames();
    window.removeEventListener('resize', onResize);
    state.stopOverlay = null;
  };
}

async function coach() {
  const { signal } = state.session;
  const words = wordingFor(state.exercise);
  state.coaching = true;
  updateCoachButton();
  $('coach-note').textContent = words.coachBusy;
  $('coach-error').textContent = '';
  try {
    const coaching = await requestCoaching(buildCoachPayload(state.analysis, state.heightCm), { signal });
    if (signal.aborted) return;
    renderCoaching(coaching);
    $('coach-note').textContent = words.coachDone;
  } catch (err) {
    if (signal.aborted) return;
    $('coach-note').textContent = words.coachSends;
    $('coach-error').textContent = coachErrorText(err);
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
  stopOverlay();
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
      startOverlay();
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
  renderDrop();
  $('save-status').textContent = '';
  goTo('setup', 'file');
}

// ---------- boot ----------
initTheme();
{
  const prefs = loadPrefs();
  const form = $('setup-form');
  state.recent = cleanRecent(prefs.recent);
  state.tracking = ['best', 'fast'].includes(prefs.tracking) ? prefs.tracking : null;
  setChoice(knownExerciseId(prefs.exercise));
  for (const [name, value] of [['unit', prefs.unit], ['quality', state.tracking ?? defaultQuality()]]) {
    const input = value && form.querySelector(`input[name="${name}"][value="${CSS.escape(value)}"]`);
    if (input) input.checked = true;
  }
  $('cm').value = prefs.cm ?? '';
  $('ft').value = prefs.ft ?? '';
  $('in').value = prefs.inches ?? '';
  updateUnit();

  initPicker({
    current: () => ({ id: state.choice.id, recent: state.recent }),
    onChoose: (id) => {
      setChoice(id);
      rememberExercise(id);
    },
  });
  form.addEventListener('change', (e) => {
    if (e.target.name === 'unit') updateUnit();
    if (e.target.name === 'quality') {
      state.tracking = e.target.value;
      loadModelEarly();
    }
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
