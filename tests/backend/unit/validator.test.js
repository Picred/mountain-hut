import { describe, it, expect } from 'vitest';
import {
    isString,
    isNonEmptyString,
    isValidDate,
    isId,
    parseId,
    isPositiveInt,
    isPositiveNumber,
    isValidIsoDateTime,
} from '../../../backend/utils/validator.js';

describe('validator', () => {
    describe('isString', () => {
        it('returns true for strings', () => {
            expect(isString('hello')).toBe(true);
            expect(isString('')).toBe(true);
            expect(isString(String(123))).toBe(true);
        });

        it('returns false for non-strings', () => {
            expect(isString(123)).toBe(false);
            expect(isString(null)).toBe(false);
            expect(isString(undefined)).toBe(false);
            expect(isString({})).toBe(false);
            expect(isString([])).toBe(false);
        });
    });

    describe('isNonEmptyString', () => {
        it('returns true for non-empty strings', () => {
            expect(isNonEmptyString('hello')).toBe(true);
            expect(isNonEmptyString('  hello  ')).toBe(true);
        });

        it('returns false for empty or whitespace-only strings', () => {
            expect(isNonEmptyString('')).toBe(false);
            expect(isNonEmptyString('   ')).toBe(false);
            expect(isNonEmptyString('\t\n')).toBe(false);
        });

        it('returns false for non-strings', () => {
            expect(isNonEmptyString(123)).toBe(false);
            expect(isNonEmptyString(null)).toBe(false);
            expect(isNonEmptyString(undefined)).toBe(false);
        });
    });

    describe('isValidDate', () => {
        it('returns true for valid YYYY-MM-DD dates', () => {
            expect(isValidDate('2026-11-11')).toBe(true);
            expect(isValidDate('2024-02-29')).toBe(true); // leap year
            expect(isValidDate('2025-12-31')).toBe(true);
        });

        it('returns false for invalid dates', () => {
            expect(isValidDate('2026-13-01')).toBe(false); // invalid month
            expect(isValidDate('2026-02-30')).toBe(false); // invalid day
            expect(isValidDate('2027-02-29')).toBe(false); // not leap year
            expect(isValidDate('2026-00-01')).toBe(false); // zero month
            expect(isValidDate('2026-01-00')).toBe(false); // zero day
        });

        it('returns false for wrong format', () => {
            expect(isValidDate('11-11-2026')).toBe(false); // DD-MM-YYYY
            expect(isValidDate('2026/11/11')).toBe(false); // wrong separator
            expect(isValidDate('2026-1-1')).toBe(false); // not padded
            expect(isValidDate('not-a-date')).toBe(false);
            expect(isValidDate('')).toBe(false);
        });

        it('returns false for non-strings', () => {
            expect(isValidDate(null)).toBe(false);
            expect(isValidDate(undefined)).toBe(false);
            expect(isValidDate(123)).toBe(false);
        });
    });

    describe('isId', () => {
        it('returns true for positive integers', () => {
            expect(isId(1)).toBe(true);
            expect(isId(42)).toBe(true);
            expect(isId(Number.MAX_SAFE_INTEGER)).toBe(true);
        });

        it('returns false for zero or negative', () => {
            expect(isId(0)).toBe(false);
            expect(isId(-1)).toBe(false);
            expect(isId(-100)).toBe(false);
        });

        it('returns false for non-integers', () => {
            expect(isId(1.5)).toBe(false);
            expect(isId(NaN)).toBe(false);
            expect(isId(Infinity)).toBe(false);
        });

        it('returns false for non-numbers', () => {
            expect(isId('1')).toBe(false);
            expect(isId(null)).toBe(false);
            expect(isId(undefined)).toBe(false);
        });
    });

    describe('parseId', () => {
        it('parses valid numeric strings', () => {
            expect(parseId('1')).toBe(1);
            expect(parseId('42')).toBe(42);
            expect(parseId('0')).toBe(0);
        });

        it('returns NaN for non-numeric strings', () => {
            expect(parseId('abc')).toBe(NaN);
            expect(parseId('1.5')).toBe(NaN);
            expect(parseId('-1')).toBe(NaN);
            expect(parseId('')).toBe(NaN);
            expect(parseId(' 123 ')).toBe(NaN);
        });
    });

    describe('isPositiveInt', () => {
        it('returns true for positive integers', () => {
            expect(isPositiveInt(1)).toBe(true);
            expect(isPositiveInt(42)).toBe(true);
        });

        it('returns false for zero, negative, or non-integers', () => {
            expect(isPositiveInt(0)).toBe(false);
            expect(isPositiveInt(-1)).toBe(false);
            expect(isPositiveInt(1.5)).toBe(false);
            expect(isPositiveInt(NaN)).toBe(false);
        });

        it('returns false for non-numbers', () => {
            expect(isPositiveInt('1')).toBe(false);
            expect(isPositiveInt(null)).toBe(false);
        });
    });

    describe('isPositiveNumber', () => {
        it('returns true for positive finite numbers', () => {
            expect(isPositiveNumber(1)).toBe(true);
            expect(isPositiveNumber(1.5)).toBe(true);
            expect(isPositiveNumber(0.1)).toBe(true);
            expect(isPositiveNumber(1000)).toBe(true);
        });

        it('returns false for zero, negative, or non-finite', () => {
            expect(isPositiveNumber(0)).toBe(false);
            expect(isPositiveNumber(-1)).toBe(false);
            expect(isPositiveNumber(NaN)).toBe(false);
            expect(isPositiveNumber(Infinity)).toBe(false);
            expect(isPositiveNumber(-Infinity)).toBe(false);
        });

        it('returns false for non-numbers', () => {
            expect(isPositiveNumber('1')).toBe(false);
            expect(isPositiveNumber(null)).toBe(false);
            expect(isPositiveNumber(undefined)).toBe(false);
        });
    });

    describe('isValidIsoDateTime', () => {
        it('returns true for valid ISO datetime strings', () => {
            expect(isValidIsoDateTime('2026-11-11T12:00:00.000Z')).toBe(true);
            expect(isValidIsoDateTime('2026-11-11T12:00:00Z')).toBe(true);
            expect(isValidIsoDateTime('2026-11-11T12:00:00+01:00')).toBe(true);
            expect(isValidIsoDateTime('2026-11-11T12:00:00-05:00')).toBe(true);
            expect(isValidIsoDateTime('2026-11-11T23:59:59.999Z')).toBe(true);
            expect(isValidIsoDateTime('2026-11-11T00:00:00.000Z')).toBe(true);
        });

        it('returns true for maximum valid timezone offset', () => {
            expect(isValidIsoDateTime('2026-11-11T12:00:00+14:00')).toBe(true);
        });

        it('returns false for invalid date components', () => {
            expect(isValidIsoDateTime('2026-13-11T12:00:00Z')).toBe(false); // invalid month
            expect(isValidIsoDateTime('2026-02-30T12:00:00Z')).toBe(false); // invalid day
            expect(isValidIsoDateTime('2026-11-11T24:00:00Z')).toBe(false); // invalid hour
            expect(isValidIsoDateTime('2026-11-11T12:60:00Z')).toBe(false); // invalid minute
            expect(isValidIsoDateTime('2026-11-11T12:00:60Z')).toBe(false); // invalid second
        });

        it('returns false for invalid timezone offsets', () => {
            expect(isValidIsoDateTime('2026-11-11T12:00:00+15:00')).toBe(false); // offset hours > 14
            expect(isValidIsoDateTime('2026-11-11T12:00:00+14:01')).toBe(false); // offset minutes > 59 at max hours
            expect(isValidIsoDateTime('2026-11-11T12:00:00+02:60')).toBe(false); // offset minutes > 59
        });

        it('returns false for malformed strings', () => {
            expect(isValidIsoDateTime('2026-11-11')).toBe(false); // missing time
            expect(isValidIsoDateTime('2026-11-11T12:00')).toBe(false); // missing seconds
            expect(isValidIsoDateTime('not-a-date')).toBe(false);
            expect(isValidIsoDateTime('')).toBe(false);
            expect(isValidIsoDateTime('2026/11/11T12:00:00Z')).toBe(false); // wrong separator
        });

        it('returns false for non-strings', () => {
            expect(isValidIsoDateTime(null)).toBe(false);
            expect(isValidIsoDateTime(undefined)).toBe(false);
            expect(isValidIsoDateTime(123)).toBe(false);
            expect(isValidIsoDateTime(new Date())).toBe(false);
        });
    });
});