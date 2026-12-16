import { dbAll, dbGet, dbRun } from '../../utils/dbHelpers.js';
import BadRequestError from '../errors/BadRequestError.js';
import NotFoundError from '../errors/NotFoundError.js';
import { inTransaction } from '../../utils/transactionQueue.js';
import ConflictError from '../errors/ConflictError.js';

/**
 * Returns the seconds until the slot starts, or null if the slot does not exist.
 */
export const getSecondsUntilStart = async (slotId) => {
  const row = await dbGet(
    `
        SELECT strftime('%s', start_at) - strftime('%s', 'now') AS secondsUntilStart
        FROM slots
        WHERE slot_id = ?
    `,
    [slotId],
  );
  return row ? row.secondsUntilStart : null;
};

/**
 * Retrieves all slots for a given date.
 *
 * Slot timestamps are stored in UTC (ISO 8601 format).
 * Local times are calculated using the server's timezone,
 * which must match the mountain hut's timezone.
 *
 * Hikers can book until 2 hours before the slot starts, an employee until it
 * starts (forEmployee = true).
 */
export const getSlotsByDate = async (date, forEmployee = false) => {
  const sql = `
        SELECT
            slot_id,
            strftime('%H:%M', start_at, 'localtime') AS startTime,
            strftime('%H:%M', end_at, 'localtime') AS endTime,
            MAX(
                0,
                COALESCE((
                    SELECT SUM(t.seats)
                    FROM slot_tables st
                    JOIN tables t ON t.table_id = st.table_id
                    WHERE st.slot_id = slots.slot_id
                ), 0) - COALESCE((
                    SELECT SUM(rt.allocated_seats)
                    FROM reservation_table rt
                    JOIN reservations r ON r.reservation_id = rt.reservation_id
                    JOIN slot_tables st ON st.slot_table_id = rt.slot_table_id
                    WHERE st.slot_id = slots.slot_id
                        AND r.status IN ('confirmed', 'offered')
                ), 0)
            ) AS availableSeats,
            strftime('%s', start_at) - strftime('%s', 'now') AS secondsUntilStart,
            is_open AS isOpen
        FROM slots
        WHERE DATE(start_at, 'localtime') = ?
            AND EXISTS (
                SELECT 1
                FROM slot_tables st
                WHERE st.slot_id = slots.slot_id
            )
        ORDER BY start_at
    `;

  const rows = await dbAll(sql, [date]);

  const slots = rows.map((row) => {
    const timeAllowed = forEmployee ? row.secondsUntilStart > 0 : row.secondsUntilStart >= 7200;
    const bookingAllowed = row.isOpen === 1 && timeAllowed;

    let restrictionReason = null;
    if (row.isOpen !== 1) {
      restrictionReason = 'Slot closed';
    } else if (!timeAllowed) {
      restrictionReason = forEmployee ? 'Already started' : 'Less than 2 hours';
    }

    return {
      slotId: row.slot_id,
      startTime: row.startTime,
      endTime: row.endTime,
      availableSeats: row.availableSeats,
      bookingAllowed,
      restrictionReason,
    };
  });

  return slots;
};

/**
 * Sets (menu = text) or removes (menu = null) the menu of a slot.
 * The menu of a slot that has already started cannot be changed.
 */
export const setSlotMenu = async (slotId, menu) => {
  const result = await dbRun(
    `
        UPDATE slots
        SET menu = ?
        WHERE slot_id = ? AND start_at > ? AND is_open = 1
    `,
    [menu, slotId, new Date().toISOString()],
  );

  if (result.changes === 0) {
    const slot = await dbGet('SELECT is_open AS isOpen FROM slots WHERE slot_id = ?', [slotId]);
    if (!slot) {
      throw new NotFoundError('SLOT_NOT_FOUND');
    }
    if (!slot.isOpen) {
      throw new ConflictError('SLOT_CLOSED');
    }
    throw new BadRequestError('SLOT_IN_THE_PAST');
  }

  return { slotId, menu };
};

/**
 * Retrieves the menus already defined (distinct texts), from the most recently used,
 * so that the employee can reuse and change them.
 */
export const getPreviousMenus = (limit = 50) =>
  dbAll(
    `
    SELECT menu, MAX(start_at) AS lastUsedAt
    FROM slots
    WHERE menu IS NOT NULL
    GROUP BY menu
    ORDER BY lastUsedAt DESC
    LIMIT ?
`,
    [limit],
  );

/**
 * Closes a slot and cancels all its active reservations in a single transaction.
 * Releases allocated seats and removes pending offers,
 * while preserving reservation history and requirements.
 */
export const closeSlot = (slotId) =>
  inTransaction(async (connection) => {
    const slot = await dbGet(
      `SELECT is_open AS isOpen FROM slots WHERE slot_id = ?`,
      [slotId],
      connection,
    );

    if (!slot) {
      throw new NotFoundError('SLOT_NOT_FOUND');
    }

    if (!slot.isOpen) {
      throw new ConflictError('SLOT_ALREADY_CLOSED');
    }

    // Retrieve confirmed reservations before cancelling them,
    // so their hikers can be notified after the transaction commits.
    const confirmedReservations = await dbAll(
      `
    SELECT reservation_id AS reservationId
    FROM reservations
    WHERE slot_id = ?
        AND status = 'confirmed'
        AND user_id IS NOT NULL
    `,
      [slotId],
      connection,
    );

    await dbRun(
      `
        UPDATE slots
        SET is_open = 0
        WHERE slot_id = ?
    `,
      [slotId],
      connection,
    );

    await dbRun(
      `
        DELETE FROM reservation_table
        WHERE reservation_id IN (
            SELECT reservation_id
            FROM reservations
            WHERE slot_id = ?
                AND status IN ('confirmed', 'waiting', 'offered')
        )
    `,
      [slotId],
      connection,
    );

    await dbRun(
      `
        DELETE FROM waiting_list_offers
        WHERE reservation_id IN (
            SELECT reservation_id
            FROM reservations
            WHERE slot_id = ?
                AND status = 'offered'
        )
    `,
      [slotId],
      connection,
    );

    await dbRun(
      `
    UPDATE reservations
    SET status = 'cancelled'
    WHERE slot_id = ?
        AND status IN ('confirmed', 'waiting', 'offered')
    `,
      [slotId],
      connection,
    );

    return confirmedReservations.map((row) => row.reservationId);
  });

/**
 * Retrieves all active reservations for a slot that would be affected
 * if the slot were to be closed. This is used to show the warden which
 * bookings will be impacted before proceeding with the closure.
 *
 * Returns reservation IDs and basic details that can be displayed to the warden.
 */
export const listAffectedReservationsBySlotId = (slotId) =>
  dbAll(
    `
    SELECT reservation_id AS reservationId,
           slot_id AS slotId,
           user_id AS userId,
           party_size AS partySize,
           status,
           created_at AS createdAt
    FROM reservations
    WHERE slot_id = ?
        AND status IN ('confirmed', 'waiting', 'offered')
    ORDER BY created_at
`,
    [slotId],
  );
