import { getLateHikesToNotify, markLateEmailSent } from '../models/dao/hikeDAO.js';
import { FIRST_ALERT_AFTER_HOURS, LATE_NOTICE_AFTER_MINUTES, lateCutoffIso } from '../utils/missingHikeRules.js';
import { formatDate, formatTime, escapeHtml, detailsRowsHtml } from './confirmation.js';
import { sendEmail } from './emailService.js';

// email subject and body for a hiker who is late (same style as the booking emails)
export const buildLateHikeEmail = (hike) => {
    const details = [
        ['Destination', hike.destination],
        ['Route', hike.route],
        ['Expected return', `${formatDate(hike.expectedArrival)}, ${formatTime(hike.expectedArrival)}`]
    ];

    const introduction = `the expected return time of your hike has passed by more than ${LATE_NOTICE_AFTER_MINUTES} minutes ` +
        'and you have not confirmed your safe arrival yet.';
    const instructions = 'If you are back, log in and confirm your safe arrival. ' +
        `If you are still on your way, the hut staff will raise an alert ${FIRST_ALERT_AFTER_HOURS} hours ` +
        'after the expected return time.';

    const text = [
        `Hello ${hike.hikerName},`,
        '',
        introduction,
        '',
        ...details.map(([label, value]) => `${label}: ${value}`),
        '',
        instructions
    ].join('\n');

    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222">
<p>Hello ${escapeHtml(hike.hikerName)},</p>
<p>${introduction}</p>
<table style="border-collapse:collapse">
${detailsRowsHtml(details)}
</table>
<p>${instructions}</p>
</div>`;

    return {
        subject: `Mountain Hut - Late return from your hike to ${hike.destination}`,
        text,
        html
    };
};

/**
 * Emails the hikers late with respect to `now` who have not been emailed yet,
 * once per hike. A failed email is not marked as sent, so it is tried again at
 * the next check. It never throws because of a single email.
 *
 * @param {Date} now
 * @param {Object} [deps] - Dependency overrides for testing
 */
export const notifyLateHikers = async (now, deps = {}) => {
    const {
        getLateHikesToNotify: getLate = getLateHikesToNotify,
        sendEmail: sendEmailFn = sendEmail,
        markLateEmailSent: markSent = markLateEmailSent
    } = deps;

    const hikes = await getLate(lateCutoffIso(now));

    for (const hike of hikes) {
        try {
            await sendEmailFn({ to: hike.hikerEmail, ...buildLateHikeEmail(hike) });
        } catch (err) {
            console.error(`[mail] late notice of hike ${hike.hikeId} not sent:`, err.message);
            continue;
        }

        try {
            await markSent(hike.hikeId, now.toISOString());
        } catch (err) {
            console.error(`[mail] late notice of hike ${hike.hikeId} not marked as sent:`, err.message);
        }
    }
};
