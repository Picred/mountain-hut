import { getOffersToNotify, markOfferNotified } from '../models/dao/waitingListDAO.js';
import {
    formatBookingReference,
    formatDate,
    formatTime,
    plural,
    escapeHtml,
    detailsRowsHtml
} from './confirmation.js';
import { sendEmail } from './emailService.js';

const formatTables = tableAllocation =>
    tableAllocation.length === 0
        ? 'To be assigned'
        : tableAllocation.map(t => `${t.tableCode} (${t.allocatedSeats})`).join(', ');

// email subject and body of a waiting list offer (same style as the booking emails)
export const buildOfferEmail = offer => {
    const deadline = `${formatDate(offer.expiresAt)}, ${formatTime(offer.expiresAt)}`;

    const details = [
        ['Booking reference', formatBookingReference(offer.reservationId)],
        ['Date', formatDate(offer.startAt)],
        ['Time slot', `${formatTime(offer.startAt)} - ${formatTime(offer.endAt)}`],
        ['Party size', `${offer.partySize} ${plural(offer.partySize, 'person', 'people')}`],
        ['Tables (held for you)', formatTables(offer.tableAllocation)],
        ['Accept by', deadline]
    ];

    const introduction = 'good news: seats have become available for your waiting list request at the Mountain Hut.';
    const instructions = `The tables are held for you until ${deadline}. ` +
        'Log in to your reservations to accept the offer: if you do not accept it in time, ' +
        'your request is removed from the waiting list and the seats are offered to someone else.';

    const text = [
        `Hello ${offer.name},`,
        '',
        introduction,
        '',
        ...details.map(([label, value]) => `${label}: ${value}`),
        '',
        instructions
    ].join('\n');

    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222">
<p>Hello ${escapeHtml(offer.name)},</p>
<p>${introduction}</p>
<table style="border-collapse:collapse">
${detailsRowsHtml(details)}
</table>
<p>${escapeHtml(instructions)}</p>
</div>`;

    return {
        subject: `Mountain Hut - Table available ${formatBookingReference(offer.reservationId)}`,
        text,
        html
    };
};

const sendPendingOffers = async () => {
    const offers = await getOffersToNotify();

    for (const offer of offers) {
        try {
            await sendEmail({ to: offer.email, ...buildOfferEmail(offer) });
        } catch (err) {
            // email_sent_at stays NULL: it is sent again at the next run
            console.error(`[mail] offer email of reservation ${offer.reservationId} not sent:`, err.message);
            continue;
        }

        try {
            await markOfferNotified(offer.reservationId);
        } catch (err) {
            console.error(`[mail] offer of reservation ${offer.reservationId} not marked as sent:`, err.message);
        }
    }
};

let running = null;
let runAgain = false;

/**
 * Sends the emails of the pending offers not notified yet and marks them as sent.
 *
 * To be called AFTER the commit of the transaction that created the offers
 * (cancellation, update of a reservation, waiting list job). The offers are read
 * from the database, so an email that failed is sent again at the next call.
 * Calls made while a run is in progress are merged into one more run, so the
 * same offer is never emailed twice. It never throws: it can be called with `void`.
 */
export const notifyPendingOffers = () => {
    if (running) {
        runAgain = true;
        return running;
    }

    running = (async () => {
        do {
            runAgain = false;
            try {
                await sendPendingOffers();
            } catch (err) {
                console.error('[mail] waiting list offers not processed:', err.message);
            }
        } while (runAgain);
    })().finally(() => {
        running = null;
    });

    return running;
};