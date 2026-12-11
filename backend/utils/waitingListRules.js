import { isPositiveNumber } from './validator.js';

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

export const OFFER_DURATION_HOURS = 6;

/**
 * Time scale (environment variable WAITING_LIST_TIME_SCALE),
 * to test waiting list offers without waiting for hours.
 * With a scale of 60, one hour lasts one minute.
 * When it is not set, the scale is 1 (real time).
 *
 * It is read every time because the .env file may be
 * loaded after this module.
 */
export const getTimeScale = () => {
    const raw = process.env.WAITING_LIST_TIME_SCALE;

    if (raw === undefined || raw.trim() === '') {
        return 1;
    }

    const scale = Number(raw);

    if (!isPositiveNumber(scale) || scale < 1) {
        throw new Error(
            `WAITING_LIST_TIME_SCALE must be a number greater than or equal to 1, got "${raw}"`
        );
    }

    return scale;
};

// Duration in milliseconds of a waiting list offer.
export const offerDurationMs = () =>
    OFFER_DURATION_HOURS * HOUR_MS / getTimeScale();

// Check more frequently when running in demo mode.
export const checkIntervalMs = () =>
    Math.min(
        MINUTE_MS,
        Math.max(1000, MINUTE_MS / getTimeScale())
    );

// An offer cannot remain valid beyond the beginning of the slot.
export function getOfferExpiresAt(slotStartAt, now = new Date()) {
    return new Date(Math.min(
        now.getTime() + offerDurationMs(),
        new Date(slotStartAt).getTime()
    )).toISOString();
}

export function isOfferExpired(expiresAt, now = new Date()) {
    return now.getTime() >= new Date(expiresAt).getTime();
}