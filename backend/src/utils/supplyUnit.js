/**
 * The unit a supplier's wholesale rate is quoted in ("Rs 100 per Kg"). Suppliers pick one of the standard units, or
 * "Other" and write their own (piece, box, dozen...). The server stores the clean text, so a rate always reads
 * "₹100 / Kg" to a vendor instead of a bare number.
 */
export const SUPPLY_UNITS = ['Kg', 'Gram', 'Litre', 'ml'];
export const UNIT_MAX_LENGTH = 20;

// What people type, mapped to the standard unit.
const SYNONYMS = new Map([
    ['kg', 'Kg'], ['kgs', 'Kg'], ['kilo', 'Kg'], ['kilos', 'Kg'], ['kilogram', 'Kg'], ['kilograms', 'Kg'],
    ['g', 'Gram'], ['gm', 'Gram'], ['gms', 'Gram'], ['gram', 'Gram'], ['grams', 'Gram'],
    ['l', 'Litre'], ['ltr', 'Litre'], ['lt', 'Litre'], ['litre', 'Litre'], ['litres', 'Litre'], ['liter', 'Litre'], ['liters', 'Litre'],
    ['ml', 'ml'], ['mls', 'ml'], ['millilitre', 'ml'], ['millilitres', 'ml'], ['milliliter', 'ml'], ['milliliters', 'ml'],
]);

// Letters (any language), digits, spaces and a few separators: enough for "piece", "box of 12", "dozen", "m.t."
const CUSTOM_UNIT = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .\-/]*$/u;

/**
 * @returns {{ ok: true, unit: string } | { ok: false, message: string }}
 *   `unit` is '' only when the input is empty and `required` is false.
 */
export const normalizeUnit = (raw, { required = true } = {}) => {
    if (raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim())) {
        return required ? { ok: false, message: 'Choose the unit the wholesale rate is for (Kg, Gram, Litre, ml or your own).' } : { ok: true, unit: '' };
    }
    if (typeof raw !== 'string') return { ok: false, message: 'The unit must be text, like Kg or Litre.' };
    const text = raw.replace(/\s+/g, ' ').trim();
    const standard = SYNONYMS.get(text.toLowerCase());
    if (standard) return { ok: true, unit: standard };
    if (text.length > UNIT_MAX_LENGTH) return { ok: false, message: `The unit must be ${UNIT_MAX_LENGTH} characters or fewer.` };
    if (!CUSTOM_UNIT.test(text)) return { ok: false, message: 'The unit can only have letters, numbers, spaces and . - /' };
    if (/^\d+([.,]\d+)?$/.test(text)) return { ok: false, message: 'The unit must be a word like Kg or Piece, not a number.' };
    return { ok: true, unit: text };
};

/** A rate must be a real number that is not negative. Returns the number, or null when it is not valid. */
export const parseRate = (value) => {
    if (value === undefined || value === null || value === '') return null;
    const number = typeof value === 'number' ? value : Number(String(value).trim());
    return Number.isFinite(number) && number >= 0 ? number : null;
};
