import { sendEmail } from './emailService.js';
import { formatDate, formatTime, escapeHtml, detailsRowsHtml } from './confirmation.js';
import { sanitizeLog } from '../utils/validator.js';

// Email subject and body for a hike registered by an employee.
export const buildHikeConfirmationEmail = (hike) => {
  const passages = hike.passages.length > 0 ? hike.passages.join(' → ') : 'None';

  const members =
    hike.members.length > 0
      ? hike.members
          .map((member) => (member.phone ? `${member.name} (${member.phone})` : member.name))
          .join('; ')
      : 'None specified';

  const details = [
    ['Hike reference', `#${hike.hikeId}`],
    ['Destination', hike.destination],
    ['Route', hike.route],
    [
      'Scheduled departure',
      `${formatDate(hike.scheduledDeparture)}, ${formatTime(hike.scheduledDeparture)}`,
    ],
    ['Expected return', `${formatDate(hike.expectedArrival)}, ${formatTime(hike.expectedArrival)}`],
    ['Passage points', passages],
    ['Party size', hike.partySize],
    ['Other party members', members],
  ];

  const introduction =
    'your hiking plan has been successfully registered by our staff at the Mountain Hut.';

  const instructions =
    'Please check the details of your hiking plan and remember to confirm your safe arrival ' +
    'when you return.';

  const text = [
    `Hello ${hike.hiker.name},`,
    '',
    introduction,
    '',
    ...details.map(([label, value]) => `${label}: ${value}`),
    '',
    instructions,
    '',
    'Enjoy your hike!',
    'Mountain Hut',
  ].join('\n');

  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222">
<p>Hello ${escapeHtml(hike.hiker.name)},</p>
<p>${introduction}</p>
<table style="border-collapse:collapse">
${detailsRowsHtml(details)}
</table>
<p>${instructions}</p>
<p>Enjoy your hike!<br>Mountain Hut</p>
</div>`;

  return {
    subject: `Mountain Hut - Hike registration confirmation #${hike.hikeId}`,
    text,
    html,
  };
};

// Sends the confirmation after the hike has been successfully registered.
// An email failure must not invalidate the registration.
export const sendHikeConfirmation = async (hike) => {
  try {
    await sendEmail({
      to: hike.hiker.email,
      ...buildHikeConfirmationEmail(hike),
    });
  } catch (err) {
    console.error(`[mail] confirmation of hike ${hike.hikeId} not sent:`, sanitizeLog(err.message));
  }
};
