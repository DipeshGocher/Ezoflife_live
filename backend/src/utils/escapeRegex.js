/**
 * Escape a user-supplied string so it can be embedded in a RegExp literally.
 * Without this, a category named "Soap (Bar)" or "C++" builds an invalid regex
 * and the request fails with "Invalid regular expression".
 */
export const escapeRegex = (value) => String(value ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Case-insensitive, whole-string, literal match for use in Mongo queries. */
export const exactCaseInsensitive = (value) => new RegExp(`^${escapeRegex(String(value ?? '').trim())}$`, 'i');
