import { getBookingConfirmationData } from '../models/dao/confirmationDAO.js';
import { sendEmail } from './emailService.js';
import { sanitizeLog } from '../utils/validator.js';

export const formatBookingReference = (reservationId) => `#${reservationId}`

// dates and times use the timezone of the server, not a fixed timezone
export const formatDate = (isoDate) =>
    new Date(isoDate).toLocaleDateString('en-GB', {
        weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
    });

export const formatTime = (isoDate) =>
    new Date(isoDate).toLocaleTimeString('en-GB', {
        hour: '2-digit', minute: '2-digit', hour12: false
    });

const formatTables = (tableAllocation = []) =>
    tableAllocation.length === 0
        ? 'To be assigned'
        : tableAllocation.map(t => `${t.tableCode} (${t.allocatedSeats})`).join(', ');

export const plural = (n, singular, pluralForm) => (n === 1 ? singular : pluralForm);

const formatRequirements = (requirements) => {
    if (requirements.length === 0) return 'None';

    return requirements
        .map(req => {
            const people = `${req.peopleCount} ${plural(req.peopleCount, 'person', 'people')}`;
            return `${people}: ${req.description}${req.isAllergy ? ' (allergy)' : ''}`;
        })
        .join('; ');
};

// Compares collections regardless of the order of their elements.
const sameItems = (before, after, toKey) => {
    const beforeKeys = before.map(toKey).sort();
    const afterKeys = after.map(toKey).sort();

    return beforeKeys.length === afterKeys.length &&
        beforeKeys.every((key, index) => key === afterKeys[index]);
};

// Returns the actual changes between two versions of a reservation.
export const getBookingChanges = (before, after) => {
    const changes = [];

    if (before.startAt !== after.startAt || before.endAt !== after.endAt) {
        changes.push({
            label: 'Date and time slot',
            before: `${formatDate(before.startAt)}, ${formatTime(before.startAt)} - ${formatTime(before.endAt)}`,
            after: `${formatDate(after.startAt)}, ${formatTime(after.startAt)} - ${formatTime(after.endAt)}`
        });
    }

    if (before.partySize !== after.partySize) {
        changes.push({
            label: 'Party size',
            before: `${before.partySize} ${plural(before.partySize, 'person', 'people')}`,
            after: `${after.partySize} ${plural(after.partySize, 'person', 'people')}`
        });
    }

    const requirementKey = req => JSON.stringify([
        req.peopleCount,
        req.description,
        req.isAllergy
    ]);

    if (!sameItems(before.requirements, after.requirements, requirementKey)) {
        changes.push({
            label: 'Requirements',
            before: formatRequirements(before.requirements),
            after: formatRequirements(after.requirements)
        });
    }

    const tableKey = table => JSON.stringify([
        table.tableCode,
        table.allocatedSeats
    ]);

    if (!sameItems(before.tableAllocation, after.tableAllocation, tableKey)) {
        changes.push({
            label: 'Tables',
            before: formatTables(before.tableAllocation),
            after: formatTables(after.tableAllocation)
        });
    }

    return changes;
};

export const escapeHtml = (value) =>
    String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

// rows of the table with the details of an email: details is a list of [label, value]
export const detailsRowsHtml = (details) =>
    details
        .map(([label, value]) =>
            `<tr><td style="padding:4px 16px 4px 0;color:#555">${escapeHtml(label)}</td>` +
            `<td style="padding:4px 0"><strong>${escapeHtml(value)}</strong></td></tr>`)
        .join('\n');

// email subject and body
export const buildBookingEmail = (booking) => {
    const details = [
        ['Booking reference', formatBookingReference(booking.reservationId)],
        ['Date', formatDate(booking.startAt)],
        ['Time slot', `${formatTime(booking.startAt)} - ${formatTime(booking.endAt)}`],
        ['Party size', `${booking.partySize} ${plural(booking.partySize, 'person', 'people')}`],
        ['Requirements', formatRequirements(booking.requirements)],
        ['Tables', formatTables(booking.tableAllocation)],
        ['Booked by', booking.hikerName]
    ];

    const text = [
        `Hello ${booking.hikerName},`,
        '',
        'your reservation at the Mountain Hut is confirmed. Here are the details of your booking:',
        '',
        ...details.map(([label, value]) => `${label}: ${value}`),
        '',
        'Please keep the booking reference.',
        'See you soon!'
    ].join('\n');

    const rows = detailsRowsHtml(details);

    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222">
<p>Hello ${escapeHtml(booking.hikerName)},</p>
<p>your reservation at the Mountain Hut is confirmed. Here are the details of your booking:</p>
<table style="border-collapse:collapse">
${rows}
</table>
<p>Please keep the booking reference.<br>See you soon!</p>
</div>`;

    return {
        subject: `Mountain Hut - Booking confirmation ${formatBookingReference(booking.reservationId)}`,
        text,
        html
    };
};


export const buildChangesEmail = (booking, changes = [], modifiedByStaff = false) => {
    const introduction = modifiedByStaff
        ? 'your reservation at the Mountain Hut has been updated by our staff.'
        : 'your reservation at the Mountain Hut has been successfully updated.';

    const details = [
        ['Booking reference', formatBookingReference(booking.reservationId)],
        ['Date', formatDate(booking.startAt)],
        ['Time slot', `${formatTime(booking.startAt)} - ${formatTime(booking.endAt)}`],
        ['Party size', `${booking.partySize} ${plural(booking.partySize, 'person', 'people')}`],
        ['Requirements', formatRequirements(booking.requirements)],
        ['Tables', formatTables(booking.tableAllocation)],
        ['Booked by', booking.hikerName]
    ];

    const changesText = changes.length > 0
        ? [
            'What has changed:',
            ...changes.map(change =>
                `${change.label}: ${change.before} -> ${change.after}`
            ),
            ''
        ]
        : [];

    const text = [
        `Hello ${booking.hikerName},`,
        '',
        introduction,
        '',
        ...changesText,
        'Updated booking details:',
        '',
        ...details.map(([label, value]) => `${label}: ${value}`),
        '',
        'Please keep the booking reference.',
        'See you soon!'
    ].join('\n');

    const changesHtml = changes.length > 0
        ? `<h3>What has changed</h3>
<table style="border-collapse:collapse">
${changes.map(change =>
            `<tr>
        <td style="padding:4px 16px 4px 0;color:#555">${escapeHtml(change.label)}</td>
        <td style="padding:4px 0">
            <del style="color:#777">${escapeHtml(change.before)}</del>
            &rarr;
            <strong>${escapeHtml(change.after)}</strong>
        </td>
    </tr>`
        ).join('\n')}
</table>`
        : '';

    const rows = detailsRowsHtml(details);

    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222">
<p>Hello ${escapeHtml(booking.hikerName)},</p>
<p>${introduction}</p>
${changesHtml}
<h3>Updated booking details</h3>
<table style="border-collapse:collapse">
${rows}
</table>
<p>Please keep the booking reference.<br>See you soon!</p>
</div>`;

    return {
        subject: `Mountain Hut - Booking updates ${formatBookingReference(booking.reservationId)}`,
        text,
        html
    };
};

// previousStatus: status of the reservation before the cancellation
// ('confirmed', 'waiting' or 'offered'); it only changes the wording of the staff email.
export const buildCancellationEmail = (
    booking,
    cancelledByStaff = false,
    reason = '',
    previousStatus = 'confirmed'
) => {
    const staffIntroductions = {
        confirmed: 'your reservation at the Mountain Hut has been cancelled by our staff.',
        waiting: 'your waiting list request at the Mountain Hut has been cancelled by our staff.',
        offered: 'the table offer you received at the Mountain Hut has been cancelled by our staff.'
    };

    const introduction = cancelledByStaff
        ? (staffIntroductions[previousStatus] ?? staffIntroductions.confirmed)
        : 'your reservation at the Mountain Hut has been successfully cancelled.';

    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';

    const details = [
        ['Booking reference', formatBookingReference(booking.reservationId)],
        ['Date', formatDate(booking.startAt)],
        ['Time slot', `${formatTime(booking.startAt)} - ${formatTime(booking.endAt)}`],
        ['Party size', `${booking.partySize} ${plural(booking.partySize, 'person', 'people')}`],
        ...(cancelledByStaff && trimmedReason ? [['Reason', trimmedReason]] : [])
    ];

    const text = [
        `Hello ${booking.hikerName},`,
        '',
        introduction,
        '',
        ...details.map(([label, value]) => `${label}: ${value}`),
        '',
        'We hope to see you again soon!'
    ].join('\n');

    const rows = detailsRowsHtml(details);

    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222">
<p>Hello ${escapeHtml(booking.hikerName)},</p>
<p>${introduction}</p>
<table style="border-collapse:collapse">
${rows}
</table>
<p>We hope to see you again soon!</p>
</div>`;

    return {
        subject: `Mountain Hut - Booking cancellation ${formatBookingReference(booking.reservationId)}`,
        text,
        html
    };
};

/**
 * Sends the confirmation email of a reservation to the hiker who made it.
 *
 * It never throws: the reservation is already saved, so a problem with the
 * email is only logged and must not make the booking request fail
 */
export const sendBookingConfirmation = async (reservationId) => {
    try {
        const booking = await getBookingConfirmationData(reservationId);

        if (!booking) {
            // nobody to notify
            return;
        }

        await sendEmail({ to: booking.hikerEmail, ...buildBookingEmail(booking) });
    } catch (err) {
        console.error(
            `[mail] confirmation email of reservation ${sanitizeLog(reservationId)} not sent:`,
            sanitizeLog(err?.message)
        );
    }
};


/**
 * Notifies the hiker of actual changes to their reservation.
 *
 * No email is sent if the reservation has no registered hiker
 * or if its details have not changed.
 * Email failures are logged and do not affect the reservation.
 */
export const sendChangesConfirmation = async (
    reservationId,
    previousBooking,
    modifiedByStaff = false
) => {
    try {
        if (!previousBooking) return;

        const booking = await getBookingConfirmationData(reservationId);

        if (!booking) return;

        const changes = getBookingChanges(previousBooking, booking);

        if (changes.length === 0) return;

        await sendEmail({
            to: booking.hikerEmail,
            ...buildChangesEmail(booking, changes, modifiedByStaff)
        });
    } catch (err) {
        console.error(
            `[mail] update email of reservation ${sanitizeLog(reservationId)} not sent:`,
            sanitizeLog(err?.message)
        );
    }
};

/**
 * Sends a cancellation confirmation email to the hiker.
 *
 * The email indicates whether the reservation was cancelled
 * by the hiker or by the staff.
 *
 * Email failures are logged and must not affect the cancellation,
 * which has already been committed to the database.
 */
export const sendCancellationConfirmation = async (
    reservationId,
    cancelledByStaff = false,
    reason = '',
    previousStatus = 'confirmed'
) => {
    try {
        const booking = await getBookingConfirmationData(reservationId);

        if (!booking) {
            // Nobody to notify.
            return;
        }

        await sendEmail({
            to: booking.hikerEmail,
            ...buildCancellationEmail(booking, cancelledByStaff, reason, previousStatus)
        });

    } catch (err) {
        console.error(
            `[mail] cancellation email of reservation ${sanitizeLog(reservationId)} not sent:`,
            sanitizeLog(err?.message)
        );
    }
};