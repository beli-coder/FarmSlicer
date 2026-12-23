// How the number fields in components/Fields.tsx show a value. Pure:
// web/test/field-number.test.ts.

/** Most decimals a value is shown with when it has no more than these. */
const EXACT_DIGITS = 4;

const roundTo = (value: number, digits: number) => {
  const n = Number(value.toFixed(digits));
  return Object.is(n, -0) ? 0 : n;
};

/**
 * `value` as a field shows it: as typed (12.345 stays 12.345), or, when it
 * comes from a drag or a sum and has no short form, rounded to `digits`.
 */
export function shownNumber(value: number, digits: number): number {
  if (!Number.isFinite(value)) return value;
  for (let d = digits; d <= EXACT_DIGITS; d++) {
    const n = roundTo(value, d);
    if (Math.abs(n - value) < 1e-7) return n;
  }
  return roundTo(value, digits);
}

export const clampNumber = (value: number, min = -Infinity, max = Infinity) => Math.min(max, Math.max(min, value));
