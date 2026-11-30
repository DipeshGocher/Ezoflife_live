import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    clockToMinutes, minutesToClock, formatClock12, slotStartMinutes, slotEndMinutes, isIsoDate, addDaysIso,
    normalizeNormalDays, matchRule, validateExpressRules, rulesFromConfig, describeRule, planDropoff, isDropoffAllowed
} from '../../../shared/dropoffRules.mjs';

// The client's own example: Iron is same day when picked up before 1 PM.
const IRON = { serviceType: 'Iron', enabled: true, cutoffTime: '13:00', daysBeforeCutoff: 0, timeBeforeCutoff: '18:00', daysAfterCutoff: 1, timeAfterCutoff: '09:00' };
const rules = (...list) => { const r = validateExpressRules(list); assert.ok(r.ok, r.message); return r.rules; };
const iron = { name: 'Shirt Iron', category: 'Laundry', subCategory: 'Iron' };
const wash = { name: 'Wash & Fold', category: 'Laundry', subCategory: 'Wash' };

describe('clock and slot helpers', () => {
    test('clockToMinutes accepts 24-hour HH:MM only', () => {
        assert.equal(clockToMinutes('00:00'), 0);
        assert.equal(clockToMinutes('13:00'), 780);
        assert.equal(clockToMinutes('23:59'), 1439);
        for (const bad of ['24:00', '9:00', '13:60', '1 PM', '', null, undefined, 13, '13:00:00']) assert.equal(clockToMinutes(bad), null, String(bad));
    });

    test('minutesToClock and formatClock12', () => {
        assert.equal(minutesToClock(780), '13:00');
        assert.equal(minutesToClock(5), '00:05');
        assert.equal(formatClock12(780), '1:00 PM');
        assert.equal(formatClock12(0), '12:00 AM');
        assert.equal(formatClock12(720), '12:00 PM');
        assert.equal(formatClock12(1110), '6:30 PM');
    });

    test('slot start and end read the customer app\'s slot text', () => {
        assert.equal(slotStartMinutes('07:00 AM - 09:00 AM'), 420);
        assert.equal(slotEndMinutes('07:00 AM - 09:00 AM'), 540);
        assert.equal(slotStartMinutes('11:00 AM - 01:00 PM'), 660);
        assert.equal(slotEndMinutes('11:00 AM - 01:00 PM'), 780);
        assert.equal(slotStartMinutes('12:00 PM - 02:00 PM'), 720, 'noon is 12 PM');
        assert.equal(slotStartMinutes('12:30 AM - 01:00 AM'), 30, 'just after midnight is 12 AM');
        assert.equal(slotStartMinutes('08:00 PM - 10:00 PM'), 1200);
        assert.equal(slotStartMinutes('07:00 AM-09:00 AM'), 420, 'spacing around the dash is optional');
        assert.equal(slotEndMinutes('07:00 AM'), null);
        for (const bad of ['', null, undefined, 'soon', '13:00 PM - 14:00 PM', '00:30 AM - 01:00 AM']) assert.equal(slotStartMinutes(bad), null, String(bad));
    });

    test('dates are checked and moved without time zone surprises', () => {
        assert.equal(isIsoDate('2026-12-02'), true);
        for (const bad of ['2026-02-30', '2026-13-01', '02-12-2026', 'Tue, Dec 2', '', null, 20261202]) assert.equal(isIsoDate(bad), false, String(bad));
        assert.equal(addDaysIso('2026-12-30', 3), '2027-01-02');
        assert.equal(addDaysIso('2028-02-28', 1), '2028-02-29');
        assert.equal(addDaysIso('2026-03-01', -1), '2026-02-28');
        assert.equal(addDaysIso('2026-12-02', 0), '2026-12-02');
    });

    test('normalizeNormalDays keeps the admin number within 1 to 30 and defaults otherwise', () => {
        assert.equal(normalizeNormalDays(5), 5);
        assert.equal(normalizeNormalDays('7'), 7);
        assert.equal(normalizeNormalDays(0), 1);
        assert.equal(normalizeNormalDays(99), 30);
        for (const bad of [undefined, null, '', 'x', 2.5]) assert.equal(normalizeNormalDays(bad), 3, String(bad));
    });
});

describe('validateExpressRules', () => {
    test('accepts the client\'s Iron example and cleans it', () => {
        const result = validateExpressRules([{ ...IRON, serviceType: '  Iron  ', id: 'r1' }]);
        assert.equal(result.ok, true);
        assert.deepEqual(result.rules, [{ ...IRON, id: 'r1' }]);
    });

    test('an empty list is fine: nothing is configured', () => {
        assert.deepEqual(validateExpressRules([]), { ok: true, rules: [] });
    });

    test('days may arrive as numeric strings from a form', () => {
        const result = validateExpressRules([{ ...IRON, daysBeforeCutoff: '0', daysAfterCutoff: '2' }]);
        assert.equal(result.ok, true);
        assert.equal(result.rules[0].daysAfterCutoff, 2);
    });

    test('rejects what cannot be understood, with a message that names the rule', () => {
        const bad = (patch, pattern) => {
            const r = validateExpressRules([{ ...IRON, ...patch }]);
            assert.equal(r.ok, false, JSON.stringify(patch));
            assert.match(r.message, pattern, JSON.stringify(patch));
        };
        bad({ serviceType: '' }, /choose the service type/);
        bad({ serviceType: 'x'.repeat(61) }, /60 characters/);
        bad({ cutoffTime: '1pm' }, /cut-off time/);
        bad({ cutoffTime: undefined }, /cut-off time/);
        bad({ timeBeforeCutoff: '25:00' }, /drop-off times/);
        bad({ timeAfterCutoff: '' }, /drop-off times/);
        bad({ daysBeforeCutoff: -1 }, /whole numbers from 0/);
        bad({ daysBeforeCutoff: 1.5 }, /whole numbers from 0/);
        bad({ daysAfterCutoff: 8 }, /whole numbers from 0/);
        bad({ daysAfterCutoff: 'soon' }, /whole numbers from 0/);
        bad({ daysAfterCutoff: null }, /whole numbers from 0/);
        bad({ enabled: 'yes' }, /true or false/);
        assert.equal(validateExpressRules('nope').ok, false);
        assert.equal(validateExpressRules([null]).ok, false);
        assert.equal(validateExpressRules([[]]).ok, false);
        assert.equal(validateExpressRules({ 0: IRON }).ok, false);
    });

    test('a later pickup can never be promised an earlier drop-off', () => {
        const earlier = validateExpressRules([{ ...IRON, daysBeforeCutoff: 1, daysAfterCutoff: 0 }]);
        assert.equal(earlier.ok, false);
        assert.match(earlier.message, /cannot get an earlier drop-off/);
        const sameDayEarlier = validateExpressRules([{ ...IRON, daysBeforeCutoff: 0, timeBeforeCutoff: '18:00', daysAfterCutoff: 0, timeAfterCutoff: '09:00' }]);
        assert.equal(sameDayEarlier.ok, false);
        assert.equal(validateExpressRules([{ ...IRON, daysBeforeCutoff: 1, timeBeforeCutoff: '09:00', daysAfterCutoff: 1, timeAfterCutoff: '09:00' }]).ok, true, 'equal is fine');
    });

    test('one rule per service type, ignoring case and spacing', () => {
        const r = validateExpressRules([IRON, { ...IRON, serviceType: ' iron ' }]);
        assert.equal(r.ok, false);
        assert.match(r.message, /more than one rule for "iron"/);
    });

    test('at most 50 rules', () => {
        const many = Array.from({ length: 51 }, (_, i) => ({ ...IRON, serviceType: `Type ${i}` }));
        assert.equal(validateExpressRules(many).ok, false);
        assert.equal(validateExpressRules(many.slice(0, 50)).ok, true);
    });

    test('a rule that is switched off is still validated and kept', () => {
        const r = validateExpressRules([{ ...IRON, enabled: false }]);
        assert.equal(r.ok, true);
        assert.equal(r.rules[0].enabled, false);
    });

    test('rulesFromConfig never throws and keeps only valid rules', () => {
        assert.deepEqual(rulesFromConfig(undefined), []);
        assert.deepEqual(rulesFromConfig('x'), []);
        assert.deepEqual(rulesFromConfig([{ nonsense: true }, IRON]), [IRON]);
    });
});

describe('matchRule', () => {
    test('matches a service by its name, category or sub-category, ignoring case', () => {
        const r = rules(IRON);
        assert.equal(matchRule(r, iron).serviceType, 'Iron');
        assert.equal(matchRule(r, { name: 'Iron' }).serviceType, 'Iron');
        assert.equal(matchRule(r, { itemName: 'Press', category: 'IRON' }).serviceType, 'Iron');
        assert.equal(matchRule(r, { name: 'x', subCategoryName: 'iron' }).serviceType, 'Iron');
        assert.equal(matchRule(r, wash), null);
        assert.equal(matchRule(r, {}), null);
        assert.equal(matchRule([], iron), null);
        assert.equal(matchRule(undefined, iron), null);
    });

    test('a rule must match a whole label, not part of one', () => {
        assert.equal(matchRule(rules(IRON), { name: 'Ironing Board Cover' }), null);
    });

    test('a specific rule beats the "all services" rule', () => {
        const r = rules({ ...IRON, serviceType: '*', daysBeforeCutoff: 1, daysAfterCutoff: 2 }, IRON);
        assert.equal(matchRule(r, iron).serviceType, 'Iron');
        assert.equal(matchRule(r, wash).serviceType, '*');
    });
});

describe('planDropoff: normal delivery', () => {
    const plan = (over = {}) => planDropoff({ mode: 'Normal', pickupDate: '2026-12-01', pickupTime: '11:00 AM - 01:00 PM', services: [wash], normalDays: 3, ...over });

    test('the earliest drop-off is the admin\'s number of days after pickup, at the pickup time', () => {
        const p = plan();
        assert.equal(p.ok, true);
        assert.deepEqual(p.earliest, { date: '2026-12-04', minutes: 660 });
        assert.equal(plan({ normalDays: 5 }).earliest.date, '2026-12-06');
        assert.equal(plan({ normalDays: undefined }).earliest.date, '2026-12-04', 'default is 3');
    });

    test('a service that takes longer than that wins', () => {
        assert.equal(plan({ services: [wash, { name: 'Suit', completionTime: 6 }] }).earliest.date, '2026-12-07');
        assert.equal(plan({ services: [{ name: 'Suit', completionTime: 2 }] }).earliest.date, '2026-12-04');
        assert.equal(plan({ services: [{ name: 'Suit', completionTime: 2.2 }], normalDays: 1 }).earliest.date, '2026-12-04', 'rounded up');
    });

    test('month and year boundaries', () => {
        assert.equal(plan({ pickupDate: '2026-12-30' }).earliest.date, '2027-01-02');
    });

    test('normal delivery ignores express rules', () => {
        assert.equal(plan({ services: [iron], rules: rules({ ...IRON, enabled: false }) }).blocked.length, 0);
    });

    test('an unreadable pickup cannot be planned', () => {
        for (const patch of [{ pickupDate: 'Tue, Dec 1' }, { pickupTime: 'sometime' }, { pickupDate: undefined }]) {
            assert.equal(plan(patch).ok, false, JSON.stringify(patch));
        }
    });
});

describe('planDropoff: express delivery (the client\'s Iron example)', () => {
    const plan = (over = {}) => planDropoff({ mode: 'Express', pickupDate: '2026-12-01', pickupTime: '09:00 AM - 11:00 AM', services: [iron], rules: rules(IRON), ...over });

    test('Iron picked up before 1 PM is dropped off the same day, from 6 PM', () => {
        const p = plan();
        assert.deepEqual(p.earliest, { date: '2026-12-01', minutes: 1080 });
        assert.deepEqual(p.blocked, []);
        assert.equal(p.ruleFor[0].rule.serviceType, 'Iron');
    });

    test('Iron picked up at or after 1 PM is dropped off the next day, from 9 AM', () => {
        assert.deepEqual(plan({ pickupTime: '01:00 PM - 03:00 PM' }).earliest, { date: '2026-12-02', minutes: 540 }, 'exactly 1 PM is not before 1 PM');
        assert.deepEqual(plan({ pickupTime: '05:00 PM - 07:00 PM' }).earliest, { date: '2026-12-02', minutes: 540 });
    });

    test('a pickup slot that starts before the cut-off counts as before it, even if it ends after', () => {
        assert.deepEqual(plan({ pickupTime: '12:00 PM - 02:00 PM' }).earliest, { date: '2026-12-01', minutes: 1080 });
        assert.deepEqual(plan({ pickupTime: '11:00 AM - 01:00 PM' }).earliest, { date: '2026-12-01', minutes: 1080 });
    });

    test('the admin can change the day and the time', () => {
        const r = rules({ ...IRON, cutoffTime: '10:30', daysBeforeCutoff: 1, timeBeforeCutoff: '12:00', daysAfterCutoff: 2, timeAfterCutoff: '20:00' });
        assert.deepEqual(plan({ rules: r, pickupTime: '09:00 AM - 11:00 AM' }).earliest, { date: '2026-12-02', minutes: 720 });
        assert.deepEqual(plan({ rules: r, pickupTime: '11:00 AM - 01:00 PM' }).earliest, { date: '2026-12-03', minutes: 1200 });
    });

    test('a same-day drop-off is never promised before the pickup window has ended', () => {
        const early = rules({ ...IRON, timeBeforeCutoff: '09:00' });
        assert.deepEqual(plan({ rules: early, pickupTime: '11:00 AM - 01:00 PM' }).earliest, { date: '2026-12-01', minutes: 780 });
    });

    test('services with no rule keep the standard express promise: the next day at the pickup time', () => {
        assert.deepEqual(plan({ services: [wash] }).earliest, { date: '2026-12-02', minutes: 540 });
        assert.deepEqual(plan({ services: [wash], rules: [] }).earliest, { date: '2026-12-02', minutes: 540 });
    });

    test('a mixed order waits for its slowest service', () => {
        assert.deepEqual(plan({ services: [iron, wash] }).earliest, { date: '2026-12-02', minutes: 540 });
        const slower = rules({ ...IRON, serviceType: 'Wash', daysBeforeCutoff: 2, daysAfterCutoff: 3 }, IRON);
        assert.deepEqual(plan({ services: [iron, wash], rules: slower }).earliest, { date: '2026-12-03', minutes: 1080 }, 'wash: two days later, from 6 PM');
    });

    test('a service whose rule is switched off has no express delivery', () => {
        const off = rules({ ...IRON, enabled: false });
        const p = plan({ rules: off });
        assert.deepEqual(p.blocked, ['Shirt Iron']);
        const mixed = plan({ rules: off, services: [iron, wash] });
        assert.deepEqual(mixed.blocked, ['Shirt Iron'], 'only the blocked one is named');
    });

    test('with no services yet, the standard promise applies', () => {
        assert.deepEqual(plan({ services: [] }).earliest, { date: '2026-12-02', minutes: 540 });
    });

    test('works across a month end', () => {
        assert.equal(plan({ pickupDate: '2026-12-31', pickupTime: '05:00 PM - 07:00 PM' }).earliest.date, '2027-01-01');
    });
});

describe('isDropoffAllowed', () => {
    const earliest = { date: '2026-12-01', minutes: 1080 }; // 6 PM
    test('a later day is allowed, an earlier day is not', () => {
        assert.equal(isDropoffAllowed(earliest, '2026-12-02', '07:00 AM - 09:00 AM'), true);
        assert.equal(isDropoffAllowed(earliest, '2026-11-30', '08:00 PM - 10:00 PM'), false);
    });

    test('on the day itself, a slot must start at or after the earliest time', () => {
        assert.equal(isDropoffAllowed(earliest, '2026-12-01', '05:00 PM - 07:00 PM'), false);
        assert.equal(isDropoffAllowed(earliest, '2026-12-01', '07:00 PM - 09:00 PM'), true);
        assert.equal(isDropoffAllowed({ date: '2026-12-01', minutes: 1020 }, '2026-12-01', '05:00 PM - 07:00 PM'), true, 'exactly at the earliest');
    });

    test('unreadable input is never allowed', () => {
        assert.equal(isDropoffAllowed(earliest, 'Tue, Dec 1', '07:00 PM - 09:00 PM'), false);
        assert.equal(isDropoffAllowed(earliest, '2026-12-01', 'evening'), false);
        assert.equal(isDropoffAllowed(null, '2026-12-01', '07:00 PM - 09:00 PM'), false);
    });
});

describe('describeRule', () => {
    test('says what the rule promises in plain words', () => {
        assert.equal(describeRule(rules(IRON)[0]), 'Pickup before 1:00 PM: drop-off the same day, from 6:00 PM. Otherwise: the next day, from 9:00 AM.');
        assert.equal(describeRule(rules({ ...IRON, daysBeforeCutoff: 1, daysAfterCutoff: 3 })[0]), 'Pickup before 1:00 PM: drop-off the next day, from 6:00 PM. Otherwise: 3 days later, from 9:00 AM.');
        assert.equal(describeRule(rules({ ...IRON, enabled: false })[0]), 'Express delivery is not available for this service.');
    });
});
