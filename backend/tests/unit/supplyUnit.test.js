import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeUnit, parseRate, SUPPLY_UNITS } from '../../src/utils/supplyUnit.js';

describe('normalizeUnit', () => {
    test('the four standard units are accepted as they are', () => {
        for (const unit of SUPPLY_UNITS) assert.deepEqual(normalizeUnit(unit), { ok: true, unit });
    });

    test('everyday spellings become the standard unit', () => {
        const cases = { kg: 'Kg', KG: 'Kg', ' kgs ': 'Kg', kilogram: 'Kg', gm: 'Gram', Grams: 'Gram', g: 'Gram', ltr: 'Litre', liter: 'Litre', LITRES: 'Litre', l: 'Litre', ML: 'ml', Millilitre: 'ml' };
        for (const [typed, expected] of Object.entries(cases)) assert.deepEqual(normalizeUnit(typed), { ok: true, unit: expected }, typed);
    });

    test('"Other": the supplier\'s own word is kept, tidied up', () => {
        assert.deepEqual(normalizeUnit('  piece '), { ok: true, unit: 'piece' });
        assert.deepEqual(normalizeUnit('Box   of 12'), { ok: true, unit: 'Box of 12' });
        assert.deepEqual(normalizeUnit('dozen'), { ok: true, unit: 'dozen' });
        assert.deepEqual(normalizeUnit('m.t.'), { ok: true, unit: 'm.t.' });
        assert.deepEqual(normalizeUnit('किलो'), { ok: true, unit: 'किलो' });
    });

    test('a unit is required unless said otherwise', () => {
        for (const empty of [undefined, null, '', '   ']) assert.equal(normalizeUnit(empty).ok, false);
        assert.deepEqual(normalizeUnit('', { required: false }), { ok: true, unit: '' });
        assert.deepEqual(normalizeUnit(undefined, { required: false }), { ok: true, unit: '' });
    });

    test('numbers, symbols, objects and very long text are refused', () => {
        for (const bad of ['100', '12.5', '<b>kg</b>', '$$$', '@#', 5, {}, [], 'x'.repeat(21)]) assert.equal(normalizeUnit(bad).ok, false, String(bad));
        assert.equal(normalizeUnit('x'.repeat(20)).ok, true);
    });
});

describe('parseRate', () => {
    test('numbers and numeric text, zero or more', () => {
        assert.equal(parseRate(100), 100);
        assert.equal(parseRate('99.5'), 99.5);
        assert.equal(parseRate(' 7 '), 7);
        assert.equal(parseRate(0), 0);
    });

    test('everything else is not a rate', () => {
        for (const bad of [undefined, null, '', 'abc', '-5', -1, NaN, Infinity, '1e999', {}]) assert.equal(parseRate(bad), null, String(bad));
    });
});
