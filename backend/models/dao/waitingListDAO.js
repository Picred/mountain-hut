import { dbAll, dbGet, dbRun } from '../../utils/dbHelpers.js';
import { getOfferExpiresAt, isOfferExpired } from '../../utils/waitingListRules.js';
import { inTransaction } from '../../utils/transactionQueue.js';
import { isId } from '../../utils/validator.js';
import { checkAvailability, validateRequirement, getUpdatedReservation } from './reservationDAO.js';

import BadRequestError from '../errors/BadRequestError.js';
import NotFoundError from '../errors/NotFoundError.js';
import ConflictError from '../errors/ConflictError.js';
import ForbiddenError from '../errors/ForbiddenError.js';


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
                strftime('%s', start_at) - strftime('%s', 'now') AS secondsUntilStart,
                is_open AS isOpen
            FROM slots
            WHERE slot_id = ?
        `, [slotId], connection);

        if (!slot) {
            throw new NotFoundError('SLOT_NOT_FOUND');
        }

        if (slot.secondsUntilStart < 7200) {
            throw new ConflictError('BOOKING_TOO_LATE');
        }

        if (!slot.isOpen) {
            throw new ConflictError('SLOT_CLOSED');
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
            start_at AS startAt,
            is_open AS isOpen
        FROM slots
        WHERE slot_id = ?
    `, [slotId], connection);

    // Do not generate offers for missing, closed or already started slots.
    if (!slot || !slot.isOpen || new Date(slot.startAt).getTime() <= now.getTime()) {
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

/**
 * Accepts a pending waiting list offer.
 *
 * The seats are already allocated (temporarily) to the reservation, so the
 * allocation is not recalculated: the status only changes from 'offered' to
 * 'confirmed'. The row in waiting_list_offers is kept as history.
 *
 * The offer must belong to the user, be still 'offered' and not expired
 * (an offer never lasts beyond the start of the slot).
 */
export const acceptOffer = async (reservationId, userId, now = new Date()) => {
    if (!isId(reservationId) || !isId(userId)) {
        throw new BadRequestError('INVALID_INPUT');
    }

    return inTransaction(async connection => {
        const reservation = await dbGet(`
            SELECT
                r.reservation_id AS reservationId,
                r.user_id AS userId,
                r.status,
                s.start_at AS startAt,
                o.expires_at AS expiresAt
            FROM reservations r
            JOIN slots s ON s.slot_id = r.slot_id
            LEFT JOIN waiting_list_offers o ON o.reservation_id = r.reservation_id
            WHERE r.reservation_id = ?
        `, [reservationId], connection);

        if (!reservation) {
            throw new NotFoundError('RESERVATION_NOT_FOUND');
        }

        if (reservation.userId !== userId) {
            throw new ForbiddenError('FORBIDDEN');
        }

        if (reservation.status !== 'offered' || !reservation.expiresAt) {
            throw new ConflictError('OFFER_NOT_PENDING');
        }

        // The job may not have cancelled the expired offer yet:
        // the deadline is checked here as well.
        if (
            isOfferExpired(reservation.expiresAt, now) ||
            new Date(reservation.startAt).getTime() <= now.getTime()
        ) {
            throw new ConflictError('OFFER_EXPIRED');
        }

        await dbRun(`
            UPDATE reservations
            SET status = 'confirmed'
            WHERE reservation_id = ? AND status = 'offered'
        `, [reservationId], connection);

        return getUpdatedReservation(reservationId, connection);
    });
};

// Cancels a waiting or offered reservation, releasing the seats of an offer.
const cancelPendingReservation = async (reservationId, connection) => {
    await dbRun(
        'DELETE FROM reservation_table WHERE reservation_id = ?',
        [reservationId],
        connection
    );
    await dbRun(`
        UPDATE reservations
        SET status = 'cancelled'
        WHERE reservation_id = ? AND status IN ('waiting', 'offered')
    `, [reservationId], connection);
};

/**
 * One run of the waiting list job, in a single transaction:
 *
 * 1. Slots already started: all their 'waiting' and 'offered' reservations are
 *    cancelled (and the offered seats released), without new offers or emails.
 * 2. Expired offers (of slots not started yet): the reservations are cancelled
 *    and their seats released.
 * 3. The waiting list of every future slot with 'waiting' reservations is
 *    processed: this gives the seats of the expired offers to the next parties,
 *    and also catches seats freed by operations that do not trigger the waiting
 *    list (e.g. a rearrangement of the tables by an employee).
 *
 * Returns the ids of the cancelled reservations and the offers created.
 * The emails of the new offers must be sent after the commit.
 */
export const runWaitingListMaintenance = async (now = new Date()) => {
    const nowIso = now.toISOString();

    return inTransaction(async connection => {
        // 1. Slots already started
        const startedRows = await dbAll(`
            SELECT r.reservation_id AS reservationId
            FROM reservations r
            JOIN slots s ON s.slot_id = r.slot_id
            WHERE r.status IN ('waiting', 'offered')
                AND s.start_at <= ?
            ORDER BY r.reservation_id
        `, [nowIso], connection);

        for (const row of startedRows) {
            await cancelPendingReservation(row.reservationId, connection);
        }

        // 2. Expired offers (slots not started, those were handled in step 1)
        const expiredRows = await dbAll(`
            SELECT r.reservation_id AS reservationId
            FROM reservations r
            JOIN waiting_list_offers o ON o.reservation_id = r.reservation_id
            WHERE r.status = 'offered'
                AND o.expires_at <= ?
            ORDER BY r.reservation_id
        `, [nowIso], connection);

        for (const row of expiredRows) {
            await cancelPendingReservation(row.reservationId, connection);
        }

        // 3. Waiting lists of the future open slots
        const slotRows = await dbAll(`
            SELECT DISTINCT r.slot_id AS slotId
            FROM reservations r
            JOIN slots s ON s.slot_id = r.slot_id
            WHERE r.status = 'waiting'
                AND s.start_at > ?
                AND s.is_open = 1
            ORDER BY r.slot_id
        `, [nowIso], connection);

        const offers = [];
        for (const { slotId } of slotRows) {
            offers.push(...await processWaitingList(slotId, connection, now));
        }

        return {
            closedReservationIds: startedRows.map(row => row.reservationId),
            expiredReservationIds: expiredRows.map(row => row.reservationId),
            offers
        };
    });
};

/**
 * Offers still pending (status 'offered', not expired) whose email has not
 * been sent yet, with the data needed for the email.
 */
export const getOffersToNotify = async (now = new Date()) => {
    const offers = await dbAll(`
        SELECT
            r.reservation_id AS reservationId,
            r.slot_id AS slotId,
            r.party_size AS partySize,
            o.offered_at AS offeredAt,
            o.expires_at AS expiresAt,
            s.start_at AS startAt,
            s.end_at AS endAt,
            u.name AS name,
            u.email AS email
        FROM waiting_list_offers o
        JOIN reservations r ON r.reservation_id = o.reservation_id
        JOIN slots s ON s.slot_id = r.slot_id
        JOIN users u ON u.user_id = r.user_id
        WHERE r.status = 'offered'
            AND o.email_sent_at IS NULL
            AND o.expires_at > ?
        ORDER BY o.offered_at, o.reservation_id
    `, [now.toISOString()]);

    for (const offer of offers) {
        offer.tableAllocation = await dbAll(`
            SELECT t.table_id AS tableId, t.table_code AS tableCode, rt.allocated_seats AS allocatedSeats
            FROM reservation_table rt
            JOIN slot_tables st ON st.slot_table_id = rt.slot_table_id
            JOIN tables t ON t.table_id = st.table_id
            WHERE rt.reservation_id = ?
            ORDER BY t.table_id
        `, [offer.reservationId]);
    }

    return offers;
};

// Saves the time the email of the offer was sent (only the first time).
export const markOfferNotified = (reservationId, sentAt = new Date()) => dbRun(`
    UPDATE waiting_list_offers
    SET email_sent_at = ?
    WHERE reservation_id = ? AND email_sent_at IS NULL
`, [sentAt.toISOString(), reservationId]);