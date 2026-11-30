/**
 * Address helpers shared by every "add / edit address" form (customer, vendor,
 * supplier, profile creation).
 *
 * Why this exists: the forms used to copy Google's `formatted_address` into
 * "Address Line 2" and then append city / state / pincode again on save, which
 * produced addresses like
 *   "Samraat Amozon, Gangapur Rd, Serene Meadows, Anandvalli, Nashik,
 *    Maharashtra 422013, India, Nashik, Maharashtra - 422013".
 * Google also sometimes returns a Plus Code ("2P8P+H9J") as the place name.
 */

// Open Location Code alphabet: 23456789CFGHJMPQRVWX
const PLUS_CODE_RE = /^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3}\b/i;

const clean = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

export const isPlusCode = (value) => PLUS_CODE_RE.test(clean(value));

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** True if `text` already contains `needle` as a whole word/phrase (case-insensitive). */
const containsPhrase = (text, needle) => {
  const n = clean(needle);
  if (!n) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(n)}($|[^\\p{L}\\p{N}])`, 'iu').test(text);
};

const findComponent = (components, types) => {
  if (!Array.isArray(components)) return '';
  const match = components.find((c) => types.some((t) => c.types?.includes(t)));
  return match ? match.long_name : '';
};

/**
 * Turn a Google Places `place` (from Autocomplete.getPlace()) into the
 * structured fields our address forms use. Never throws; returns null when the
 * place has no geometry (user typed text but did not pick a suggestion).
 */
export const parsePlace = (place) => {
  if (!place || !place.geometry || !place.geometry.location) return null;

  const components = place.address_components || [];
  const city = findComponent(components, ['locality', 'administrative_area_level_3', 'administrative_area_level_2']);
  const state = findComponent(components, ['administrative_area_level_1']);
  const pincode = findComponent(components, ['postal_code']);
  const country = findComponent(components, ['country']);

  // Line 1: the place name, unless it is empty or just a Plus Code, in which
  // case fall back to "street number + premise/route".
  let line1 = clean(place.name);
  if (!line1 || isPlusCode(line1)) {
    line1 = [
      findComponent(components, ['street_number']),
      findComponent(components, ['premise']),
      findComponent(components, ['route']),
    ].map(clean).filter(Boolean).join(' ');
  }

  // Line 2: the street / area part of the formatted address only.
  const dropped = new Set([city, state, pincode, country, 'India'].map((s) => clean(s).toLowerCase()).filter(Boolean));
  const line2Parts = [];
  clean(place.formatted_address)
    .split(',')
    .map(clean)
    .filter(Boolean)
    .forEach((part) => {
      const low = part.toLowerCase();
      if (isPlusCode(part)) return;
      if (dropped.has(low)) return;
      if (line1 && (low === line1.toLowerCase())) return;
      // "Maharashtra 422013" / "422013" / "Nashik 422013"
      if (/\b\d{6}\b/.test(part) && [...dropped].some((d) => d && low.includes(d))) return;
      if (/^\d{6}$/.test(part)) return;
      if (line2Parts.some((p) => p.toLowerCase() === low)) return;
      line2Parts.push(part);
    });

  return {
    line1,
    line2: line2Parts.join(', '),
    city,
    state,
    pincode,
    location: {
      lat: typeof place.geometry.location.lat === 'function' ? place.geometry.location.lat() : place.geometry.location.lat,
      lng: typeof place.geometry.location.lng === 'function' ? place.geometry.location.lng() : place.geometry.location.lng,
    },
  };
};

/**
 * Join the structured fields into one display string without repeating any
 * part that is already present (so re-saving an edited address, or one the
 * user typed city/state into, does not grow duplicates).
 */
export const buildFullAddress = ({ line1, line2, floor, landmark, city, state, pincode } = {}) => {
  const parts = [];
  const l1 = clean(line1);
  let l2 = clean(line2);
  if (l1) parts.push(l1);
  if (l2 && l1 && l2.toLowerCase().startsWith(l1.toLowerCase())) {
    l2 = clean(l2.slice(l1.length).replace(/^[,\s]+/, ''));
  }
  if (l2 && !(l1 && l1.toLowerCase().includes(l2.toLowerCase()))) parts.push(l2);

  const fl = clean(floor);
  if (fl) parts.push(/floor/i.test(fl) ? fl : `Floor ${fl}`);

  let base = parts.join(', ');
  const lm = clean(landmark);
  if (lm && !containsPhrase(base, lm)) base += ` (Near ${lm})`;

  const c = clean(city);
  const s = clean(state);
  const p = clean(pincode);

  const tail = [];
  if (c && !containsPhrase(base, c)) tail.push(c);
  if (s && !containsPhrase(base, s)) tail.push(s);

  let result = [base, ...tail].filter(Boolean).join(', ');
  if (p && !containsPhrase(result, p)) result += result ? ` - ${p}` : p;
  return result;
};

/**
 * Split an already-saved address back into editable form fields. We cannot
 * recover line1/line2 reliably from a single string, so the whole string goes
 * in line 1 and city / state / pincode come from the stored fields.
 */
export const addressToFormData = (addr = {}) => ({
  line1: addr.address || '',
  line2: '',
  floor: '',
  landmark: '',
  pincode: addr.pincode || '',
  city: addr.city || '',
  state: addr.state || '',
  location: addr.location && (addr.location.lat || addr.location.lng) ? addr.location : null,
});

/** The "we do not know where this is" location. Never a made-up city. */
export const NO_LOCATION = Object.freeze({ lat: 0, lng: 0 });

export const hasLocation = (loc) => !!loc && Number.isFinite(Number(loc.lat)) && Number.isFinite(Number(loc.lng)) && (Number(loc.lat) !== 0 || Number(loc.lng) !== 0);
