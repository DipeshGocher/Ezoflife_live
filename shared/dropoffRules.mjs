/**
 * Drop-off rules, shared by the customer app, the admin panel and the server so all three agree.
 *
 * Normal delivery: the earliest drop-off is N days after the pickup date (admin setting, default 3), or the
 * service's own completion time if that is longer.
 *
 * Express delivery: the admin can set a rule per service type, for example
 *   "Iron: pickup before 1:00 PM -> same-day drop-off from 6:00 PM, otherwise next day from 9:00 AM".
 * A service type with a rule that is switched off has no express delivery at all. A service type with no rule
 * keeps the standard express promise (drop-off the next day, at the pickup time).
 *
 * Dates are plain "YYYY-MM-DD" strings and times are minutes since midnight, so the answer does not depend on the
 * time zone of whichever machine works it out.
 */

export const EXPRESS_RULES_CONFIG_KEY = 'express_delivery_rules';
export const ANY_SERVICE = '*';
export const MAX_EXPRESS_RULES = 50;
export const MAX_RULE_DAYS = 7;
export const DEFAULT_NORMAL_MIN_DROPOFF_DAYS = 3;
export const MIN_NORMAL_DROPOFF_DAYS = 1;
export const MAX_NORMAL_DROPOFF_DAYS = 30;
const DEFAULT_EXPRESS_DAYS = 1;
const DEFAULT_PICKUP_WINDOW_MINUTES = 120;

const pad = (n) => String(n).padStart(2, '0');

/** "13:00" -> 780. Anything else -> null. */
export const clockToMinutes = (value) => {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value ?? '').trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

/** 780 -> "13:00". */
export const minutesToClock = (minutes) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

/** 780 -> "1:00 PM". */
export const formatClock12 = (minutes) => {
  const h24 = Math.floor(minutes / 60);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${pad(minutes % 60)} ${h24 >= 12 ? 'PM' : 'AM'}`;
};

const slotPart = (slot, index) => {
  const part = String(slot ?? '').split(/\s*[-–]\s*/)[index];
  const match = /^(\d{1,2}):([0-5]\d)\s*(AM|PM)$/i.exec((part || '').trim());
  if (!match) return null;
  const hour = Number(match[1]);
  if (hour < 1 || hour > 12) return null;
  return (hour % 12 + (match[3].toUpperCase() === 'PM' ? 12 : 0)) * 60 + Number(match[2]);
};

/** "07:00 AM - 09:00 AM" -> 420 (the slot's start). */
export const slotStartMinutes = (slot) => slotPart(slot, 0);
/** "07:00 AM - 09:00 AM" -> 540 (the slot's end), or null when the slot has no end. */
export const slotEndMinutes = (slot) => slotPart(slot, 1);

export const isIsoDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export const addDaysIso = (iso, days) => {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

/** The configured number of days for normal delivery, as a safe whole number (falls back to the default). */
export const normalizeNormalDays = (value) => {
  const n = Number(value);
  if (value === null || value === undefined || value === '' || !Number.isInteger(n)) return DEFAULT_NORMAL_MIN_DROPOFF_DAYS;
  return Math.min(MAX_NORMAL_DROPOFF_DAYS, Math.max(MIN_NORMAL_DROPOFF_DAYS, n));
};

const labelsOf = (service) => [service?.name, service?.itemName, service?.category, service?.mainCategory, service?.subCategory, service?.subCategoryName, service?.serviceType]
  .filter((v) => typeof v === 'string' && v.trim())
  .map((v) => v.trim().toLowerCase());

/** The name to show for a service in messages. */
export const serviceLabel = (service) => service?.name || service?.itemName || service?.subCategoryName || service?.subCategory || service?.category || 'This service';

/**
 * The rule for a service: a rule whose service type equals the service's name, category or sub-category
 * (ignoring case). A specific rule wins over the "all services" rule.
 */
export const matchRule = (rules, service) => {
  if (!Array.isArray(rules) || !rules.length) return null;
  const labels = labelsOf(service);
  const specific = rules.find((rule) => rule.serviceType !== ANY_SERVICE && labels.includes(String(rule.serviceType).trim().toLowerCase()));
  return specific || rules.find((rule) => rule.serviceType === ANY_SERVICE) || null;
};

const isWholeDays = (value) => Number.isInteger(value) && value >= 0 && value <= MAX_RULE_DAYS;

/**
 * Check what the admin entered. Returns { ok: true, rules } (cleaned) or { ok: false, message }.
 * Each rule: { id?, serviceType, enabled, cutoffTime, daysBeforeCutoff, timeBeforeCutoff, daysAfterCutoff, timeAfterCutoff }.
 */
export const validateExpressRules = (raw) => {
  if (!Array.isArray(raw)) return { ok: false, message: 'Express delivery rules must be a list.' };
  if (raw.length > MAX_EXPRESS_RULES) return { ok: false, message: `You can set up to ${MAX_EXPRESS_RULES} express delivery rules.` };

  const seen = new Set();
  const rules = [];
  for (let i = 0; i < raw.length; i += 1) {
    const rule = raw[i];
    const where = `Rule ${i + 1}`;
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) return { ok: false, message: `${where} is not valid.` };

    const serviceType = String(rule.serviceType ?? '').replace(/\s+/g, ' ').trim();
    if (!serviceType) return { ok: false, message: `${where}: choose the service type this rule is for.` };
    if (serviceType.length > 60) return { ok: false, message: `${where}: the service type must be 60 characters or fewer.` };
    const key = serviceType.toLowerCase();
    if (seen.has(key)) return { ok: false, message: `There is more than one rule for "${serviceType}". Keep one.` };
    seen.add(key);

    if (rule.enabled !== undefined && typeof rule.enabled !== 'boolean') return { ok: false, message: `${where} (${serviceType}): on/off must be true or false.` };
    const enabled = rule.enabled !== false;

    const cutoff = clockToMinutes(rule.cutoffTime);
    if (cutoff === null) return { ok: false, message: `${where} (${serviceType}): enter the pickup cut-off time, like 13:00.` };
    const timeBefore = clockToMinutes(rule.timeBeforeCutoff);
    const timeAfter = clockToMinutes(rule.timeAfterCutoff);
    if (timeBefore === null || timeAfter === null) return { ok: false, message: `${where} (${serviceType}): enter the earliest drop-off times, like 18:00.` };
    const daysBefore = typeof rule.daysBeforeCutoff === 'string' && rule.daysBeforeCutoff.trim() !== '' ? Number(rule.daysBeforeCutoff) : rule.daysBeforeCutoff;
    const daysAfter = typeof rule.daysAfterCutoff === 'string' && rule.daysAfterCutoff.trim() !== '' ? Number(rule.daysAfterCutoff) : rule.daysAfterCutoff;
    if (!isWholeDays(daysBefore) || !isWholeDays(daysAfter)) {
      return { ok: false, message: `${where} (${serviceType}): days must be whole numbers from 0 (same day) to ${MAX_RULE_DAYS}.` };
    }
    // A later pickup must never be promised an earlier drop-off than an earlier pickup.
    if (daysAfter < daysBefore || (daysAfter === daysBefore && timeAfter < timeBefore)) {
      return { ok: false, message: `${where} (${serviceType}): pickups after the cut-off cannot get an earlier drop-off than pickups before it.` };
    }

    const clean = { serviceType, enabled, cutoffTime: minutesToClock(cutoff), daysBeforeCutoff: daysBefore, timeBeforeCutoff: minutesToClock(timeBefore), daysAfterCutoff: daysAfter, timeAfterCutoff: minutesToClock(timeAfter) };
    if (typeof rule.id === 'string' && rule.id.trim()) clean.id = rule.id.trim().slice(0, 64);
    rules.push(clean);
  }
  return { ok: true, rules };
};

/** The rules from a stored config value: only valid ones, never throws. */
export const rulesFromConfig = (value) => {
  if (!Array.isArray(value)) return [];
  return value.flatMap((rule) => {
    const checked = validateExpressRules([rule]);
    return checked.ok ? checked.rules : [];
  });
};

const dayWord = (days) => (days === 0 ? 'the same day' : days === 1 ? 'the next day' : `${days} days later`);

/** One line the admin and the customer can read, e.g. "Pickup before 1:00 PM: same day, from 6:00 PM. Otherwise: the next day, from 9:00 AM." */
export const describeRule = (rule) => {
  if (!rule.enabled) return 'Express delivery is not available for this service.';
  const before = `${dayWord(rule.daysBeforeCutoff)}, from ${formatClock12(clockToMinutes(rule.timeBeforeCutoff))}`;
  const after = `${dayWord(rule.daysAfterCutoff)}, from ${formatClock12(clockToMinutes(rule.timeAfterCutoff))}`;
  return `Pickup before ${formatClock12(clockToMinutes(rule.cutoffTime))}: drop-off ${before}. Otherwise: ${after}.`;
};

const later = (a, b) => (!a || b.date > a.date || (b.date === a.date && b.minutes > a.minutes) ? b : a);

/**
 * Work out the earliest drop-off for an order.
 *
 * @param {object} input
 * @param {'Normal'|'Express'} input.mode
 * @param {string} input.pickupDate  "YYYY-MM-DD"
 * @param {string} input.pickupTime  slot, like "11:00 AM - 01:00 PM"
 * @param {Array}  input.services    [{ name, category, subCategory, serviceType, completionTime }]
 * @param {number} [input.normalDays]
 * @param {Array}  [input.rules]     clean express rules
 * @returns {{ ok: false, reason: string } | { ok: true, mode, earliest: { date, minutes }, blocked: string[], ruleFor: object[] }}
 */
export const planDropoff = ({ mode, pickupDate, pickupTime, services = [], normalDays = DEFAULT_NORMAL_MIN_DROPOFF_DAYS, rules = [] }) => {
  const start = slotStartMinutes(pickupTime);
  if (!isIsoDate(pickupDate) || start === null) return { ok: false, reason: 'The pickup date or time is not valid.' };

  if (mode !== 'Express') {
    const longest = services.reduce((max, s) => Math.max(max, Number(s?.completionTime) || 0), 0);
    const days = Math.max(MIN_NORMAL_DROPOFF_DAYS, normalizeNormalDays(normalDays), Math.ceil(longest));
    return { ok: true, mode: 'Normal', earliest: { date: addDaysIso(pickupDate, days), minutes: start }, blocked: [], ruleFor: [], days };
  }

  const end = slotEndMinutes(pickupTime) ?? start + DEFAULT_PICKUP_WINDOW_MINUTES;
  const blocked = [];
  const ruleFor = [];
  let earliest = null;
  for (const service of services.length ? services : [null]) {
    const rule = service ? matchRule(rules, service) : null;
    if (rule && !rule.enabled) {
      blocked.push(serviceLabel(service));
      continue;
    }
    if (!rule) {
      earliest = later(earliest, { date: addDaysIso(pickupDate, DEFAULT_EXPRESS_DAYS), minutes: start });
      continue;
    }
    ruleFor.push({ service: serviceLabel(service), rule });
    const early = start < clockToMinutes(rule.cutoffTime);
    const days = early ? rule.daysBeforeCutoff : rule.daysAfterCutoff;
    const time = clockToMinutes(early ? rule.timeBeforeCutoff : rule.timeAfterCutoff);
    const date = addDaysIso(pickupDate, days);
    // Never promise a drop-off before the pickup window has ended.
    earliest = later(earliest, { date, minutes: date === pickupDate ? Math.max(time, end) : time });
  }
  if (!earliest) earliest = { date: addDaysIso(pickupDate, DEFAULT_EXPRESS_DAYS), minutes: start };
  return { ok: true, mode: 'Express', earliest, blocked, ruleFor };
};

/** Is a drop-off slot (date + slot text) at or after the earliest allowed drop-off? */
export const isDropoffAllowed = (earliest, dropDate, dropTime) => {
  const minutes = slotStartMinutes(dropTime);
  if (!earliest || !isIsoDate(dropDate) || minutes === null) return false;
  return dropDate > earliest.date || (dropDate === earliest.date && minutes >= earliest.minutes);
};
