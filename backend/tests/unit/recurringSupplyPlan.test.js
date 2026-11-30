import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { nextRunDate, validateRecurringInput, FREQUENCIES } from '../../src/utils/recurringSupplyPlan.js';

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const at = (y, m, d) => new Date(y, m - 1, d, 10, 30);

describe('nextRunDate', () => {
    test('weekly is exactly seven days later', () => {
        assert.equal(ymd(nextRunDate(at(2026, 12, 1), 'Weekly')), '2026-12-08');
        assert.equal(ymd(nextRunDate(at(2026, 12, 28), 'Weekly')), '2027-01-04');
    });

    test('fortnightly is fourteen days later', () => {
        assert.equal(ymd(nextRunDate(at(2026, 12, 20), 'Fortnightly')), '2027-01-03');
    });

    test('monthly keeps the day of the month', () => {
        assert.equal(ymd(nextRunDate(at(2026, 3, 15), 'Monthly')), '2026-04-15');
        assert.equal(ymd(nextRunDate(at(2026, 12, 15), 'Monthly')), '2027-01-15');
    });

    test('monthly never skips a month when the day does not exist', () => {
        assert.equal(ymd(nextRunDate(at(2026, 1, 31), 'Monthly')), '2026-02-28');
        assert.equal(ymd(nextRunDate(at(2028, 1, 31), 'Monthly')), '2028-02-29', 'leap year');
        assert.equal(ymd(nextRunDate(at(2026, 3, 31), 'Monthly')), '2026-04-30');
    });

    test('the time of day is kept', () => {
        const next = nextRunDate(at(2026, 5, 4), 'Monthly');
        assert.equal(next.getHours(), 10);
        assert.equal(next.getMinutes(), 30);
    });

    test('an unknown frequency is an error, not a silent default', () => {
        assert.throws(() => nextRunDate(new Date(), 'Daily'), /Unknown frequency/);
    });
});

describe('validateRecurringInput', () => {
    test('accepts each supported frequency, case-insensitively', () => {
        for (const f of FREQUENCIES) {
            assert.deepEqual(validateRecurringInput({ frequency: f.toLowerCase() }), { ok: true, frequency: f });
        }
    });

    test('rejects anything else with a clear message', () => {
        for (const bad of [undefined, null, '', 'daily', 'yearly', 42, {}]) {
            const result = validateRecurringInput({ frequency: bad });
            assert.equal(result.ok, false, String(bad));
            assert.match(result.message, /Weekly, Fortnightly, Monthly/);
        }
        assert.equal(validateRecurringInput(undefined).ok, false);
    });
});
