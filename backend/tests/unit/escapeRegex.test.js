import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { escapeRegex, exactCaseInsensitive } from '../../src/utils/escapeRegex.js';

describe('escapeRegex / exactCaseInsensitive', () => {
    test('names containing regex metacharacters no longer throw', () => {
        for (const name of ['Soap (Bar)', 'C++', 'Detergent [5kg]', 'Wash*', 'a.b', 'Cleaner?', '50% off | sale', 'Back\\slash', '$pecial^']) {
            assert.doesNotThrow(() => exactCaseInsensitive(name), name);
        }
        // proves the old behaviour was broken
        assert.throws(() => new RegExp('^Soap (Bar$', 'i'));
        assert.throws(() => new RegExp('^C++$', 'i'));
    });

    test('matches the name literally and case-insensitively, whole string only', () => {
        const re = exactCaseInsensitive('Soap (Bar)');
        assert.ok(re.test('soap (bar)'));
        assert.ok(re.test('SOAP (BAR)'));
        assert.ok(!re.test('Soap Bar'));          // parens are literal, not a group
        assert.ok(!re.test('Premium Soap (Bar)')); // anchored
        assert.ok(!re.test('Soap (Bar) extra'));
    });

    test('. and * are literal, not wildcards', () => {
        assert.ok(!exactCaseInsensitive('a.b').test('axb'));
        assert.ok(exactCaseInsensitive('a.b').test('a.b'));
        assert.ok(!exactCaseInsensitive('.*').test('anything'));
    });

    test('trims surrounding whitespace and tolerates null/undefined', () => {
        assert.ok(exactCaseInsensitive('  Soda  ').test('soda'));
        assert.equal(escapeRegex(undefined), '');
        assert.equal(escapeRegex(null), '');
        assert.equal(escapeRegex(12), '12');
    });
});
