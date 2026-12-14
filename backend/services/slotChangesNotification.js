import {
    formatBookingReference,
    formatDate,
    formatTime,
    escapeHtml,
    detailsRowsHtml
} from './confirmation.js';
import { sendEmail } from './emailService.js';

/**
 * Builds the notification sent when the time of a meal slot changes.
 */
export const buildSlotChangesEmail = booking => {
    const pending = booking.status === 'offered';

    const details = [
        ['Booking reference', formatBookingReference(booking.reservationId)],
        ['Date', formatDate(booking.startAt)],
        ['Previous time slot',
            `${formatTime(booking.previousStartAt)} - ${formatTime(booking.previousEndAt)}`],
        ['New time slot',
            `${formatTime(booking.startAt)} - ${formatTime(booking.endAt)}`],
        ['Party size', String(booking.partySize)]
    ];

    if (pending && booking.expiresAt) {
        details.push([
            'Accept by',
            `${formatDate(booking.expiresAt)}, ${formatTime(booking.expiresAt)}`
        ]);
    }

    const introduction =
        'the staff of the Mountain Hut has changed the time of your meal slot.';

    const instructions = pending
        ? 'Your offer remains valid. Please accept it before the indicated deadline.'
        : 'Your reservation remains confirmed. No further confirmation is required.';

    const text = [
        `Hello ${booking.name},`,
        '',
        introduction,
        '',
        ...details.map(([label, value]) => `${label}: ${value}`),
        '',
        instructions
    ].join('\n');

    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222">
<p>Hello ${escapeHtml(booking.name)},</p>
<p>${introduction}</p>
<table style="border-collapse:collapse">
${detailsRowsHtml(details)}
</table>
<p>${escapeHtml(instructions)}</p>
</div>`;

    return {
        subject: `Mountain Hut - Meal slot time changed ${formatBookingReference(booking.reservationId)}`,
        text,
        html
    };
};

/**
 * Sends slot time change notifications after the transaction commits.
 * Email failures do not affect the completed slot modification.
 */
export const notifySlotChanges = async bookings => {
    for (const booking of bookings) {
        try {
            await sendEmail({
                to: booking.email,
                ...buildSlotChangesEmail(booking)
            });
        } catch (err) {
            console.error(
                `[mail] slot change of reservation ${booking.reservationId} not sent:`,
                err.message
            );
        }
    }
};
