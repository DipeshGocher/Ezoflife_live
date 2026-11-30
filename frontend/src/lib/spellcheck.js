/**
 * Spell-check for every field where a person types free text.
 *
 * Browsers only underline misspellings in single-line inputs when the page asks
 * for it. Rather than touching hundreds of inputs, this marks them once, and
 * keeps marking inputs that appear later (modals, steps, routes).
 *
 * Fields that hold codes or identifiers (phone, e-mail, pincode, GST, PAN, IFSC,
 * account / OTP / HSN numbers, passwords, URLs...) are switched OFF because a
 * red squiggle under "SBIN0001234" is just noise. An explicit `spellcheck`
 * attribute written in the markup always wins.
 */
const OFF_TYPES = new Set(['tel', 'email', 'number', 'password', 'url', 'date', 'time', 'datetime-local', 'month', 'week', 'color', 'file', 'range', 'checkbox', 'radio', 'hidden', 'submit', 'button']);
const ON_TYPES = new Set(['text', 'search', '']);
// Whole words that mean the field holds a code or an identifier. Matched as WORDS, so "Flat" (lat) or
// "Candidate" (date) are never mistaken for one.
const CODE_WORDS = new Set(['otp', 'pin', 'pincode', 'zip', 'postal', 'code', 'ifsc', 'gst', 'gstin', 'pan', 'aadhaar', 'aadhar', 'adhar', 'account', 'phone', 'mobile', 'email', 'mail', 'url', 'link', 'upi', 'card', 'cvv', 'password', 'passcode', 'hsn', 'sac', 'sku', 'captcha', 'username', 'latitude', 'longitude', 'lat', 'lng', 'date', 'number']);
// "acc no", "reg no", "contact no"...: a number of something. ("Flat/House No" is an address, not a code.)
const NUMBER_OF = /\b(acc|account|reg|registration|contact|mobile|phone|vehicle|licen[sc]e|license|aadhaar|aadhar|pan|gst|ifsc)[-_. ]*no\b/i;

const looksLikeACode = (hints) => {
  if (NUMBER_OF.test(hints)) return true;
  // split camelCase (gstNumber -> gst Number) and everything that is not a letter or digit
  const words = hints.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return words.some((w) => CODE_WORDS.has(w));
};

export const shouldSpellCheck = (el) => {
  if (!el || !el.tagName) return null;
  const tag = el.tagName.toUpperCase();
  if (el.hasAttribute('data-no-spellcheck')) return false;
  if (el.hasAttribute('spellcheck')) return null; // explicit markup wins; leave it alone
  if (el.isContentEditable || el.getAttribute?.('contenteditable') === 'true') return true;
  if (tag === 'TEXTAREA') return true;
  if (tag !== 'INPUT') return null;

  const type = (el.getAttribute('type') || '').toLowerCase();
  if (OFF_TYPES.has(type)) return false;
  if (!ON_TYPES.has(type)) return null;

  const mode = (el.getAttribute('inputmode') || '').toLowerCase();
  if (['numeric', 'decimal', 'tel', 'email', 'url'].includes(mode)) return false;

  const hints = [el.getAttribute('name'), el.id, el.getAttribute('autocomplete'), el.getAttribute('placeholder'), el.getAttribute('aria-label')]
    .filter(Boolean).join(' ');
  if (looksLikeACode(hints)) return false;
  return true;
};

export const applySpellCheck = (root = document) => {
  if (!root || !root.querySelectorAll) return 0;
  const nodes = [];
  if (root.matches && root.matches('input, textarea, [contenteditable]')) nodes.push(root);
  nodes.push(...root.querySelectorAll('input, textarea, [contenteditable="true"]'));
  let changed = 0;
  for (const el of nodes) {
    const decision = shouldSpellCheck(el);
    if (decision === null) continue;
    el.setAttribute('spellcheck', decision ? 'true' : 'false');
    // React re-renders do not remove attributes it did not set, so this sticks.
    el.setAttribute('data-spellcheck-auto', '1');
    changed += 1;
  }
  return changed;
};

let observer = null;

/** Start (once) marking current and future inputs. Returns a stop function. */
export const startSpellCheck = (doc = typeof document !== 'undefined' ? document : null) => {
  if (!doc || observer) return () => {};
  applySpellCheck(doc);
  observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      m.addedNodes.forEach((node) => { if (node.nodeType === 1) applySpellCheck(node); });
    }
  });
  observer.observe(doc.body || doc.documentElement, { childList: true, subtree: true });
  return () => { observer?.disconnect(); observer = null; };
};
