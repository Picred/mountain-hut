import NotFoundError from '../errors/NotFoundError.js';

import { dbAll, dbGet, dbRun } from '../../utils/dbHelpers.js';
import { inTransaction } from '../../utils/transactionQueue.js';
import ConflictError from '../errors/ConflictError.js';
import BadRequestError from '../errors/BadRequestError.js';

// Passage points of a hike, in the order of the route
const insertPassages = async (hikeId, passages, connection) => {
    for (const [index, passage] of passages.entries()) {
        await dbRun(
            `
            INSERT INTO hike_passages (
                hike_id,
                position,
                name
            )
            VALUES (?, ?, ?)
        `,
            [hikeId, index + 1, passage],
            connection,
        );
    }
};

// Party members of a hike, in the order they were given
const insertMembers = async (hikeId, members, connection) => {
    for (const [index, member] of members.entries()) {
        await dbRun(
            `
            INSERT INTO hike_members (
                hike_id,
                position,
                name,
                phone
            )
            VALUES (?, ?, ?, ?)
        `,
            [hikeId, index + 1, member.name, member.phone],
            connection,
        );
    }
};

export const createHike = (userId, hike) =>
    inTransaction(async (connection) => {
        const overlappingHike = await dbGet(
            `
        SELECT hike_id
        FROM hikes
        WHERE user_id = ?
          AND status = 'scheduled'
          AND scheduled_departure < ?
          AND expected_arrival > ?
        LIMIT 1
    `,
            [userId, hike.expectedArrival, hike.scheduledDeparture],
            connection,
        );

        if (overlappingHike) {
            throw new ConflictError('HIKE_TIME_CONFLICT');
        }

        const result = await dbRun(
            `
        INSERT INTO hikes (
            user_id,
            destination,
            route,
            scheduled_departure,
            expected_arrival,
            party_size
        )
        VALUES (?, ?, ?, ?, ?, ?)
    `,
            [
                userId,
                hike.destination,
                hike.route,
                hike.scheduledDeparture,
                hike.expectedArrival,
                hike.partySize,
            ],
            connection,
        );

        const hikeId = result.lastID;

        await insertPassages(hikeId, hike.passages, connection);
        await insertMembers(hikeId, hike.members, connection);

        return {
            hikeId,
            userId,
            ...hike,
            status: 'scheduled',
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

    const passageRows = await dbAll(
        `
        SELECT hike_id AS hikeId, name
        FROM hike_passages
        WHERE hike_id IN (${placeholders})
        ORDER BY hike_id ASC, position ASC
    `,
        hikeIds,
    );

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

    const memberRows = await dbAll(
        `
        SELECT hike_id AS hikeId, name, phone
        FROM hike_members
        WHERE hike_id IN (${placeholders})
        ORDER BY hike_id ASC, position ASC
    `,
        hikeIds,
    );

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
    const hikeIds = hikeRows.map((row) => row.hikeId);
    const passagesByHikeId = await getPassagesByHikeId(hikeIds);
    const membersByHikeId = await getMembersByHikeId(hikeIds);

    return hikeRows.map((row) => ({
        hikeId: row.hikeId,
        destination: row.destination,
        route: row.route,
        passages: passagesByHikeId.get(row.hikeId) ?? [],
        scheduledDeparture: row.scheduledDeparture,
        expectedArrival: row.expectedArrival,
        partySize: row.partySize,
        members: membersByHikeId.get(row.hikeId) ?? [],
        status: row.status,
        createdAt: row.createdAt,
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
            emergencyContact: hikeRows[i].hikerEmergencyContact ?? null,
        },
    }));
};

// Alerts of the given hikes, the first alert first: Map hikeId -> [{ alertNumber, createdAt, emailSentAt }]
const getAlertsByHikeId = async (hikeIds) => {
    const alertsByHikeId = new Map();

    if (hikeIds.length === 0) {
        return alertsByHikeId;
    }

    const placeholders = hikeIds.map(() => '?').join(', ');

    const alertRows = await dbAll(
        `
        SELECT hike_id AS hikeId,
               alert_number AS alertNumber,
               created_at AS createdAt,
               email_sent_at AS emailSentAt
        FROM hike_alerts
        WHERE hike_id IN (${placeholders})
        ORDER BY hike_id ASC, alert_number ASC
    `,
        hikeIds,
    );

    for (const { hikeId, ...alert } of alertRows) {
        if (!alertsByHikeId.has(hikeId)) {
            alertsByHikeId.set(hikeId, []);
        }
        alertsByHikeId.get(hikeId).push(alert);
    }

    return alertsByHikeId;
};

/**
 * Hikes in progress (scheduled and already started), including the overdue ones, ordered by
 * expected return time. Everybody gets the information of the hike and the name and phone of the hiker.
 *
 * If emergencyCutoffIso is given (wardens), the hikes with the expected return time before it
 * have hasEmergencyDetails true and also the party members, the emergency information of the hiker
 * and the history of the alerts (alertNumber, lastAlertAt, alerts).
 */
export const getActiveHikes = async ({ emergencyCutoffIso = null } = {}) => {
    const nowIso = new Date().toISOString();

    const hikeRows = await dbAll(
        `
        SELECT ${HIKE_COLUMNS}
        FROM hikes h
        JOIN users u ON u.user_id = h.user_id
        WHERE h.status = 'scheduled'
          AND h.scheduled_departure <= ?
        ORDER BY h.expected_arrival ASC
    `,
        [nowIso],
    );

    const hikes = await buildHikes(hikeRows, Date.parse(nowIso));

    const hasEmergencyDetails = (hike) =>
        emergencyCutoffIso !== null &&
        Date.parse(hike.expectedArrival) < Date.parse(emergencyCutoffIso);

    const alertsByHikeId = await getAlertsByHikeId(
        hikes.filter(hasEmergencyDetails).map((hike) => hike.hikeId),
    );

    return hikes.map(({ members, hiker, ...hike }) => {
        const basicHike = {
            ...hike,
            hasEmergencyDetails: false,
            hiker: { userId: hiker.userId, name: hiker.name, phone: hiker.phone },
        };

        if (!hasEmergencyDetails(hike)) {
            return basicHike;
        }

        const alerts = alertsByHikeId.get(hike.hikeId) ?? [];
        const lastAlert = alerts[alerts.length - 1];

        return {
            ...basicHike,
            hasEmergencyDetails: true,
            members,
            hiker,
            alertNumber: lastAlert?.alertNumber ?? 0,
            lastAlertAt: lastAlert?.createdAt ?? null,
            alerts,
        };
    });
};

// A hike declared completed before its departure is cancelled (MH-22 clarification)
export const confirmSafeArrival = async (userId, hikeId) => {
    const hike = await dbGet(
        `
        SELECT scheduled_departure AS scheduledDeparture
        FROM hikes
        WHERE hike_id = ? AND user_id = ?
    `,
        [hikeId, userId],
    );

    if (!hike) {
        throw new NotFoundError('HIKE_NOT_FOUND');
    }

    const nowIso = new Date().toISOString();
    const status = hike.scheduledDeparture > nowIso ? 'cancelled' : 'returned';

    const result = await dbRun(
        `
        UPDATE hikes
        SET status = ?, returned_at = ?
        WHERE hike_id = ?
          AND user_id = ?
          AND status = 'scheduled'
    `,
        [status, status === 'returned' ? nowIso : null, hikeId, userId],
    );

    if (result.changes !== 1) {
        throw new ConflictError('HIKE_ALREADY_CONFIRMED');
    }

    return {
        hikeId,
        userId,
        status,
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
    const hikeRows = await dbAll(
        `
        SELECT ${BASE_HIKE_COLUMNS}
        FROM hikes
        WHERE user_id = ?
        ORDER BY scheduled_departure ASC
    `,
        [userId],
    );

    return buildBaseHikes(hikeRows);
};

// A hike of the given hiker, or null if it does not exist or belongs to another hiker
export const getHikeOfHiker = async (userId, hikeId) => {
    const hikeRows = await dbAll(
        `
        SELECT ${BASE_HIKE_COLUMNS}
        FROM hikes
        WHERE hike_id = ? AND user_id = ?
    `,
        [hikeId, userId],
    );

    const [hike] = await buildBaseHikes(hikeRows);
    return hike ?? null;
};

/**
 * Replaces the party (size and members) of a hike of the given hiker, allowed only
 * while the hike is scheduled and has not started yet (MH-23).
 */
export const updateHikeParty = (userId, hikeId, party) =>
    inTransaction(async (connection) => {
        const hike = await dbGet(
            `
        SELECT status, scheduled_departure AS scheduledDeparture
        FROM hikes
        WHERE hike_id = ? AND user_id = ?
    `,
            [hikeId, userId],
            connection,
        );

        if (!hike) {
            throw new NotFoundError('HIKE_NOT_FOUND');
        }
        if (hike.status !== 'scheduled') {
            throw new ConflictError('HIKE_ALREADY_CONFIRMED');
        }
        if (hike.scheduledDeparture <= new Date().toISOString()) {
            throw new ConflictError('HIKE_ALREADY_STARTED');
        }

        await dbRun(
            'UPDATE hikes SET party_size = ? WHERE hike_id = ?',
            [party.partySize, hikeId],
            connection,
        );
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
    const hikeRows = await dbAll(
        `
        SELECT ${BASE_HIKE_COLUMNS}
        FROM hikes
        WHERE user_id = ?
          AND status = 'scheduled'
          AND expected_arrival < ?
        ORDER BY expected_arrival DESC
    `,
        [userId, cutoffIso],
    );

    return buildBaseHikes(hikeRows);
};

// Scheduled hikes late with respect to the cutoff whose hiker has not been emailed yet
export const getLateHikesToNotify = async (cutoffIso) => {
    return dbAll(
        `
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
    `,
        [cutoffIso],
    );
};

export const markLateEmailSent = async (hikeId, sentAtIso) => {
    await dbRun(
        `
        UPDATE hikes
        SET late_email_sent_at = ?
        WHERE hike_id = ?
    `,
        [sentAtIso, hikeId],
    );
};

// Alerts for the hikers who have not recorded the end of the hike (see utils/missingHikeRules.js)

// Scheduled hikes whose expected return time is not after the given instant (ISO 8601, UTC)
export const getOverdueScheduledHikes = async (cutoffIso) => {
    return dbAll(
        `
        SELECT hike_id AS hikeId, expected_arrival AS expectedArrival
        FROM hikes
        WHERE status = 'scheduled'
          AND expected_arrival <= ?
    `,
        [cutoffIso],
    );
};

/**
 * Saves an alert of a hike. Returns false if that alert was already saved, so an alert
 * is never created twice, not even if the check runs again.
 */
export const createHikeAlert = async (hikeId, alertNumber, createdAtIso) => {
    const result = await dbRun(
        `
        INSERT OR IGNORE INTO hike_alerts (hike_id, alert_number, created_at)
        VALUES (?, ?, ?)
    `,
        [hikeId, alertNumber, createdAtIso],
    );

    return result.changes === 1;
};

export const markAlertEmailSent = async (hikeId, alertNumber, sentAtIso) => {
    await dbRun(
        `
        UPDATE hike_alerts
        SET email_sent_at = ?
        WHERE hike_id = ? AND alert_number = ?
    `,
        [sentAtIso, hikeId, alertNumber],
    );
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
        lastAlertAt: hikeRows[index].lastAlertAt,
    }));
};

// Hikers considered missing: not back yet and with at least one alert
export const getMissingHikes = () => getHikesWithLastAlert();

/**
 * Hikes returned after being considered missing (with at least one alert), the latest
 * return first: those returned since sinceIso, or only hikeId if given.
 */
export const getReturnedMissingHikes = async ({ sinceIso = '', hikeId = null } = {}) => {
    const hikeRows = await dbAll(
        `
        SELECT ${HIKE_COLUMNS}, h.returned_at AS returnedAt
        FROM hikes h
        JOIN users u ON u.user_id = h.user_id
        WHERE h.status = 'returned'
          AND h.returned_at >= ?
          AND (? IS NULL OR h.hike_id = ?)
          AND EXISTS (SELECT 1 FROM hike_alerts a WHERE a.hike_id = h.hike_id)
        ORDER BY h.returned_at DESC
    `,
        [sinceIso, hikeId, hikeId],
    );

    const hikes = await buildHikes(hikeRows, Date.now());

    return hikes.map((hike, index) => ({ ...hike, returnedAt: hikeRows[index].returnedAt }));
};

// A hike with its hiker, passage points and party members, or null if it does not exist
export const getHikeWithHiker = async (hikeId) => {
    const hikeRows = await dbAll(
        `
        SELECT ${HIKE_COLUMNS}
        FROM hikes h
        JOIN users u ON u.user_id = h.user_id
        WHERE h.hike_id = ?
    `,
        [hikeId],
    );

    const [hike] = await buildHikes(hikeRows, Date.now());
    return hike ?? null;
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

    return rows.map((row) => row.email);
};


/**
 * Changes destination, route, passage points and times of a hike of the given hiker, until the
 * hike is completed (US19). A null or undefined field is left unchanged; an empty array of
 * passages removes them all.
 *
 * The departure can be changed only before the hike starts, and only to a future time; the
 * expected arrival must be after the departure and must not overlap another scheduled hike.
 *
 * When the expected arrival changes, the late and missing notices restart from it: the late
 * email can be sent again and the alerts of the hike are removed.
 * Returns true if the hiker was considered missing (at least one alert removed), so that the
 * wardens can be told that the hiker has updated the plans.
 */
export const updateHike = (userId, hikeId, destination, route, passages, scheduledDeparture, expectedArrival) =>
    inTransaction(async (connection) => {
        const nowIso = new Date().toISOString();

        const hike = await dbGet(
            `
        SELECT status,
               scheduled_departure AS scheduledDeparture,
               expected_arrival AS expectedArrival
        FROM hikes
        WHERE hike_id = ? AND user_id = ?
    `,
            [hikeId, userId],
            connection,
        );

        if (!hike) {
            throw new NotFoundError('HIKE_NOT_FOUND');
        }
        if (hike.status !== 'scheduled') {
            throw new ConflictError('HIKE_ALREADY_CONFIRMED');
        }

        const departureChanged = scheduledDeparture != null && scheduledDeparture !== hike.scheduledDeparture;
        const arrivalChanged = expectedArrival != null && expectedArrival !== hike.expectedArrival;

        if (departureChanged) {
            if (hike.scheduledDeparture <= nowIso) {
                throw new ConflictError('HIKE_ALREADY_STARTED');
            }
            if (scheduledDeparture <= nowIso) {
                throw new BadRequestError('DEPARTURE_IN_THE_PAST');
            }
        }

        const newDeparture = departureChanged ? scheduledDeparture : hike.scheduledDeparture;
        const newArrival = arrivalChanged ? expectedArrival : hike.expectedArrival;

        if (newArrival <= newDeparture) {
            throw new BadRequestError('INVALID_TIME_RANGE');
        }

        if (departureChanged || arrivalChanged) {
            const overlappingHike = await dbGet(
                `
            SELECT hike_id
            FROM hikes
            WHERE user_id = ?
              AND hike_id <> ?
              AND status = 'scheduled'
              AND scheduled_departure < ?
              AND expected_arrival > ?
            LIMIT 1
        `,
                [userId, hikeId, newArrival, newDeparture],
                connection,
            );

            if (overlappingHike) {
                throw new ConflictError('HIKE_TIME_CONFLICT');
            }
        }

        // the alerts are removed: the hiker is no longer missing and the deadlines restart
        let wasMissing = false;
        if (arrivalChanged) {
            const removed = await dbRun('DELETE FROM hike_alerts WHERE hike_id = ?', [hikeId], connection);
            wasMissing = removed.changes > 0;
        }

        await dbRun(
            `
        UPDATE hikes
        SET destination = COALESCE(?, destination),
            route = COALESCE(?, route),
            scheduled_departure = ?,
            expected_arrival = ?,
            late_email_sent_at = CASE WHEN ? THEN NULL ELSE late_email_sent_at END
        WHERE hike_id = ?
    `,
            [destination ?? null, route ?? null, newDeparture, newArrival, arrivalChanged ? 1 : 0, hikeId],
            connection,
        );

        if (passages != null) {
            await dbRun('DELETE FROM hike_passages WHERE hike_id = ?', [hikeId], connection);
            await insertPassages(hikeId, passages, connection);
        }

        return wasMissing;
    });
