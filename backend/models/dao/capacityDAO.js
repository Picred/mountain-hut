import { dbAll, dbGet, dbRun } from '../../utils/dbHelpers.js';
import { inTransaction } from '../../utils/transactionQueue.js';
import { replaceSlotTables } from './slotAllocationDAO.js';
import { processWaitingList } from './waitingListDAO.js';

import BadRequestError from '../errors/BadRequestError.js';
import NotFoundError from '../errors/NotFoundError.js';
import ConflictError from '../errors/ConflictError.js';


const toUtcIso = value => new Date(value).toISOString();

// Calendar day (YYYY-MM-DD) of an instant in the hut's local time (the server's timezone,
// the same used by the 'localtime' modifier of the queries)
const localDay = iso => {
    const date = new Date(iso);
    const pad = number => String(number).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};


const SLOT_SELECT = `
    SELECT
        s.slot_id,
        s.start_at,
        s.end_at,
        s.menu,
        s.is_open,
        t.table_id,
        t.table_code,
        t.seats,
        COALESCE(occupancy.booked_seats, 0) AS booked_seats,
        COALESCE(occupancy.temporarily_reserved_seats, 0) AS temporarily_reserved_seats
    FROM slots s
    LEFT JOIN slot_tables st ON st.slot_id = s.slot_id
    LEFT JOIN tables t ON t.table_id = st.table_id
    LEFT JOIN (
        SELECT
            rt.slot_table_id,
            SUM(CASE WHEN r.status = 'confirmed' THEN rt.allocated_seats ELSE 0 END) AS booked_seats,
            SUM(CASE WHEN r.status = 'offered' THEN rt.allocated_seats ELSE 0 END) AS temporarily_reserved_seats
        FROM reservation_table rt
        JOIN reservations r
            ON r.reservation_id = rt.reservation_id
        WHERE r.status IN ('confirmed', 'offered')
        GROUP BY rt.slot_table_id
    ) occupancy ON occupancy.slot_table_id = st.slot_table_id
`;

// a slot without tables has hasTables = false and totalSeats = 0


const buildSlots = rows => {
    const slots = new Map();

    for (const row of rows) {
        if (!slots.has(row.slot_id)) {
            slots.set(row.slot_id, {
                slotId: row.slot_id,
                startAt: row.start_at,
                endAt: row.end_at,
                menu: row.menu,
                isOpen: row.is_open === 1,
                hasTables: false,
                totalSeats: 0,
                bookedSeats: 0,
                temporarilyReservedSeats: 0,
                remainingSeats: 0,
                occupancyPercentage: 0,
                tables: []
            });
        }

        if (row.table_id !== null) {
            const slot = slots.get(row.slot_id);

            const seats = Number(row.seats);
            const bookedSeats = Number(row.booked_seats ?? 0);
            const temporarilyReservedSeats = Number(row.temporarily_reserved_seats ?? 0);
            const remainingSeats = seats - bookedSeats - temporarilyReservedSeats;

            slot.tables.push({
                tableId: row.table_id,
                code: row.table_code,
                seats,
                bookedSeats,
                temporarilyReservedSeats,
                remainingSeats,
                occupancyPercentage: seats > 0
                    ? Math.round((bookedSeats / seats) * 100)
                    : 0
            });

            slot.totalSeats += seats;
            slot.bookedSeats += bookedSeats;
            slot.temporarilyReservedSeats += temporarilyReservedSeats;
            slot.hasTables = true;
        }
    }

    for (const slot of slots.values()) {
        slot.remainingSeats = slot.totalSeats - slot.bookedSeats - slot.temporarilyReservedSeats;

        slot.occupancyPercentage = slot.totalSeats > 0
            ? Math.round((slot.bookedSeats / slot.totalSeats) * 100)
            : 0;
    }

    return [...slots.values()];
};


/**
 * Retrieves all slots, including slots without tables, with their
 * assigned tables, total capacity, booked seats, temporarily reserved
 * seats, remaining seats, and occupancy percentage.
 *
 * Only confirmed reservations contribute to occupancy.
 * Pending waiting list offers reduce the remaining available seats.
 * Optional date filters follow the same rules as getSlotsByDate.
 */
export const listSlots = async ({ from, to } = {}) => {
    const conditions = [];
    const params = [];

    if (from) {
        conditions.push("DATE(s.start_at, 'localtime') >= ?");
        params.push(from);
    }
    if (to) {
        conditions.push("DATE(s.start_at, 'localtime') <= ?");
        params.push(to);
    }

    const rows = await dbAll(`
        ${SLOT_SELECT}
        ${conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''}
        ORDER BY s.start_at, t.table_code, t.seats
    `, params);

    return buildSlots(rows);
};

export const getSlot = async slotId => {
    const rows = await dbAll(`
        ${SLOT_SELECT}
        WHERE s.slot_id = ?
        ORDER BY t.table_code, t.seats
    `, [slotId]);

    return buildSlots(rows)[0];
};

/**
 * creates a slot (no tables, 0 seats) that:
 * - start in the future
 * - end after its start, on the same day (in the hut's local time)
 * - not overlap another slot (which also rules out identical duplicates)
 */
export const createSlot = async (startAt, endAt) => {
    const start = toUtcIso(startAt);
    const end = toUtcIso(endAt);

    if (end <= start) {
        throw new BadRequestError('INVALID_TIME_RANGE');
    }
    if (localDay(start) !== localDay(end)) {
        throw new BadRequestError('SLOT_NOT_SAME_DAY');
    }
    if (start <= new Date().toISOString()) {
        throw new BadRequestError('SLOT_IN_THE_PAST');
    }

    const result = await dbRun(`
        INSERT INTO slots (start_at, end_at)
        SELECT ?, ?
        WHERE NOT EXISTS (
            SELECT 1 FROM slots WHERE start_at < ? AND end_at > ?
        )
    `, [start, end, end, start]);

    if (result.changes === 0) {
        throw new ConflictError('SLOT_OVERLAP');
    }

    return getSlot(result.lastID);
};

/**
 * Modifies the time and/or table configuration of an existing slot.
 *
 * Confirmed reservations and pending offers must be preserved.
 * All changes are performed in a single transaction.
 */
export const modifySlot = async (slotId, changes) => {
    const notifications = await inTransaction(async connection => {
        const slot = await dbGet(`
            SELECT
                start_at AS startAt,
                end_at AS endAt,
                is_open AS isOpen
            FROM slots
            WHERE slot_id = ?
        `, [slotId], connection);

        if (!slot) {
            throw new NotFoundError('SLOT_NOT_FOUND');
        }

        if (!slot.isOpen) {
            throw new ConflictError('SLOT_CLOSED');
        }

        const now = new Date();
        const nowIso = now.toISOString();

        if (slot.startAt <= nowIso) {
            throw new ConflictError('SLOT_ALREADY_STARTED');
        }

        const startAt = changes.startAt === undefined
            ? slot.startAt : toUtcIso(changes.startAt);

        const endAt = changes.endAt === undefined
            ? slot.endAt : toUtcIso(changes.endAt);

        if (endAt <= startAt) {
            throw new BadRequestError('INVALID_TIME_RANGE');
        }

        if (localDay(startAt) !== localDay(endAt)) {
            throw new BadRequestError('SLOT_NOT_SAME_DAY');
        }

        if (localDay(startAt) !== localDay(slot.startAt)) {
            throw new BadRequestError('SLOT_DATE_CHANGE_NOT_ALLOWED');
        }

        if (startAt <= nowIso) {
            throw new BadRequestError('SLOT_IN_THE_PAST');
        }

        const overlapping = await dbGet(`
            SELECT slot_id
            FROM slots
            WHERE slot_id <> ?
                AND start_at < ?
                AND end_at > ?
            LIMIT 1
        `, [slotId, endAt, startAt], connection);

        if (overlapping) {
            throw new ConflictError('SLOT_OVERLAP');
        }

        const timeChanged =
            startAt !== slot.startAt || endAt !== slot.endAt;

        const startChanged = startAt !== slot.startAt;

        // Expired offers no longer need to reserve seats.
        await dbRun(`
            DELETE FROM reservation_table
            WHERE reservation_id IN (
                SELECT r.reservation_id
                FROM reservations r
                JOIN waiting_list_offers o
                    ON o.reservation_id = r.reservation_id
                WHERE r.slot_id = ?
                    AND r.status = 'offered'
                    AND o.expires_at <= ?
            )
        `, [slotId, nowIso], connection);

        await dbRun(`
            UPDATE reservations
            SET status = 'cancelled'
            WHERE slot_id = ?
                AND status = 'offered'
                AND reservation_id IN (
                    SELECT reservation_id
                    FROM waiting_list_offers
                    WHERE expires_at <= ?
                )
        `, [slotId, nowIso], connection);

        // Replace the table configuration without revoking active offers.
        if (changes.tableIds !== undefined) {
            await replaceSlotTables(slotId, changes.tableIds, connection);
        }

        if (timeChanged) {
            await dbRun(`
                UPDATE slots
                SET start_at = ?, end_at = ?
                WHERE slot_id = ?
            `, [startAt, endAt, slotId], connection);

            // An existing offer cannot expire after the new slot start.
            await dbRun(`
                UPDATE waiting_list_offers
                SET expires_at = ?
                WHERE expires_at > ?
                    AND reservation_id IN (
                        SELECT reservation_id
                        FROM reservations
                        WHERE slot_id = ? AND status = 'offered'
                    )
            `, [startAt, startAt, slotId], connection);
        }

        // If the start time changes and the new booking deadline has
        // already passed, waiting requests are no longer valid.
        // Existing pending offers remain protected.
        if (startChanged &&
            Date.parse(startAt) - now.getTime() < 2 * 60 * 60 * 1000) {
            await dbRun(`
                UPDATE reservations
                SET status = 'cancelled'
                WHERE slot_id = ? AND status = 'waiting'
            `, [slotId], connection);
        }

        // Collect recipients before processing new waiting list offers.
        const recipients = timeChanged ? await dbAll(`
            SELECT
                r.reservation_id AS reservationId,
                r.party_size AS partySize,
                r.status,
                u.name,
                u.email,
                o.expires_at AS expiresAt
            FROM reservations r
            JOIN users u ON u.user_id = r.user_id
            LEFT JOIN waiting_list_offers o
                ON o.reservation_id = r.reservation_id
            WHERE r.slot_id = ?
                AND r.status IN ('confirmed', 'offered')
            ORDER BY r.reservation_id
        `, [slotId], connection) : [];

        // Check the waiting list against the updated configuration.
        if (changes.tableIds !== undefined || timeChanged) {
            await processWaitingList(slotId, connection, now);
        }

        return recipients.map(recipient => ({
            ...recipient,
            previousStartAt: slot.startAt,
            previousEndAt: slot.endAt,
            startAt,
            endAt
        }));
    });

    return {
        slot: await getSlot(slotId),
        notifications
    };
};

/**
 * adds tables of the catalog to a slot:
 * - the slot must not have reservations (cancelled are ok)
 * - not two tables with the same code (yes in catalog, not in the same slot)
 *
 * all tables are inserted by a single statement: either all or none
 */
export const addTablesToSlot = async (slotId, tableIds) => {
    const ids = [...new Set(tableIds)];
    if (ids.length === 0) {
        throw new BadRequestError('INVALID_INPUT');
    }

    const slot = await dbGet('SELECT slot_id FROM slots WHERE slot_id = ?', [slotId]);
    if (!slot) {
        throw new NotFoundError('SLOT_NOT_FOUND');
    }

    const placeholders = ids.map(() => '?').join(',');
    const wanted = await dbAll(
        `SELECT table_id, table_code FROM tables WHERE table_id IN (${placeholders})`,
        ids
    );
    if (wanted.length !== ids.length) {
        throw new NotFoundError('TABLE_NOT_FOUND');
    }

    const codes = wanted.map(table => table.table_code);
    if (new Set(codes).size !== codes.length) {
        throw new BadRequestError('DUPLICATE_TABLE_CODE');
    }
    const codePlaceholders = codes.map(() => '?').join(',');

    const result = await dbRun(`
        INSERT INTO slot_tables (slot_id, table_id)
        SELECT ?, table_id
        FROM tables
        WHERE table_id IN (${placeholders})
            AND NOT EXISTS (
                SELECT 1 FROM reservations
                WHERE slot_id = ? AND status <> 'cancelled'
            )
            AND NOT EXISTS (
                SELECT 1
                FROM slot_tables st
                JOIN tables t ON t.table_id = st.table_id
                WHERE st.slot_id = ? AND t.table_code IN (${codePlaceholders})
            )
    `, [slotId, ...ids, slotId, slotId, ...codes]);

    if (result.changes === 0) {
        // no insertion: which rule blocked it
        const reservation = await dbGet(`
            SELECT reservation_id
            FROM reservations
            WHERE slot_id = ? AND status <> 'cancelled'
            LIMIT 1
        `, [slotId]);

        throw new ConflictError(
            reservation ? 'SLOT_HAS_RESERVATIONS' : 'TABLE_CODE_ALREADY_IN_SLOT'
        );
    }

    return getSlot(slotId);
};

// copies the tables of another slot into this slot
export const copyTablesToSlot = async (slotId, fromSlotId) => {
    if (slotId === fromSlotId) {
        throw new BadRequestError('SAME_SLOT');
    }

    const source = await dbGet('SELECT slot_id FROM slots WHERE slot_id = ?', [fromSlotId]);
    if (!source) {
        throw new NotFoundError('SOURCE_SLOT_NOT_FOUND');
    }

    const rows = await dbAll('SELECT table_id FROM slot_tables WHERE slot_id = ?', [fromSlotId]);
    if (rows.length === 0) {
        throw new BadRequestError('NO_TABLES_TO_COPY');
    }

    return addTablesToSlot(slotId, rows.map(row => row.table_id));
};

// Copy of a week of slots

// Dates are handled as days of the calendar (YYYY-MM-DD), without time zones
const DAY_MS = 24 * 60 * 60 * 1000;
const toDayNumber = date => Date.parse(`${date}T00:00:00Z`) / DAY_MS;
const fromDayNumber = day => new Date(day * DAY_MS).toISOString().slice(0, 10);

// Returns the Monday of the week (Monday to Sunday) that contains the given date
const mondayOf = date => {
    const day = toDayNumber(date);
    const weekday = (new Date(day * DAY_MS).getUTCDay() + 6) % 7; // 0 = Monday
    return fromDayNumber(day - weekday);
};

const SQLITE_VARIABLES_PER_QUERY = 500;

// Retrieves the slots (with their tables) matching the given IDs, in the same format as getSlot
const getSlotsById = async slotIds => {
    const slots = [];

    for (let i = 0; i < slotIds.length; i += SQLITE_VARIABLES_PER_QUERY) {
        const chunk = slotIds.slice(i, i + SQLITE_VARIABLES_PER_QUERY);
        const rows = await dbAll(`
            ${SLOT_SELECT}
            WHERE s.slot_id IN (${chunk.map(() => '?').join(',')})
            ORDER BY s.start_at, t.table_code, t.seats
        `, chunk);

        slots.push(...buildSlots(rows));
    }

    return slots.sort((a, b) => a.startAt.localeCompare(b.startAt));
};

/**
 * Copies the slots of a source week into a single target week:
 * - Weeks run from Monday to Sunday; fromDate and toDate can be any day of the respective week
 * - Tables and menu of each slot can optionally be copied as well
 * - Checks the entire target week: if any slot in the target week has active reservations,
 *   the whole operation is aborted and rolled back
 * - If no slots in the target week have active reservations, all existing slots in the target
 *   week are deleted and replaced by the copied slots
 */
export const copyWeek = async (fromDate, toDate, { copyTables = true, copyMenu = true } = {}) => {
    if (
        Number.isNaN(Date.parse(`${fromDate}T00:00:00Z`)) ||
        Number.isNaN(Date.parse(`${toDate}T00:00:00Z`)) ||
        typeof copyTables !== 'boolean' || typeof copyMenu !== 'boolean'
    ) {
        throw new BadRequestError('INVALID_INPUT');
    }

    const fromMonday = mondayOf(fromDate);
    const fromSunday = fromDayNumber(toDayNumber(fromMonday) + 6);

    const toMonday = mondayOf(toDate);
    const toSunday = fromDayNumber(toDayNumber(toMonday) + 6);

    // The source week and target week must be different
    if (fromMonday === toMonday) {
        throw new BadRequestError('SOURCE_WEEK_IN_TARGET_WEEKS');
    }

    const { createdIds, skipped } = await inTransaction(async connection => {
        // 1. Fetch all source slots for the source week
        const sourceSlots = await dbAll(`
            SELECT slot_id AS slotId, start_at AS startAt, end_at AS endAt, menu
            FROM slots
            WHERE DATE(start_at, 'localtime') BETWEEN ? AND ?
            ORDER BY start_at
        `, [fromMonday, fromSunday], connection);

        if (sourceSlots.length === 0) {
            throw new BadRequestError('NO_SLOTS_TO_COPY');
        }

        // 2. Fetch all existing slots in the entire target week (Monday to Sunday)
        const targetSlots = await dbAll(`
            SELECT slot_id AS slotId, start_at AS startAt, end_at AS endAt
            FROM slots
            WHERE DATE(start_at, 'localtime') BETWEEN ? AND ?
            ORDER BY start_at
        `, [toMonday, toSunday], connection);

        if (targetSlots.length > 0) {
            const targetIds = targetSlots.map(s => s.slotId);
            const placeholders = targetIds.map(() => '?').join(',');

            // Check if any slot in the target week has active reservations
            const slotsWithReservations = await dbAll(`
                SELECT DISTINCT s.slot_id AS slotId, s.start_at AS startAt, s.end_at AS endAt
                FROM reservations r
                JOIN slots s ON s.slot_id = r.slot_id
                WHERE r.slot_id IN (${placeholders})
                  AND r.status <> 'cancelled'
                ORDER BY s.start_at
            `, targetIds, connection);

            // Abort the entire copy if at least one slot has active reservations
            if (slotsWithReservations.length > 0) {
                const details = slotsWithReservations
                    .map(s => `slotId: ${s.slotId} (${s.startAt} - ${s.endAt})`)
                    .join(', ');
                throw new ConflictError(`SLOT_HAS_RESERVATIONS: ${details}`);
            }

            // Delete any cancelled reservations tied to target slots (required due to ON DELETE RESTRICT)
            await dbRun(`
                DELETE FROM reservations
                WHERE slot_id IN (${placeholders})
            `, targetIds, connection);

            // Delete all existing slots in the target week (slot_tables cascade automatically)
            await dbRun(`
                DELETE FROM slots
                WHERE slot_id IN (${placeholders})
            `, targetIds, connection);
        }

        // 3. Copy all source slots into the target week
        const now = new Date().toISOString();
        const createdIds = [];
        const skipped = [];

        const days = toDayNumber(toMonday) - toDayNumber(fromMonday);
        const shift = `${days >= 0 ? '+' : ''}${days} days`;

        for (const sourceSlot of sourceSlots) {
            // Shift timestamps in local time to preserve local wall-clock hours across DST
            const shifted = await dbGet(`
                SELECT
                    strftime('%Y-%m-%dT%H:%M:%fZ', ?1, 'localtime', ?3, 'utc') AS startAt,
                    strftime('%Y-%m-%dT%H:%M:%fZ', ?2, 'localtime', ?3, 'utc') AS endAt
            `, [sourceSlot.startAt, sourceSlot.endAt, shift], connection);

            // Guard against dates exceeding year 9999
            if (!shifted?.startAt || !shifted?.endAt) {
                throw new BadRequestError('INVALID_INPUT');
            }

            const { startAt, endAt } = shifted;

            if (endAt <= startAt) {
                skipped.push({ startAt, endAt, reason: 'INVALID_TIME_RANGE' });
                continue;
            }
            if (startAt <= now) {
                skipped.push({ startAt, endAt, reason: 'SLOT_IN_THE_PAST' });
                continue;
            }

            const result = await dbRun(`
                INSERT INTO slots (start_at, end_at, menu)
                VALUES (?, ?, ?)
            `, [startAt, endAt, copyMenu ? sourceSlot.menu : null], connection);

            const slotId = result.lastID;

            // Copy tables as they are, even if empty (the menu is copied with the slot)
            if (copyTables) {
                await dbRun(`
                    INSERT INTO slot_tables (slot_id, table_id)
                    SELECT ?, table_id FROM slot_tables WHERE slot_id = ?
                `, [slotId, sourceSlot.slotId], connection);
            }

            createdIds.push(slotId);
        }

        return { createdIds, skipped };
    });

    // Read after COMMIT: getSlotsById uses the main connection, which only sees committed slots.
    return {
        fromWeek: fromMonday,
        toWeek: toMonday,
        copyTables,
        copyMenu,
        created: await getSlotsById(createdIds),
        skipped
    };
};