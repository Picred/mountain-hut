import { dbAll, dbRun } from '../../utils/dbHelpers.js';
import { findBestAllocation } from './reservationDAO.js';

import BadRequestError from '../errors/BadRequestError.js';
import NotFoundError from '../errors/NotFoundError.js';
import ConflictError from '../errors/ConflictError.js';

/**
 * Replaces the table configuration of a slot, preserving confirmed
 * reservations and pending offers with minimal allocation changes.
 *
 * Must be called inside an existing transaction.
 */
export const replaceSlotTables = async (slotId, tableIds, connection) => {
    const ids = [...new Set(tableIds)];

    const wanted = ids.length === 0 ? [] : await dbAll(`
        SELECT table_id AS tableId, table_code AS tableCode, seats
        FROM tables
        WHERE table_id IN (${ids.map(() => '?').join(',')})
        ORDER BY table_id
    `, ids, connection);

    if (wanted.length !== ids.length) {
        throw new NotFoundError('TABLE_NOT_FOUND');
    }

    if (new Set(wanted.map(table => table.tableCode)).size !== wanted.length) {
        throw new BadRequestError('DUPLICATE_TABLE_CODE');
    }

    const current = await dbAll(`
        SELECT slot_table_id AS slotTableId, table_id AS tableId
        FROM slot_tables
        WHERE slot_id = ?
    `, [slotId], connection);

    const reservations = await dbAll(`
        SELECT reservation_id AS reservationId, party_size AS partySize
        FROM reservations
        WHERE slot_id = ?
            AND status IN ('confirmed', 'offered')
        ORDER BY created_at, reservation_id
    `, [slotId], connection);

    const requiredSeats = reservations.reduce(
        (sum, reservation) => sum + reservation.partySize, 0
    );

    const totalSeats = wanted.reduce(
        (sum, table) => sum + table.seats, 0
    );

    // Pending offers must be protected just like confirmed reservations.
    if (totalSeats < requiredSeats) {
        throw new ConflictError('INSUFFICIENT_CAPACITY');
    }

    const removed = current.filter(table => !ids.includes(table.tableId));
    const added = wanted.filter(
        table => !current.some(existing => existing.tableId === table.tableId)
    );

    // Release only allocations belonging to removed tables.
    for (const table of removed) {
        await dbRun(`
            DELETE FROM reservation_table
            WHERE slot_table_id = ?
        `, [table.slotTableId], connection);

        await dbRun(`
            DELETE FROM slot_tables
            WHERE slot_table_id = ?
        `, [table.slotTableId], connection);
    }

    for (const table of added) {
        await dbRun(`
            INSERT INTO slot_tables (slot_id, table_id)
            VALUES (?, ?)
        `, [slotId, table.tableId], connection);
    }

    // Existing allocations on retained tables are left unchanged.
    const tables = await dbAll(`
        SELECT
            st.slot_table_id AS slotTableId,
            t.table_id AS tableId,
            t.table_code AS tableCode,
            t.seats - COALESCE((
                SELECT SUM(rt.allocated_seats)
                FROM reservation_table rt
                JOIN reservations r ON r.reservation_id = rt.reservation_id
                WHERE rt.slot_table_id = st.slot_table_id
                    AND r.status IN ('confirmed', 'offered')
            ), 0) AS freeSeats
        FROM slot_tables st
        JOIN tables t ON t.table_id = st.table_id
        WHERE st.slot_id = ?
        ORDER BY t.table_id
    `, [slotId], connection);

    for (const reservation of reservations) {
        const allocated = await dbAll(`
            SELECT slot_table_id AS slotTableId,
                   allocated_seats AS allocatedSeats
            FROM reservation_table
            WHERE reservation_id = ?
        `, [reservation.reservationId], connection);

        const allocatedSeats = allocated.reduce(
            (sum, table) => sum + table.allocatedSeats, 0
        );

        const missingSeats = reservation.partySize - allocatedSeats;

        if (missingSeats === 0) continue;

        if (missingSeats < 0) {
            throw new ConflictError('ALLOCATION_MISMATCH');
        }

        // Reuse free seats on tables already assigned to this party first.
        let remaining = missingSeats;
        const existingTables = new Set(allocated.map(table => table.slotTableId));

        for (const table of tables) {
            if (!existingTables.has(table.slotTableId) || table.freeSeats <= 0) {
                continue;
            }

            const seats = Math.min(remaining, table.freeSeats);
            if (seats === 0) break;

            await dbRun(`
                UPDATE reservation_table
                SET allocated_seats = allocated_seats + ?
                WHERE reservation_id = ? AND slot_table_id = ?
            `, [seats, reservation.reservationId, table.slotTableId], connection);

            table.freeSeats -= seats;
            remaining -= seats;
        }

        if (remaining === 0) continue;

        const allocation = findBestAllocation(
            tables.filter(table => table.freeSeats > 0),
            remaining
        );

        if (!allocation) {
            throw new ConflictError('INSUFFICIENT_CAPACITY');
        }

        for (const table of allocation) {
            await dbRun(`
                INSERT INTO reservation_table (
                    reservation_id, slot_table_id, allocated_seats
                )
                VALUES (?, ?, ?)
                ON CONFLICT (reservation_id, slot_table_id)
                DO UPDATE SET allocated_seats =
                    allocated_seats + excluded.allocated_seats
            `, [
                reservation.reservationId,
                table.slotTableId,
                table.allocatedSeats
            ], connection);

            tables.find(
                item => item.slotTableId === table.slotTableId
            ).freeSeats -= table.allocatedSeats;
        }
    }
};
