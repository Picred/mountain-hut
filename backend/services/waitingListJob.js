import { runWaitingListMaintenance } from '../models/dao/waitingListDAO.js';
import { notifyPendingOffers } from './waitingListNotification.js';
import { checkIntervalMs } from '../utils/waitingListRules.js';

let timeoutId = null;
let isRunning = false;

/**
 * Starts the waiting list job: it runs every checkIntervalMs() (shorter with
 * WAITING_LIST_TIME_SCALE > 1). The first check is immediate, so what expired
 * while the server was down is handled at startup.
 */
export const startWaitingListJob = () => {
    if (isRunning) return;

    const intervalMs = checkIntervalMs();
    isRunning = true;

    const run = async () => {
        if (!isRunning) return;

        try {
            await checkWaitingList(new Date());
        } catch (err) {
            // an error must not stop the job
            console.error('[waiting list] check failed:', err);
        }

        if (isRunning) {
            timeoutId = setTimeout(run, intervalMs);
        }
    };

    void run();
};

export const stopWaitingListJob = () => {
    isRunning = false;
    if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
    }
};

/**
 * One check, in this order:
 * - cancels the waiting and offered reservations of the slots already started
 *   (no emails, no new offers)
 * - cancels the expired offers, releasing their seats
 * - processes the waiting lists (processWaitingList, same transaction): new offers
 * - after the commit, sends the emails of the offers not notified yet
 *
 * @param {Date} now
 */
export const checkWaitingList = async (now) => {
    const result = await runWaitingListMaintenance(now);

    const { closedReservationIds, expiredReservationIds, offers } = result;
    if (closedReservationIds.length || expiredReservationIds.length || offers.length) {
        console.log(
            `[waiting list] closed at slot start: ${closedReservationIds.length}, ` +
            `expired offers: ${expiredReservationIds.length}, new offers: ${offers.length}`
        );
    }

    await notifyPendingOffers();
    return result;
};