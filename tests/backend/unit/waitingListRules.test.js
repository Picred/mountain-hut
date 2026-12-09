import { afterEach, describe, expect, it, vi } from 'vitest';

import {
    getTimeScale,
    checkIntervalMs,
    getOfferExpiresAt,
    isOfferExpired,
} from '../../../backend/utils/waitingListRules.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

const NOW = new Date('2028-06-10T12:00:00.000Z');
const inHours = (hours) => new Date(NOW.getTime() + hours * HOUR).toISOString();

afterEach(() => {
    vi.unstubAllEnvs();
});

describe('waitingListRules', () => {

    describe('getTimeScale', () => {
        it('returns 1 when the time scale is blank', () => {
            vi.stubEnv('WAITING_LIST_TIME_SCALE', '   ');

            expect(getTimeScale()).toBe(1);
        });

        it.each(['abc', '0', '0.5'])('throws when the time scale is invalid: %s', (value) => {
            vi.stubEnv('WAITING_LIST_TIME_SCALE', value);

            expect(() => getTimeScale()).toThrow(
                `WAITING_LIST_TIME_SCALE must be a number greater than or equal to 1, got "${value}"`
            );
        });
    });

    describe('checkIntervalMs', () => {
        it.each([
            ['1', MINUTE],
            ['30', 2 * SECOND],
            ['120', SECOND],
        ])('with time scale %s checks every %i ms, between one second and one minute', (scale, interval) => {
            vi.stubEnv('WAITING_LIST_TIME_SCALE', scale);

            expect(checkIntervalMs()).toBe(interval);
        });
    });

    describe('getOfferExpiresAt', () => {
        it('gives 6 hours to accept the offer', () => {
            expect(getOfferExpiresAt(inHours(24), NOW)).toBe(inHours(6));
        });

        it('never lets the offer last beyond the beginning of the slot', () => {
            expect(getOfferExpiresAt(inHours(2), NOW)).toBe(inHours(2));
        });

        it('uses the configured time scale', () => {
            vi.stubEnv('WAITING_LIST_TIME_SCALE', '60');

            expect(getOfferExpiresAt(inHours(24), NOW)).toBe(inHours(0.1));
        });
    });

    describe('isOfferExpired', () => {
        it.each([
            ['before the deadline', -1, false],
            ['exactly at the deadline', 0, true],
        ])('%s', (_, offsetMs, expired) => {
            const now = new Date(NOW.getTime() + offsetMs);

            expect(isOfferExpired(NOW.toISOString(), now)).toBe(expired);
        });
    });
});
