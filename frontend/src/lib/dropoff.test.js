import { describe, it, expect } from 'vitest';
import {
  DEFAULT_NORMAL_MIN_DROPOFF_DAYS, normalMinDropoffDays, normalMinDropoffDaysFromConfigs, minDropoffDays, minDropoffHours,
} from './dropoff';

describe('normalMinDropoffDays', () => {
  it('defaults to 3 days when nothing is configured', () => {
    expect(DEFAULT_NORMAL_MIN_DROPOFF_DAYS).toBe(3);
    for (const v of [undefined, null, '', 'abc', NaN, 2.5, {}]) expect(normalMinDropoffDays(v)).toBe(3);
  });

  it('uses the admin value, clamped to 1..30', () => {
    expect(normalMinDropoffDays(5)).toBe(5);
    expect(normalMinDropoffDays('4')).toBe(4);
    expect(normalMinDropoffDays(0)).toBe(1);
    expect(normalMinDropoffDays(-3)).toBe(1);
    expect(normalMinDropoffDays(99)).toBe(30);
  });

  it('reads it from the admin config list, falling back to the default', () => {
    expect(normalMinDropoffDaysFromConfigs([{ key: 'x', value: 1 }, { key: 'normal_min_dropoff_days', value: 6 }])).toBe(6);
    expect(normalMinDropoffDaysFromConfigs([{ key: 'x', value: 1 }])).toBe(3);
    expect(normalMinDropoffDaysFromConfigs(undefined)).toBe(3);
    expect(normalMinDropoffDaysFromConfigs({ message: 'error' })).toBe(3);
  });
});

describe('minDropoffDays / minDropoffHours', () => {
  it('normal delivery: earliest drop-off is 3 days after pickup by default', () => {
    expect(minDropoffDays({})).toBe(3);
    expect(minDropoffHours({})).toBe(72);
    expect(minDropoffDays({ isExpress: false, maxServiceTime: 1 })).toBe(3);
  });

  it('follows the admin setting', () => {
    expect(minDropoffDays({ normalDays: 5 })).toBe(5);
    expect(minDropoffDays({ normalDays: 1 })).toBe(1);
    expect(minDropoffHours({ normalDays: 2 })).toBe(48);
  });

  it('a service that takes longer than the setting still wins', () => {
    expect(minDropoffDays({ normalDays: 3, maxServiceTime: 5 })).toBe(5);
    expect(minDropoffDays({ normalDays: 3, maxServiceTime: 2 })).toBe(3);
    expect(minDropoffDays({ normalDays: 3, maxServiceTime: 2.2 })).toBe(3);
    expect(minDropoffDays({ normalDays: 3, maxServiceTime: 3.4 })).toBe(4);
  });

  it('express delivery is unaffected by the normal-delivery setting', () => {
    expect(minDropoffDays({ isExpress: true, normalDays: 7, maxServiceTime: 4 })).toBe(1);
    expect(minDropoffHours({ isExpress: true })).toBe(24);
  });
});

describe('express rules in the customer app', () => {
  const IRON_RULE = { serviceType: 'Iron', enabled: true, cutoffTime: '13:00', daysBeforeCutoff: 0, timeBeforeCutoff: '18:00', daysAfterCutoff: 1, timeAfterCutoff: '09:00' };
  const ironService = { _id: 'a', name: 'Shirt Press', mainCategory: 'Laundry', subCategoryName: 'Iron', serviceTime: 1 };
  const washService = { _id: 'b', itemName: 'Wash & Fold', categoryId: { mainCategory: 'Laundry', subCategory: 'Wash' } };

  it('reads the rules from the admin config list and ignores broken ones', async () => {
    const { expressRulesFromConfigs } = await import('./dropoff');
    expect(expressRulesFromConfigs([{ key: 'express_delivery_rules', value: [IRON_RULE, { junk: 1 }] }])).toEqual([IRON_RULE]);
    expect(expressRulesFromConfigs([{ key: 'other', value: 1 }])).toEqual([]);
    expect(expressRulesFromConfigs(undefined)).toEqual([]);
    expect(expressRulesFromConfigs([{ key: 'express_delivery_rules', value: 'x' }])).toEqual([]);
  });

  it('isoFromDate uses the customer\'s own calendar day', async () => {
    const { isoFromDate } = await import('./dropoff');
    expect(isoFromDate(new Date(2026, 11, 2, 23, 59))).toBe('2026-12-02');
    expect(isoFromDate(new Date(2026, 0, 5, 0, 1))).toBe('2026-01-05');
    expect(isoFromDate('nonsense')).toBe('');
  });

  it('ruleInfoOf understands both kinds of service objects the app holds', async () => {
    const { ruleInfoOf } = await import('./dropoff');
    expect(ruleInfoOf(ironService)).toMatchObject({ name: 'Shirt Press', category: 'Laundry', subCategory: 'Iron', completionTime: 1 });
    expect(ruleInfoOf(washService)).toMatchObject({ name: 'Wash & Fold', category: 'Laundry', subCategory: 'Wash' });
    expect(ruleInfoOf({ name: 'X', category: { mainCategory: 'Home' }, subCategory: { name: 'Curtains' } })).toMatchObject({ category: 'Home', subCategory: 'Curtains' });
  });

  it('planCartDropoff: Iron picked up in the morning can be back the same evening; a Date or an ISO string both work', async () => {
    const { planCartDropoff } = await import('./dropoff');
    const base = { isExpress: true, pickupTime: '09:00 AM - 11:00 AM', services: [ironService], rules: [IRON_RULE] };
    expect(planCartDropoff({ ...base, pickupDate: '2026-12-01' }).earliest).toEqual({ date: '2026-12-01', minutes: 1080 });
    expect(planCartDropoff({ ...base, pickupDate: new Date(2026, 11, 1, 15, 0) }).earliest).toEqual({ date: '2026-12-01', minutes: 1080 });
    expect(planCartDropoff({ ...base, pickupDate: '2026-12-01', pickupTime: '01:00 PM - 03:00 PM' }).earliest).toEqual({ date: '2026-12-02', minutes: 540 });
  });

  it('planCartDropoff: names the services that have no express delivery', async () => {
    const { planCartDropoff } = await import('./dropoff');
    const plan = planCartDropoff({ isExpress: true, pickupDate: '2026-12-01', pickupTime: '09:00 AM - 11:00 AM', services: [ironService, washService], rules: [{ ...IRON_RULE, enabled: false }] });
    expect(plan.blocked).toEqual(['Shirt Press']);
  });

  it('planCartDropoff: normal delivery uses the admin\'s days and ignores express rules', async () => {
    const { planCartDropoff } = await import('./dropoff');
    const plan = planCartDropoff({ isExpress: false, pickupDate: '2026-12-01', pickupTime: '09:00 AM - 11:00 AM', services: [ironService], normalDays: 4, rules: [{ ...IRON_RULE, enabled: false }] });
    expect(plan.earliest).toEqual({ date: '2026-12-05', minutes: 540 });
    expect(plan.blocked).toEqual([]);
  });

  it('planCartDropoff gives null while the pickup is not chosen yet', async () => {
    const { planCartDropoff } = await import('./dropoff');
    expect(planCartDropoff({ isExpress: false, pickupDate: '', pickupTime: '', services: [] })).toBeNull();
    expect(planCartDropoff({ isExpress: true, pickupDate: '2026-12-01', pickupTime: 'later', services: [] })).toBeNull();
  });

  it('expressPromisesFor lists only the services that have an express rule that is on', async () => {
    const { expressPromisesFor } = await import('./dropoff');
    const promises = expressPromisesFor([ironService, washService], [IRON_RULE]);
    expect(promises).toHaveLength(1);
    expect(promises[0].service).toBe('Shirt Press');
    expect(expressPromisesFor([ironService], [{ ...IRON_RULE, enabled: false }])).toEqual([]);
  });

  it('DROPOFF_TIME_SLOTS are all readable slots', async () => {
    const { DROPOFF_TIME_SLOTS } = await import('./dropoff');
    const { slotStartMinutes } = await import('../../../shared/dropoffRules.mjs');
    expect(DROPOFF_TIME_SLOTS).toHaveLength(8);
    DROPOFF_TIME_SLOTS.forEach((slot) => expect(slotStartMinutes(slot)).not.toBeNull());
  });
});
