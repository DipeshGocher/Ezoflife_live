import {
  EXPRESS_RULES_CONFIG_KEY,
  planDropoff,
  isDropoffAllowed,
  rulesFromConfig,
  describeRule,
  matchRule,
  serviceLabel,
  formatClock12,
  validateExpressRules,
} from '../../../shared/dropoffRules.mjs';

/**
 * Earliest drop-off rules for the customer's pickup / drop-off slots.
 *
 * Normal delivery: the admin sets how many days after the pickup date the earliest drop-off is
 * (Admin → Pricing config → "Normal delivery: earliest drop-off"). The default is 3 days.
 * A service that takes longer than that (its own completion time) still wins.
 * Express delivery keeps its own, shorter rule.
 */
export const DEFAULT_NORMAL_MIN_DROPOFF_DAYS = 3;
export const MIN_NORMAL_DROPOFF_DAYS = 1;
export const MAX_NORMAL_DROPOFF_DAYS = 30;
export const NORMAL_DROPOFF_CONFIG_KEY = 'normal_min_dropoff_days';

/** The configured number of days, as a safe whole number (falls back to the default). */
export const normalMinDropoffDays = (value) => {
  const n = Number(value);
  if (value === null || value === undefined || value === '' || !Number.isInteger(n)) return DEFAULT_NORMAL_MIN_DROPOFF_DAYS;
  return Math.min(MAX_NORMAL_DROPOFF_DAYS, Math.max(MIN_NORMAL_DROPOFF_DAYS, n));
};

/** Pick the value out of the list returned by GET /admin/config. */
export const normalMinDropoffDaysFromConfigs = (configs) => {
  const row = Array.isArray(configs) ? configs.find((c) => c && c.key === NORMAL_DROPOFF_CONFIG_KEY) : null;
  return normalMinDropoffDays(row?.value);
};

/** Days between the pickup date and the earliest allowed drop-off date. */
export const minDropoffDays = ({ isExpress = false, maxServiceTime = 0, normalDays = DEFAULT_NORMAL_MIN_DROPOFF_DAYS } = {}) => {
  if (isExpress) return 1;
  return Math.max(1, normalMinDropoffDays(normalDays), Math.ceil(Number(maxServiceTime) || 0));
};

export const minDropoffHours = (options) => minDropoffDays(options) * 24;

// ---------------------------------------------------------------------------------------------
// Express rules per service type, and the one function the home page, the cart and the server all
// agree on. The rule engine lives in shared/dropoffRules.mjs.
// ---------------------------------------------------------------------------------------------

export { EXPRESS_RULES_CONFIG_KEY, isDropoffAllowed, describeRule, matchRule, serviceLabel, formatClock12, validateExpressRules };

/** The admin's express rules out of the list returned by GET /admin/config. */
export const expressRulesFromConfigs = (configs) => {
  const row = Array.isArray(configs) ? configs.find((c) => c && c.key === EXPRESS_RULES_CONFIG_KEY) : null;
  return rulesFromConfig(row?.value);
};

const pad = (n) => String(n).padStart(2, '0');

/** A Date as the "YYYY-MM-DD" of the customer's own calendar day (not UTC). */
export const isoFromDate = (date) => {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** What the drop-off rules need to know about a service object from the customer app. */
export const ruleInfoOf = (service) => ({
  name: service?.name || service?.itemName,
  category: service?.mainCategory || (typeof service?.category === 'string' ? service.category : service?.category?.mainCategory) || service?.categoryId?.mainCategory,
  subCategory: service?.subCategoryName || (typeof service?.subCategory === 'string' ? service.subCategory : service?.subCategory?.name) || service?.categoryId?.subCategory,
  serviceType: service?.serviceType,
  completionTime: service?.completionTime || service?.serviceTime,
});

/**
 * The earliest drop-off for the customer's order, or null when it cannot be worked out yet.
 * `pickupDate` is a Date or "YYYY-MM-DD"; `pickupTime` is the slot text.
 * Returns { earliest: { date, minutes }, blocked: [names], mode, days? }.
 */
export const planCartDropoff = ({ isExpress, pickupDate, pickupTime, services = [], normalDays, rules = [] }) => {
  const iso = typeof pickupDate === 'string' ? pickupDate : isoFromDate(pickupDate);
  const plan = planDropoff({ mode: isExpress ? 'Express' : 'Normal', pickupDate: iso, pickupTime, services: services.map(ruleInfoOf), normalDays, rules });
  return plan.ok ? plan : null;
};

/** The express rules that apply to the services in the cart, for showing the customer what is promised. */
export const expressPromisesFor = (services, rules) => (services || [])
  .map((service) => ({ service: serviceLabel(ruleInfoOf(service)), rule: matchRule(rules, ruleInfoOf(service)) }))
  .filter((entry) => entry.rule && entry.rule.enabled);

/** The pickup / drop-off slots the customer app offers, in order (same list as the home page's slot picker). */
export const DROPOFF_TIME_SLOTS = [
  '07:00 AM - 09:00 AM',
  '09:00 AM - 11:00 AM',
  '11:00 AM - 01:00 PM',
  '01:00 PM - 03:00 PM',
  '03:00 PM - 05:00 PM',
  '05:00 PM - 07:00 PM',
  '07:00 PM - 09:00 PM',
  '08:00 PM - 10:00 PM',
];
