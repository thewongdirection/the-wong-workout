// Height input, and how times are shown (pure, unit-tested).

export const HEIGHT_RANGE_CM = Object.freeze({ min: 120, max: 230 });
const CM_PER_INCH = 2.54;

/**
 * @param {{unit: 'cm'|'ftin', cm?: string, ft?: string, inches?: string}} input raw form values
 * @returns {{cm: number|null, error: string|null}} cm is null when the field is left empty
 */
export function parseHeight({ unit, cm, ft, inches }) {
  const n = (v) => (v === undefined || String(v).trim() === '' ? null : Number(v));
  let value;
  if (unit === 'ftin') {
    const f = n(ft);
    const i = n(inches) ?? 0;
    if (f === null && n(inches) === null) return { cm: null, error: null };
    if (!Number.isFinite(f ?? 0) || !Number.isFinite(i) || i < 0 || i >= 12) {
      return { cm: null, error: 'Enter feet, and inches from 0 to 11.' };
    }
    value = ((f ?? 0) * 12 + i) * CM_PER_INCH;
  } else {
    value = n(cm);
    if (value === null) return { cm: null, error: null };
    if (!Number.isFinite(value)) return { cm: null, error: 'Enter your height as a number.' };
  }
  if (value < HEIGHT_RANGE_CM.min || value > HEIGHT_RANGE_CM.max) {
    return { cm: null, error: `Height should be between ${HEIGHT_RANGE_CM.min} and ${HEIGHT_RANGE_CM.max} cm (about 4′0″–7′6″).` };
  }
  return { cm: Math.round(value * 10) / 10, error: null };
}

/** A position in a video as shown by its player: 83.9 → "1:23". */
export function formatClock(sec) {
  const whole = Math.floor(sec);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** A length of time: "0.6s" under ten seconds, then "29s", then "1:12". */
export function formatDuration(sec) {
  const tenths = Math.round(sec * 10) / 10;
  if (tenths < 10) return `${tenths}s`;
  const whole = Math.round(sec);
  return whole < 60 ? `${whole}s` : formatClock(whole);
}
