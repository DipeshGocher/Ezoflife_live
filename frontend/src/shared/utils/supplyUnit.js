/**
 * The unit a supplier's wholesale rate is quoted in ("Rs 100 per Kg"). The supplier picks Kg, Gram, Litre or ml,
 * or "Other" and writes their own (piece, box, dozen...). Mirrors backend/src/utils/supplyUnit.js.
 */
export const UNIT_CHOICES = ['Kg', 'Gram', 'Litre', 'ml'];
export const OTHER_UNIT = 'Other';
export const UNIT_MAX_LENGTH = 20;

const CUSTOM_UNIT = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .\-/]*$/u;

/** What a saved unit looks like in the picker: a standard choice, or "Other" plus the written text. */
export const splitUnit = (unit) => {
  const text = typeof unit === 'string' ? unit.trim() : '';
  if (!text) return { choice: '', custom: '' };
  if (UNIT_CHOICES.includes(text)) return { choice: text, custom: '' };
  return { choice: OTHER_UNIT, custom: text };
};

/** The unit text a form should send: the standard choice, or the written one for "Other". */
export const resolveUnit = (choice, custom) => {
  if (choice === OTHER_UNIT) return (custom || '').replace(/\s+/g, ' ').trim();
  return UNIT_CHOICES.includes(choice) ? choice : '';
};

/** null when the unit is fine, otherwise a short message for the supplier. */
export const unitProblem = (unit) => {
  const text = (unit || '').trim();
  if (!text) return 'Choose the unit the wholesale rate is for';
  if (text.length > UNIT_MAX_LENGTH) return `Unit must be ${UNIT_MAX_LENGTH} characters or fewer`;
  if (!CUSTOM_UNIT.test(text) || /^\d+([.,]\d+)?$/.test(text)) return 'Unit must be a word like Kg or Piece';
  return null;
};

/** Products saved before units existed have none: show the neutral word "unit". */
export const unitLabel = (unit) => (typeof unit === 'string' && unit.trim() ? unit.trim() : 'unit');

/** "₹100 / Kg" */
export const rateText = (rate, unit) => {
  const number = Number(rate);
  const shown = Number.isFinite(number) ? number : 0;
  return `₹${shown} / ${unitLabel(unit)}`;
};

/** "500 Kg" (stock) / "10 Litre" — the number alone when there is no unit. */
export const withUnit = (amount, unit) => {
  const text = amount === undefined || amount === null ? '' : String(amount).trim();
  if (!text || text === '-') return text || '-';
  return /\p{L}/u.test(text) ? text : `${text} ${unitLabel(unit)}`;
};

/** Stock is a plain number ("500"); "-" or empty means not stated. null when fine. */
export const stockProblem = (stock) => {
  const text = (stock === undefined || stock === null ? '' : String(stock)).trim();
  if (!text || text === '-') return null;
  return /^\d+(\.\d+)?(\s+\S.*)?$/.test(text) ? null : 'Available stock must be a number, like 500';
};
