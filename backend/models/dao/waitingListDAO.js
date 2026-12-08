import { dbAll, dbGet, dbRun } from '../../utils/dbHelpers.js';
import { getOfferExpiresAt } from '../../utils/waitingListRules.js';
import { inTransaction } from '../../utils/transactionQueue.js';
import { isId } from '../../utils/validator.js';
import { checkAvailability, validateRequirement } from './reservationDAO.js';

import BadRequestError from '../errors/BadRequestError.js';
import NotFoundError from '../errors/NotFoundError.js';
import ConflictError from '../errors/ConflictError.js';


/**
 * Creates a waiting list reservation when the requested party
 * cannot be accommodated in the selected slot.
 *
 * The reservation and its requirements are saved in a single
 * transaction, without allocating any seats.
 */
export const joinWaitingList = async (slotId, userId, partySize, requirements) => {
    if (
        !isId(slotId) ||
        !isId(userId) ||
        !Number.isInteger(partySize) ||
        partySize <= 0
    ) {
        throw new BadRequestError('INVALID_INPUT');
    }

    if (requirements !== undefined) {
        if (!Array.isArray(requirements)) {
            throw new BadRequestError('INVALID_INPUT');
        }

        const totalPeopleWithRequirements = requirements.reduce((total, requirement) => {
            validateRequirement(requirement);
            return total + requirement.peopleCount;
        }, 0);

        if (totalPeopleWithRequirements > partySize) {
            throw new BadRequestError('INVALID_INPUT');
        }
    }

    return inTransaction(async connection => {
        // Check that the slot exists and is still bookable.
        const slot = await dbGet(`
            SELECT
                slot_id AS slotId,
                strftime('%s', start_at) - strftime('%s', 'now') AS secondsUntilStart
            FROM slots
            WHERE slot_id = ?
        `, [slotId], connection);

        if (!slot) {
            throw new NotFoundError('SLOT_NOT_FOUND');
        }

        if (slot.secondsUntilStart < 7200) {
            throw new ConflictError('BOOKING_TOO_LATE');
        }

        // An hiker cannot have multiple active reservations
        // for the same slot.
        const existingReservation = await dbGet(`
            SELECT reservation_id
            FROM reservations
            WHERE user_id = ?
                AND slot_id = ?
                AND status IN ('confirmed', 'waiting', 'offered')
            LIMIT 1
        `, [userId, slotId], connection);

        if (existingReservation) {
            throw new ConflictError('ALREADY_BOOKED');
        }

        // A waiting list request is only allowed when there
        // are not enough available seats for the entire party.
        const availability = await checkAvailability(
            slotId,
            partySize,
            connection
        );

        if (availability.available) {
            throw new ConflictError('SEATS_AVAILABLE');
        }

        // Create the reservation without allocating seats.
        const result = await dbRun(`
            INSERT INTO reservations (
                slot_id,
                user_id,
                created_by,
                party_size,
                status,
                created_at
            )
            VALUES (?, ?, ?, ?, 'waiting', ?)
        `, [
            slotId,
            userId,
            userId,
            partySize,
            new Date().toISOString()
        ], connection);

        const reservationId = result.lastID;

        for (const requirement of requirements ?? []) {
            await dbRun(`
                INSERT INTO reservation_requirements (
                    reservation_id,
                    people_count,
                    description,
                    is_allergy
                )
                VALUES (?, ?, ?, ?)
            `, [
                reservationId,
                requirement.peopleCount,
                requirement.description.trim(),
                requirement.isAllergy ? 1 : 0
            ], connection);
        }

        return {
            reservationId,
            slotId,
            partySize,
            status: 'waiting',
            ...(requirements === undefined ? {} : {
                requirements: requirements.map(requirement => ({
                    peopleCount: requirement.peopleCount,
                    description: requirement.description.trim(),
                    isAllergy: requirement.isAllergy
                }))
            }),
            tableAllocation: []
        };
    });
};

/**
 * Processes the waiting list of a slot by selecting the largest
 * compatible parties, prioritizing older reservations in case of ties.
 *
 * Seats are temporarily allocated until the offer is accepted,
 * withdrawn or expires.
 *
 * This function must be called inside an existing transaction
 * using the provided database connection.
 *
 * Returns the offers created during processing.
 * Notifications must be sent after the transaction commits.
 */
export const processWaitingList = async (slotId, connection, now = new Date()) => {
    const slot = await dbGet(`
        SELECT
            slot_id AS slotId,
            start_at AS startAt
        FROM slots
        WHERE slot_id = ?
    `, [slotId], connection);

    // Do not generate offers for missing or already started slots.
    if (!slot || new Date(slot.startAt).getTime() <= now.getTime()) {
        return [];
    }

    // Prioritize larger parties and older requests.
    const waitingReservations = await dbAll(`
        SELECT
            reservation_id AS reservationId,
            user_id AS userId,
            party_size AS partySize
        FROM reservations
        WHERE slot_id = ?
            AND status = 'waiting'
        ORDER BY party_size DESC,
                 created_at ASC,
                 reservation_id ASC
    `, [slotId], connection);

    const offers = [];
    const offeredAt = now.toISOString();
    const expiresAt = getOfferExpiresAt(slot.startAt, now);

    for (const reservation of waitingReservations) {
        const availability = await checkAvailability(
            slotId,
            reservation.partySize,
            connection
        );

        // Skip parties that cannot currently be accommodated.
        if (!availability.available) {
            continue;
        }

        // Temporarily reserve the allocated seats.
        for (const table of availability.tableAllocation) {
            await dbRun(`
                INSERT INTO reservation_table (
                    reservation_id,
                    slot_table_id,
                    allocated_seats
                )
                VALUES (?, ?, ?)
            `, [
                reservation.reservationId,
                table.slotTableId,
                table.allocatedSeats
            ], connection);
        }

        // Update the reservation status.
        await dbRun(`
            UPDATE reservations
            SET status = 'offered'
            WHERE reservation_id = ?
        `, [reservation.reservationId], connection);

        // Store the offer and its expiration time.
        await dbRun(`
            INSERT INTO waiting_list_offers (
                reservation_id,
                offered_at,
                expires_at
            )
            VALUES (?, ?, ?)
        `, [
            reservation.reservationId,
            offeredAt,
            expiresAt
        ], connection);

        offers.push({
            reservationId: reservation.reservationId,
            userId: reservation.userId,
            slotId,
            partySize: reservation.partySize,
            offeredAt,
            expiresAt
        });
    }

    return offers;
};