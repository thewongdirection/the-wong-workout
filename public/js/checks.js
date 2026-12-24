// Factories for form checks, shared by every movement pattern.
//
// A rep check is { id, label, weight, cue, test(rep) → { pass, value, unit } };
// a hold check is { id, label, weight, cue, metric, min, max, unit } and is graded on
// every held frame. A pattern's weights sum to 100. A value that can't be
// measured (NaN) is reported as "not measured" and costs no points.

const atLeast = (read, limit, unit) => (rep) => ({ pass: read(rep) >= limit, value: read(rep), unit });
const atMost = (read, limit, unit) => (rep) => ({ pass: read(rep) <= limit, value: read(rep), unit });

/** "at least one second" / "at least 0.8 seconds" */
const atLeastSeconds = (sec) => `at least ${sec === 1 ? 'one second' : `${sec} seconds`}`;

// ---------- range of the primary angle ----------
/** The primary angle must open to `deg` or more, before and after the turn. */
export const opensTo = (deg, check) => ({ ...check, test: atLeast((r) => r.maxPrimary, deg, '°') });
/** The primary angle must close to `deg` or less. */
export const closesTo = (deg, check) => ({ ...check, test: atMost((r) => r.minPrimary, deg, '°') });
export const lockout = (deg, check) => opensTo(deg, { id: 'lockout', label: 'Full lockout', ...check });

// ---------- a metric over the rep; `stat` is min, max, range or atPeak ----------
export const metricAtLeast = (metric, stat, limit, check, unit = '°') =>
  ({ ...check, test: atLeast((r) => r.metrics[metric][stat], limit, unit) });
export const metricAtMost = (metric, stat, limit, check, unit = '°') =>
  ({ ...check, test: atMost((r) => r.metrics[metric][stat], limit, unit) });

/** Body part that must not move more than `deg` over the rep. */
export const staysStill = (metric, deg, check) => metricAtMost(metric, 'range', deg, check);
export const noSwing = (deg, check) =>
  staysStill('torso', deg, { id: 'no_swing', label: 'No body swing', cue: 'Keep your torso still. If you have to swing, lighten the weight.', ...check });
export const evenSides = (deg, check) =>
  metricAtMost('asymmetry', 'atPeak', deg, { id: 'even_sides', label: 'Even sides', cue: 'Move both arms together; one side is ahead of the other.', ...check });
export const kneesStraight = (deg, check) =>
  metricAtLeast('knee', 'min', deg, { id: 'knees_straight', label: 'Legs straight', cue: 'Keep your legs long, with only a slight bend in the knees.', ...check });

// ---------- tempo ----------
export const controlledLowering = (sec, check) => ({
  id: 'controlled_lowering',
  label: 'Controlled lowering',
  cue: `Take ${atLeastSeconds(sec)} to lower the weight.`,
  ...check,
  test: atLeast((r) => r.eccentricSec, sec, 's'),
});
/** The same check where the return isn't always downward: rows, machines, reaches. */
export const controlledReturn = (sec, check) =>
  controlledLowering(sec, { label: 'Controlled return', cue: `Take ${atLeastSeconds(sec)} on the way back; don’t let the weight pull you.`, ...check });

// ---------- straight body line (metric `hipOffset`), for reps and holds ----------
const SAG = { id: 'no_sag', label: 'Hips level (not dropped)', cue: 'Brace your core and squeeze your glutes. Your hips are sagging.' };
const PIKE = { id: 'no_pike', label: 'Hips level (not raised)', cue: 'Bring your hips down into a straight line from head to heels.' };
export const noSag = (limit, check) => metricAtMost('hipOffset', 'max', limit, { ...SAG, ...check }, '');
export const noPike = (limit, check) => metricAtLeast('hipOffset', 'min', -limit, { ...PIKE, ...check }, '');
export const holdsNoSag = (limit, check) => holdsWithin('hipOffset', { max: limit, unit: '' }, { ...SAG, ...check });
export const holdsNoPike = (limit, check) => holdsWithin('hipOffset', { min: -limit, unit: '' }, { ...PIKE, ...check });

// ---------- holds ----------
/** While holding, the metric must stay between `min` and `max`. */
export const holdsWithin = (metric, { min = -Infinity, max = Infinity, unit = '°' }, check) => ({ ...check, metric, min, max, unit });
