const HOUR_MS = 60 * 60 * 1000;

export const WAITING_LIST_TIME_SCALE = Number(
    process.env.WAITING_LIST_TIME_SCALE ?? 1
);

if (!Number.isFinite(WAITING_LIST_TIME_SCALE) || WAITING_LIST_TIME_SCALE < 1) {
    throw new Error('WAITING_LIST_TIME_SCALE must be a number greater than or equal to 1');
}

// A waiting list offer is valid for at most 6 hours.
export const OFFER_DURATION_MS = 6 * HOUR_MS / WAITING_LIST_TIME_SCALE;

// Check more frequently when running in demo mode.
export const WAITING_LIST_JOB_INTERVAL_MS = Math.max(
    1000,
    Math.min(60000, 60000 / WAITING_LIST_TIME_SCALE)
);

// An offer cannot remain valid beyond the beginning of the slot.
export function getOfferExpiresAt(slotStartAt, now = new Date()) {
    return new Date(Math.min(
        now.getTime() + OFFER_DURATION_MS,
        new Date(slotStartAt).getTime()
    )).toISOString();
}

export function isOfferExpired(expiresAt, now = new Date()) {
    return now.getTime() >= new Date(expiresAt).getTime();
}