import NotFoundError from '../errors/NotFoundError.js';

import { dbAll, dbGet, dbRun } from '../../utils/dbHelpers.js';
import { inTransaction } from '../../utils/transactionQueue.js';
import ConflictError from '../errors/ConflictError.js';

// Party members of a hike, in the order they were given
const insertMembers = async (hikeId, members, connection) => {
    for (const [index, member] of members.entries()) {
        await dbRun(`
            INSERT INTO hike_members (
                hike_id,
                position,
                name,
                phone
            )
            VALUES (?, ?, ?, ?)
        `, [
            hikeId,
            index + 1,
            member.name,
            member.phone
        ], connection);
    }
};

export const createHike = (userId, hike) => inTransaction(async connection => {
    const overlappingHike = await dbGet(`
        SELECT hike_id
        FROM hikes
        WHERE user_id = ?
          AND status = 'scheduled'
          AND scheduled_departure < ?
          AND expected_arrival > ?
        LIMIT 1
    `, [
        userId,
        hike.expectedArrival,
        hike.scheduledDeparture
    ], connection);

    if (overlappingHike) {
        throw new ConflictError('HIKE_TIME_CONFLICT');
    }

    const result = await dbRun(`
        INSERT INTO hikes (
            user_id,
            destination,
            route,
            scheduled_departure,
            expected_arrival,
            party_size
        )
        VALUES (?, ?, ?, ?, ?, ?)
    `, [
        userId,
        hike.destination,
        hike.route,
        hike.scheduledDeparture,
        hike.expectedArrival,
        hike.partySize
    ], connection);

    const hikeId = result.lastID;

    for (const [index, passage] of hike.passages.entries()) {
        await dbRun(`
            INSERT INTO hike_passages (
                hike_id,
                position,
                name
            )
            VALUES (?, ?, ?)
        `, [
            hikeId,
            index + 1,
            passage
        ], connection);
    }

    await insertMembers(hikeId, hike.members, connection);

    return {
        hikeId,
        userId,
        ...hike,
        status: 'scheduled'
    };
});


// Columns of a hike and of its hiker, in the format read by buildHikes
const HIKE_COLUMNS = `
    h.hike_id AS hikeId,
    h.destination,
    h.route,
    h.scheduled_departure AS scheduledDeparture,
    h.expected_arrival AS expectedArrival,
    h.party_size AS partySize,
    h.status,
    h.created_at AS createdAt,
    u.user_id AS userId,
    u.name AS hikerName,
    u.email AS hikerEmail,
    u.phone AS hikerPhone,
    u.notes AS hikerNotes,
    u.emergency_contact AS hikerEmergencyContact
`;

// Passage points of the given hikes, in the order of the route: Map hikeId -> [name]
const getPassagesByHikeId = async (hikeIds) => {
    const passagesByHikeId = new Map();

    if (hikeIds.length === 0) {
        return passagesByHikeId;
    }

    const placeholders = hikeIds.map(() => '?').join(', ');

    const passageRows = await dbAll(`
        SELECT hike_id AS hikeId, name
        FROM hike_passages
        WHERE hike_id IN (${placeholders})
        ORDER BY hike_id ASC, position ASC
    `, hikeIds);

    for (const passage of passageRows) {
        if (!passagesByHikeId.has(passage.hikeId)) {
            passagesByHikeId.set(passage.hikeId, []);
        }
        passagesByHikeId.get(passage.hikeId).push(passage.name);
    }

    return passagesByHikeId;
};

// Party members of the given hikes, in the order they were given: Map hikeId -> [{ name, phone }]
const getMembersByHikeId = async (hikeIds) => {
    const membersByHikeId = new Map();

    if (hikeIds.length === 0) {
        return membersByHikeId;
    }

    const placeholders = hikeIds.map(() => '?').join(', ');

    const memberRows = await dbAll(`
        SELECT hike_id AS hikeId, name, phone
        FROM hike_members
        WHERE hike_id IN (${placeholders})
        ORDER BY hike_id ASC, position ASC
    `, hikeIds);

    for (const member of memberRows) {
        if (!membersByHikeId.has(member.hikeId)) {
            membersByHikeId.set(member.hikeId, []);
        }
        membersByHikeId.get(member.hikeId).push({ name: member.name, phone: member.phone ?? null });
    }

    return membersByHikeId;
};

// Base hike objects with passage points and party members
const buildBaseHikes = async (hikeRows) => {
    const hikeIds = hikeRows.map(row => row.hikeId);
    const passagesByHikeId = await getPassagesByHikeId(hikeIds);
    const membersByHikeId = await getMembersByHikeId(hikeIds);

    return hikeRows.map(row => ({
        hikeId: row.hikeId,
        destination: row.destination,
        route: row.route,
        passages: passagesByHikeId.get(row.hikeId) ?? [],
        scheduledDeparture: row.scheduledDeparture,
        expectedArrival: row.expectedArrival,
        partySize: row.partySize,
        members: membersByHikeId.get(row.hikeId) ?? [],
        status: row.status,
        createdAt: row.createdAt
    }));
};

// Hikes with their hiker, passage points and party members, from rows selected with HIKE_COLUMNS
const buildHikes = async (hikeRows, nowMs) => {
    const baseHikes = await buildBaseHikes(hikeRows);
    return baseHikes.map((hike, i) => ({
        ...hike,
        isOverdue: Date.parse(hike.expectedArrival) < nowMs,
        hiker: {
            userId: hikeRows[i].userId,
            name: hikeRows[i].hikerName,
            email: hikeRows[i].hikerEmail,
            phone: hikeRows[i].hikerPhone,
            notes: hikeRows[i].hikerNotes ?? null,
            emergencyContact: hikeRows[i].hikerEmergencyContact ?? null
        }
    }));
};

export const getActiveHikes = async () => {
    const nowIso = new Date().toISOString();

    const hikeRows = await dbAll(`
        SELECT ${HIKE_COLUMNS}
        FROM hikes h
        JOIN users u ON u.user_id = h.user_id
        WHERE h.status = 'scheduled'
          AND h.scheduled_departure <= ?
        ORDER BY h.expected_arrival ASC
    `, [nowIso]);

    return buildHikes(hikeRows, Date.parse(nowIso));
};


// A hike declared completed before its departure is cancelled (MH-22 clarification)
export const confirmSafeArrival = async (userId, hikeId) => {
    const hike = await dbGet(`
        SELECT scheduled_departure AS scheduledDeparture
        FROM hikes
        WHERE hike_id = ? AND user_id = ?
    `, [hikeId, userId]);

    if (!hike) {
        throw new NotFoundError('HIKE_NOT_FOUND');
    }

    const nowIso = new Date().toISOString();
    const status = hike.scheduledDeparture > nowIso ? 'cancelled' : 'returned';

    const result = await dbRun(`
        UPDATE hikes
        SET status = ?, returned_at = ?
        WHERE hike_id = ?
          AND user_id = ?
          AND status = 'scheduled'
    `, [status, status === 'returned' ? nowIso : null, hikeId, userId]);

    if (result.changes !== 1) {
        throw new ConflictError('HIKE_ALREADY_CONFIRMED');
    }

    return {
        hikeId,
        userId,
        status
    };
};


// Columns of a hike without its hiker, in the format read by buildBaseHikes
const BASE_HIKE_COLUMNS = `
    hike_id AS hikeId,
    destination,
    route,
    scheduled_departure AS scheduledDeparture,
    expected_arrival AS expectedArrival,
    party_size AS partySize,
    status,
    created_at AS createdAt
`;

export const getHikersHikes = async (userId) => {

    const hikeRows = await dbAll(`
        SELECT ${BASE_HIKE_COLUMNS}
        FROM hikes
        WHERE user_id = ?
        ORDER BY scheduled_departure ASC
    `, [userId]);

    return buildBaseHikes(hikeRows);
};


// A hike of the given hiker, or null if it does not exist or belongs to another hiker
export const getHikeOfHiker = async (userId, hikeId) => {
    const hikeRows = await dbAll(`
        SELECT ${BASE_HIKE_COLUMNS}
        FROM hikes
        WHERE hike_id = ? AND user_id = ?
    `, [hikeId, userId]);

    const [hike] = await buildBaseHikes(hikeRows);
    return hike ?? null;
};

/**
 * Replaces the party (size and members) of a hike of the given hiker, allowed only
 * while the hike is scheduled and has not started yet (MH-23).
 */
export const updateHikeParty = (userId, hikeId, party) => inTransaction(async connection => {
    const hike = await dbGet(`
        SELECT status, scheduled_departure AS scheduledDeparture
        FROM hikes
        WHERE hike_id = ? AND user_id = ?
    `, [hikeId, userId], connection);

    if (!hike) {
        throw new NotFoundError('HIKE_NOT_FOUND');
    }
    if (hike.status !== 'scheduled') {
        throw new ConflictError('HIKE_ALREADY_CONFIRMED');
    }
    if (hike.scheduledDeparture <= new Date().toISOString()) {
        throw new ConflictError('HIKE_ALREADY_STARTED');
    }

    await dbRun('UPDATE hikes SET party_size = ? WHERE hike_id = ?', [party.partySize, hikeId], connection);
    await dbRun('DELETE FROM hike_members WHERE hike_id = ?', [hikeId], connection);
    await insertMembers(hikeId, party.members, connection);
});


// Notices for the late hikers (see utils/missingHikeRules.js)

/**
 * Scheduled hikes of the given hiker whose expected return time is before the cutoff
 * (ISO 8601, UTC): the hiker is late and has not confirmed the safe arrival yet.
 * They are shown to the hiker in a pop-up, the latest return first.
 */
export const getLateHikesOfHiker = async (userId, cutoffIso) => {
    const hikeRows = await dbAll(`
        SELECT ${BASE_HIKE_COLUMNS}
        FROM hikes
        WHERE user_id = ?
          AND status = 'scheduled'
          AND expected_arrival < ?
        ORDER BY expected_arrival DESC
    `, [userId, cutoffIso]);

    return buildBaseHikes(hikeRows);
};

// Scheduled hikes late with respect to the cutoff whose hiker has not been emailed yet
export const getLateHikesToNotify = async (cutoffIso) => {
    return dbAll(`
        SELECT
            h.hike_id AS hikeId,
            h.destination,
            h.route,
            h.expected_arrival AS expectedArrival,
            u.name AS hikerName,
            u.email AS hikerEmail
        FROM hikes h
        JOIN users u ON u.user_id = h.user_id
        WHERE h.status = 'scheduled'
          AND h.expected_arrival < ?
          AND h.late_email_sent_at IS NULL
        ORDER BY h.expected_arrival ASC
    `, [cutoffIso]);
};

export const markLateEmailSent = async (hikeId, sentAtIso) => {
    await dbRun(`
        UPDATE hikes
        SET late_email_sent_at = ?
        WHERE hike_id = ?
    `, [sentAtIso, hikeId]);
};


// Alerts for the hikers who have not recorded the end of the hike (see utils/missingHikeRules.js)

// Scheduled hikes whose expected return time is not after the given instant (ISO 8601, UTC)
export const getOverdueScheduledHikes = async (cutoffIso) => {
    return dbAll(`
        SELECT hike_id AS hikeId, expected_arrival AS expectedArrival
        FROM hikes
        WHERE status = 'scheduled'
          AND expected_arrival <= ?
    `, [cutoffIso]);
};

/**
 * Saves an alert of a hike. Returns false if that alert was already saved, so an alert
 * is never created twice, not even if the check runs again.
 */
export const createHikeAlert = async (hikeId, alertNumber, createdAtIso) => {
    const result = await dbRun(`
        INSERT OR IGNORE INTO hike_alerts (hike_id, alert_number, created_at)
        VALUES (?, ?, ?)
    `, [hikeId, alertNumber, createdAtIso]);

    return result.changes === 1;
};

export const markAlertEmailSent = async (hikeId, alertNumber, sentAtIso) => {
    await dbRun(`
        UPDATE hike_alerts
        SET email_sent_at = ?
        WHERE hike_id = ? AND alert_number = ?
    `, [sentAtIso, hikeId, alertNumber]);
};

// Scheduled hikes with their last alert (alertNumber, lastAlertAt), the oldest return first
const getHikesWithLastAlert = async ({ onlyEmailToSend = false } = {}) => {
    const hikeRows = await dbAll(`
        SELECT
            ${HIKE_COLUMNS},
            a.alert_number AS alertNumber,
            a.created_at AS lastAlertAt
        FROM hike_alerts a
        JOIN hikes h ON h.hike_id = a.hike_id
        JOIN users u ON u.user_id = h.user_id
        WHERE h.status = 'scheduled'
          AND a.alert_number = (
              SELECT MAX(alert_number) FROM hike_alerts WHERE hike_id = a.hike_id
          )
          ${onlyEmailToSend ? 'AND a.email_sent_at IS NULL' : ''}
        ORDER BY h.expected_arrival ASC
    `);

    const hikes = await buildHikes(hikeRows, Date.now());

    return hikes.map((hike, index) => ({
        ...hike,
        alertNumber: hikeRows[index].alertNumber,
        lastAlertAt: hikeRows[index].lastAlertAt
    }));
};

// Hikers considered missing: not back yet and with at least one alert
export const getMissingHikes = () => getHikesWithLastAlert();

/**
 * Hikes returned after being considered missing (with at least one alert), the latest
 * return first: those returned since sinceIso, or only hikeId if given.
 */
export const getReturnedMissingHikes = async ({ sinceIso = '', hikeId = null } = {}) => {
    const hikeRows = await dbAll(`
        SELECT ${HIKE_COLUMNS}, h.returned_at AS returnedAt
        FROM hikes h
        JOIN users u ON u.user_id = h.user_id
        WHERE h.status = 'returned'
          AND h.returned_at >= ?
          AND (? IS NULL OR h.hike_id = ?)
          AND EXISTS (SELECT 1 FROM hike_alerts a WHERE a.hike_id = h.hike_id)
        ORDER BY h.returned_at DESC
    `, [sinceIso, hikeId, hikeId]);

    const hikes = await buildHikes(hikeRows, Date.now());

    return hikes.map((hike, index) => ({ ...hike, returnedAt: hikeRows[index].returnedAt }));
};

// Hikes whose last alert has not been emailed yet (the email is tried again until it is sent)
export const getHikesWithEmailToSend = () => getHikesWithLastAlert({ onlyEmailToSend: true });

// Emails of the wardens, who receive the alerts
export const getWardenEmails = async () => {
    const rows = await dbAll(`
        SELECT email
        FROM users
        WHERE role = 'warden'
        ORDER BY user_id ASC
    `);

    return rows.map(row => row.email);
};

// Summary of the hikes not over whose expected return time is before cutoffIso, with the number of their last alert (0 if none)
export const getOverdueHikes = async (cutoffIso) => {
    return dbAll(`
        SELECT
            h.hike_id AS hikeId,
            h.destination,
            h.scheduled_departure AS scheduledDeparture,
            h.expected_arrival AS expectedArrival,
            h.party_size AS partySize,
            u.user_id AS userId,
            u.name AS hikerName,
            u.phone AS hikerPhone,
            COALESCE(a.alert_number, 0) AS alertNumber,
            a.created_at AS lastAlertAt
        FROM hikes h
        JOIN users u ON u.user_id = h.user_id
        LEFT JOIN hike_alerts a
               ON a.hike_id = h.hike_id
              AND a.alert_number = (
                  SELECT MAX(alert_number) FROM hike_alerts WHERE hike_id = h.hike_id
              )
        WHERE h.status = 'scheduled'
          AND h.expected_arrival < ?
        ORDER BY h.expected_arrival ASC
    `, [cutoffIso]).then(rows => rows.map(row => ({
        hikeId: row.hikeId,
        destination: row.destination,
        scheduledDeparture: row.scheduledDeparture,
        expectedArrival: row.expectedArrival,
        partySize: row.partySize,
        hiker: { userId: row.userId, name: row.hikerName, phone: row.hikerPhone },
        alertNumber: row.alertNumber,
        lastAlertAt: row.lastAlertAt ?? null
    })));
};

// All the information of an overdue hike (expected return time before cutoffIso), with the history of its alerts
export const getOverdueHikeDetail = async (hikeId, cutoffIso) => {
    const row = await dbGet(`
        SELECT ${HIKE_COLUMNS}
        FROM hikes h
        JOIN users u ON u.user_id = h.user_id
        WHERE h.hike_id = ?
    `, [hikeId]);

    if (!row) {
        throw new NotFoundError('HIKE_NOT_FOUND');
    }

    const nowMs = Date.now();

    if (row.status !== 'scheduled' || Date.parse(row.expectedArrival) >= Date.parse(cutoffIso)) {
        throw new ConflictError('HIKE_NOT_OVERDUE');
    }

    const [hike] = await buildHikes([row], nowMs);

    const alerts = await dbAll(`
        SELECT alert_number AS alertNumber,
               created_at AS createdAt,
               email_sent_at AS emailSentAt
        FROM hike_alerts
        WHERE hike_id = ?
        ORDER BY alert_number ASC
    `, [hikeId]);

    const lastAlert = alerts[alerts.length - 1];

    return {
        ...hike,
        alertNumber: lastAlert?.alertNumber ?? 0,
        lastAlertAt: lastAlert?.createdAt ?? null,
        alerts
    };
};