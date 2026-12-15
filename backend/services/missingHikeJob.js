import {
  getOverdueScheduledHikes,
  getMissingHikes,
  createHikeAlert,
  getHikesWithEmailToSend,
  getWardenEmails,
  markAlertEmailSent,
  getReturnedMissingHikes,
  getHikeWithHiker,
} from '../models/dao/hikeDAO.js';
import { checkIntervalMs, dueAlertNumber, MAX_ALERTS } from '../utils/missingHikeRules.js';
import { sendEmail } from './emailService.js';
import { notifyLateHikers } from './lateHikeNotification.js';
import { formatDate, formatTime, escapeHtml, detailsRowsHtml } from './confirmation.js';

let timeoutId = null;
let isRunning = false;

export const startMissingHikeJob = () => {
  if (isRunning) return;

  const intervalMs = checkIntervalMs();
  isRunning = true;

  const run = async () => {
    if (!isRunning) return;

    const now = new Date();

    // a failed check must not stop the job, nor the other check
    try {
      await checkMissingHikes(now);
    } catch (err) {
      console.error('[missing hikes] check failed:', err);
    }

    // hikers late by more than 30 minutes: email (the pop-up reads GET /api/hikes/late)
    try {
      await notifyLateHikers(now);
    } catch (err) {
      console.error('[late hikes] check failed:', err);
    }

    if (isRunning) {
      timeoutId = setTimeout(run, intervalMs);
    }
  };

  timeoutId = setTimeout(run, intervalMs);
};

export const stopMissingHikeJob = () => {
  isRunning = false;
  if (timeoutId) {
    clearTimeout(timeoutId);
    timeoutId = null;
  }
};

/**
 * Main check function.
 * @param {Date} now
 * @param {Object} [deps] - Dependency overrides for testing
 */
export const checkMissingHikes = async (now, deps = {}) => {
  const {
    getOverdueScheduledHikes: getOverdue = getOverdueScheduledHikes,
    getMissingHikes: getMissing = getMissingHikes,
    createHikeAlert: createAlert = createHikeAlert,
    getHikesWithEmailToSend: getEmailHikes = getHikesWithEmailToSend,
    getWardenEmails: getWardens = getWardenEmails,
    sendEmail: sendEmailFn = sendEmail,
    markAlertEmailSent: markSent = markAlertEmailSent,
  } = deps;

  const nowIso = now.toISOString();
  const nowMs = now.getTime();

  const overdueHikes = await getOverdue(nowIso);
  const existingAlerts = await getMissing();

  const dueAlerts = computeDueAlerts(overdueHikes, existingAlerts, nowMs);
  await createMissingAlerts(dueAlerts, createAlert, nowIso);

  const hikesWithEmailToSend = await getEmailHikes();
  const wardenEmails = await getWardens();
  await sendPendingAlertEmails(hikesWithEmailToSend, wardenEmails, sendEmailFn, markSent, nowIso);
};

/**
 * Computes which alert needs to be created for each overdue hike.
 * Only returns the currently due alert (not past missed ones).
 * @param {Array<{hikeId: number, expectedArrival: string}>} overdueHikes
 * @param {Array<{hikeId: number, alertNumber: number}>} existingAlerts
 * @param {number} nowMs
 * @returns {Array<{hikeId: number, alertNumber: number}>}
 */
export const computeDueAlerts = (overdueHikes, existingAlerts, nowMs) => {
  const lastAlertByHikeId = new Map(existingAlerts.map((h) => [h.hikeId, h.alertNumber]));

  return overdueHikes
    .map((hike) => {
      const expectedArrivalMs = Date.parse(hike.expectedArrival);
      const elapsedMs = nowMs - expectedArrivalMs;
      const dueAlert = dueAlertNumber(elapsedMs);
      const lastAlert = lastAlertByHikeId.get(hike.hikeId) ?? 0;

      // Only create the current due alert, not past missed ones
      if (dueAlert > lastAlert) {
        return { hikeId: hike.hikeId, alertNumber: dueAlert };
      }
      return null;
    })
    .filter(Boolean);
};

/**
 * Builds email content for a missing hiker alert.
 * @param {{hiker: {name: string, email: string, phone: string|null, emergencyContact: string|null}, destination: string, route: string, partySize: number, members?: Array<{name: string, phone: string|null}>, expectedArrival: string}} hike
 * @param {number} alertNum
 * @returns {{subject: string, text: string, html: string}}
 */
export const buildAlertEmail = (hike, alertNum) => {
  const expectedArrival = new Date(hike.expectedArrival).toLocaleString();

  const members = (hike.members ?? [])
    .map((member) => (member.phone ? `${member.name} (${member.phone})` : member.name))
    .join(', ');

  const subject = `[Mountain Hut] Missing Hiker Alert #${alertNum} - ${hike.hiker.name}`;
  const text =
    `Hiker ${hike.hiker.name} (${hike.hiker.email}) has not returned from hike to ${hike.destination}.\n` +
    `Expected return: ${expectedArrival}\n` +
    `Alert number: ${alertNum} of ${MAX_ALERTS}\n` +
    `Route: ${hike.route}\n` +
    `Party size: ${hike.partySize}\n` +
    `Party members: ${members || 'N/A'}\n` +
    `Hiker phone: ${hike.hiker.phone ?? 'N/A'}\n` +
    `Emergency contact: ${hike.hiker.emergencyContact ?? 'N/A'}\n`;

  const details = [
    ['Expected return', `${formatDate(hike.expectedArrival)}, ${formatTime(hike.expectedArrival)}`],
    ['Alert number', `${alertNum} of ${MAX_ALERTS}`],
    ['Route', hike.route],
    ['Party size', hike.partySize],
    ['Party members', members || 'N/A'],
    ['Hiker phone', hike.hiker.phone ?? 'N/A'],
    ['Emergency contact', hike.hiker.emergencyContact ?? 'N/A'],
  ];

  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222">
<h3 style="color:#b91c1c">Missing Hiker Alert #${escapeHtml(alertNum)}</h3>
<p>Hiker <strong>${escapeHtml(hike.hiker.name)}</strong> (${escapeHtml(hike.hiker.email)}) has not returned from hike to <strong>${escapeHtml(hike.destination)}</strong>.</p>
<table style="border-collapse:collapse">
${detailsRowsHtml(details)}
</table>
</div>`;

  return { subject, text, html };
};

/**
 * Creates hike alerts in the database.
 * @param {Array<{hikeId: number, alertNumber: number}>} dueAlerts
 * @param {Function} createHikeAlertFn
 * @param {string} nowIso
 */
export const createMissingAlerts = async (dueAlerts, createHikeAlertFn, nowIso) => {
  for (const { hikeId, alertNumber } of dueAlerts) {
    const created = await createHikeAlertFn(hikeId, alertNumber, nowIso);
    if (created) {
      console.log(`Created alert #${alertNumber} for hike ${hikeId}`);
    }
  }
};

/**
 * Sends alert emails to wardens for hikes with unsent emails.
 * @param {Array} hikesWithEmailToSend
 * @param {string[]} wardenEmails
 * @param {Function} sendEmailFn
 * @param {Function} markAlertEmailSentFn
 * @param {string} nowIso
 */
export const sendPendingAlertEmails = async (
  hikesWithEmailToSend,
  wardenEmails,
  sendEmailFn,
  markAlertEmailSentFn,
  nowIso,
) => {
  if (wardenEmails.length === 0) {
    console.log('No wardens configured, skipping email sending');
    return;
  }

  for (const hike of hikesWithEmailToSend) {
    const alertNum = hike.alertNumber;
    const { subject, text, html } = buildAlertEmail(hike, alertNum);

    let allSent = true;
    for (const email of wardenEmails) {
      try {
        await sendEmailFn({ to: email, subject, text, html });
      } catch (err) {
        allSent = false;
        console.error(
          `Failed to send email to ${email} for alert #${alertNum} of hike ${hike.hikeId}:`,
          err,
        );
      }
    }

    // marked as sent only if every warden received it: otherwise it is sent again at the next check
    if (!allSent) continue;

    try {
      await markAlertEmailSentFn(hike.hikeId, alertNum, nowIso);
      console.log(`Alert #${alertNum} for hike ${hike.hikeId} marked as sent`);
    } catch (err) {
      console.error(`Failed to mark alert #${alertNum} of hike ${hike.hikeId} as sent:`, err);
    }
  }
};

/**
 * Builds the email telling the wardens that a missing hiker is back, so that they can
 * stop any safety procedure they have started.
 * @param {{hiker: {name: string, email: string}, destination: string, expectedArrival: string, returnedAt: string}} hike
 * @returns {{subject: string, text: string, html: string}}
 */
export const buildReturnedEmail = (hike) => {
  const subject = `[Mountain Hut] Hiker returned - ${hike.hiker.name}`;
  const text =
    `Hiker ${hike.hiker.name} (${hike.hiker.email}), considered missing, has confirmed the safe arrival ` +
    `from the hike to ${hike.destination}: the emergency is solved.\n` +
    `Expected return: ${new Date(hike.expectedArrival).toLocaleString()}\n` +
    `Safe arrival confirmed: ${new Date(hike.returnedAt).toLocaleString()}\n`;

  const details = [
    ['Expected return', `${formatDate(hike.expectedArrival)}, ${formatTime(hike.expectedArrival)}`],
    ['Safe arrival confirmed', `${formatDate(hike.returnedAt)}, ${formatTime(hike.returnedAt)}`],
  ];

  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222">
<h3 style="color:#15803d">Hiker returned</h3>
<p>Hiker <strong>${escapeHtml(hike.hiker.name)}</strong> (${escapeHtml(hike.hiker.email)}), considered missing, has confirmed the safe arrival from the hike to <strong>${escapeHtml(hike.destination)}</strong>: the emergency is solved.</p>
<table style="border-collapse:collapse">
${detailsRowsHtml(details)}
</table>
</div>`;

  return { subject, text, html };
};

/**
 * Emails the wardens that the hiker of a hike is back, only if the hiker had been
 * considered missing (at least one alert). It never throws: the safe arrival is already saved.
 * @param {number} hikeId
 */
export const sendHikerReturnedEmail = async (hikeId) => {
  try {
    const [hike] = await getReturnedMissingHikes({ hikeId });
    if (!hike) return;

    const email = buildReturnedEmail(hike);
    for (const to of await getWardenEmails()) {
      try {
        await sendEmail({ to, ...email });
      } catch (err) {
        console.error(
          `[mail] hiker returned email of hike ${hikeId} not sent to ${to}:`,
          err.message,
        );
      }
    }
  } catch (err) {
    console.error(`[mail] hiker returned email of hike ${hikeId} not sent:`, err.message);
  }
};

/**
 * Builds the email telling the wardens that a missing hiker has updated the plans of the hike
 * (US19): the hiker is no longer considered missing and the alerts restart from the new
 * expected return time.
 * @param {{hiker: {name: string, email: string, phone: string|null}, destination: string, route: string, passages?: string[], scheduledDeparture: string, expectedArrival: string}} hike
 * @returns {{subject: string, text: string, html: string}}
 */
export const buildPlanUpdatedEmail = (hike) => {
  const passages = (hike.passages ?? []).join(', ');

  const subject = `[Mountain Hut] Hiker plans updated - ${hike.hiker.name}`;
  const text =
    `Hiker ${hike.hiker.name} (${hike.hiker.email}), considered missing, has updated the plans ` +
    `of the hike to ${hike.destination}: the hiker is no longer considered missing.\n` +
    `Route: ${hike.route}\n` +
    `Passage points: ${passages || 'N/A'}\n` +
    `Departure: ${new Date(hike.scheduledDeparture).toLocaleString()}\n` +
    `New expected return: ${new Date(hike.expectedArrival).toLocaleString()}\n` +
    `Hiker phone: ${hike.hiker.phone ?? 'N/A'}\n`;

  const details = [
    ['Route', hike.route],
    ['Passage points', passages || 'N/A'],
    ['Departure', `${formatDate(hike.scheduledDeparture)}, ${formatTime(hike.scheduledDeparture)}`],
    [
      'New expected return',
      `${formatDate(hike.expectedArrival)}, ${formatTime(hike.expectedArrival)}`,
    ],
    ['Hiker phone', hike.hiker.phone ?? 'N/A'],
  ];

  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222">
<h3 style="color:#15803d">Hiker plans updated</h3>
<p>Hiker <strong>${escapeHtml(hike.hiker.name)}</strong> (${escapeHtml(hike.hiker.email)}), considered missing, has updated the plans of the hike to <strong>${escapeHtml(hike.destination)}</strong>: the hiker is no longer considered missing.</p>
<table style="border-collapse:collapse">
${detailsRowsHtml(details)}
</table>
</div>`;

  return { subject, text, html };
};

/**
 * Emails the wardens that a missing hiker has updated the plans of the hike. The caller
 * knows that the hiker was missing (the alerts are removed by the update). It never throws:
 * the update is already saved.
 * @param {number} hikeId
 */
export const sendHikerPlanUpdatedEmail = async (hikeId) => {
  try {
    const hike = await getHikeWithHiker(hikeId);
    if (!hike) return;

    const email = buildPlanUpdatedEmail(hike);
    for (const to of await getWardenEmails()) {
      try {
        await sendEmail({ to, ...email });
      } catch (err) {
        console.error(
          `[mail] plans updated email of hike ${hikeId} not sent to ${to}:`,
          err.message,
        );
      }
    }
  } catch (err) {
    console.error(`[mail] plans updated email of hike ${hikeId} not sent:`, err.message);
  }
};
