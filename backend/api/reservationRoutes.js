import { Router } from 'express';
import crypto from 'node:crypto';
import { makeReservation, updateReservation, cancelReservation } from '../models/dao/reservationDAO.js';
import { joinWaitingList, acceptOffer } from '../models/dao/waitingListDAO.js';
import { notifyPendingOffers } from '../services/waitingListNotification.js';
import { hashPassword } from '../models/dao/authenticationDAO.js';
import { sendBookingConfirmation, sendChangesConfirmation, sendCancellationConfirmation } from '../services/confirmation.js';
import { getBookingConfirmationData } from '../models/dao/confirmationDAO.js';
import BadRequestError from '../models/errors/BadRequestError.js';
import UnauthorizedError from '../models/errors/UnauthorizedError.js';
import ensureRole, { hasRole } from '../middlewares/role-middleware.js';
import {
    employeeUpdateReservation,
    getReservationDetail
} from '../models/dao/employeeReservationDAO.js';
import { isId, isNonEmptyString} from '../utils/validator.js';

const router = Router();


/**
 * Reads the hiker an employee is booking for:
 * - { userId }: a registered hiker
 * - { name, email, phone, emergency_contact, notes}: a new hiker, registered with the reservation with a random
 *   password, that must be changed at the first login (emergency_contact and notes are optional fields)
 * - { name, phone? }: a temporary hiker, who cannot log in
 */
const readHiker = async (hiker, employeeId) => {
    if (!hiker || typeof hiker !== 'object' || Array.isArray(hiker)) {
        throw new BadRequestError('INVALID_INPUT');
    }

    if (hiker.userId !== undefined) {
        if (!Number.isInteger(hiker.userId) || hiker.userId <= 0) {
            throw new BadRequestError('INVALID_INPUT');
        }
        return { userId: hiker.userId, byEmployee: { employeeId } };
    }

    if (hiker.email !== undefined) {
        const { name, email, phone, emergency_contact, notes } = hiker;
        const emergencyContact = typeof emergency_contact === 'string'
            ? emergency_contact.trim() || null
            : null;

        const userNotes = typeof notes === 'string'
            ? notes.trim() || null
            : null;
        if (![name, email, phone].every(isNonEmptyString)) {
            throw new BadRequestError('INVALID_INPUT');
        }
        const password = crypto.randomBytes(9).toString('base64url');
        const { salt, passwordHash } = await hashPassword(password);
        return {
            userId: null,
            temporaryPassword: password,
            byEmployee: {
                employeeId,
                newHiker: { name: name.trim(), email: email.trim(), phone: phone.trim(), salt, passwordHash, emergencyContact, userNotes }
            }
        };
    }

    if (!isNonEmptyString(hiker.name) || (hiker.phone !== undefined && typeof hiker.phone !== 'string')) {
        throw new BadRequestError('INVALID_INPUT');
    }
    return {
        userId: null,
        byEmployee: { employeeId, guest: { name: hiker.name.trim(), phone: hiker.phone?.trim() || null } }
    };
};

/**
 * POST /api/reservations
 *
 * Creates a confirmed table reservation for an authenticated hiker,
 * or for the hiker given in the body when the user is an employee.
 */
router.post('/', async (req, res) => {
    // The authenticated user is provided by the authentication middleware.
    const userId = req.user?.user_id;

    if (!userId) {
        throw new UnauthorizedError('UNAUTHORIZED');
    }

    const { slotId, partySize, requirements, hiker } = req.body ?? {};

    // Validate the reservation data.
    if (
        !isId(slotId) ||
        !Number.isInteger(partySize) ||
        partySize <= 0
    ) {
        throw new BadRequestError('INVALID_INPUT');
    }

    let reservation;
    if (hasRole(req.user, 'employee')) {
        const booking = await readHiker(hiker, userId);
        reservation = await makeReservation(slotId, booking.userId, partySize, requirements, booking.byEmployee);
        if (booking.temporaryPassword) {
            reservation.temporaryPassword = booking.temporaryPassword;
        }
    } else {
        reservation = requirements === undefined
            ? await makeReservation(slotId, userId, partySize)
            : await makeReservation(slotId, userId, partySize, requirements);
    }
    // no await!!
    void sendBookingConfirmation(reservation.reservationId);

    return res.status(201).json(reservation);
});

/**
 * POST /api/reservations/waiting-list
 *
 * Allows an authenticated hiker to join the waiting list
 * when the selected slot cannot accommodate their party.
 */
router.post('/waiting-list', ensureRole('hiker'), async (req, res) => {
    const userId = req.user.user_id;
    const { slotId, partySize, requirements } = req.body ?? {};

    const reservation = await joinWaitingList(
        slotId,
        userId,
        partySize,
        requirements
    );

    return res.status(201).json(reservation);
});

/**
 * POST /api/reservations/:reservationId/accept-offer
 *
 * The hiker accepts a pending waiting list offer: the temporarily reserved
 * seats become a confirmed reservation.
 */
router.post('/:reservationId/accept-offer', ensureRole('hiker'), async (req, res) => {
    const reservationId = Number(req.params.reservationId);

    if (!Number.isInteger(reservationId) || reservationId <= 0) {
        throw new BadRequestError('INVALID_INPUT');
    }

    const reservation = await acceptOffer(reservationId, req.user.user_id);

    // no await: the reservation is already committed
    void sendBookingConfirmation(reservation.reservationId);

    return res.status(200).json(reservation);
});

/**
 * GET /api/reservations/:reservationId
 *
 * Employee only: full detail of a reservation (hiker, contacts, requirements, tables).
 */
router.get('/:reservationId', ensureRole('employee'), async (req, res) => {
    const reservationId = Number(req.params.reservationId);

    if (!Number.isInteger(reservationId) || reservationId <= 0) {
        throw new BadRequestError('INVALID_INPUT');
    }

    return res.status(200).json(await getReservationDetail(reservationId));
});

/**
 * PATCH /api/reservations/:reservationId
 *
 * Hiker: updates their own reservation (slotId, partySize, requirements).
 * Employee: updates any confirmed reservation (slotId, partySize, requirements, allocation).
 */
router.patch('/:reservationId', async (req, res) => {
    const userId = req.user?.user_id;
    const reservationId = Number(req.params.reservationId);

    if (!userId) {
        throw new UnauthorizedError('UNAUTHORIZED');
    }

    if (!Number.isInteger(reservationId) || reservationId <= 0) {
        throw new BadRequestError('INVALID_INPUT');
    }

    const { slotId, partySize, requirements, allocation } = req.body ?? {};
    const isEmployee = hasRole(req.user, 'employee');

    if (slotId !== undefined && (!Number.isInteger(slotId) || slotId <= 0)) {
        throw new BadRequestError('INVALID_INPUT');
    }

    if (partySize !== undefined && (!Number.isInteger(partySize) || partySize <= 0)) {
        throw new BadRequestError('INVALID_INPUT');
    }

    if (requirements !== undefined) {
        if (!requirements || typeof requirements !== 'object' || Array.isArray(requirements)) {
            throw new BadRequestError('INVALID_INPUT');
        }

        const { add, update, remove } = requirements;

        if (
            (add !== undefined && !Array.isArray(add)) ||
            (update !== undefined && !Array.isArray(update)) ||
            (remove !== undefined && !Array.isArray(remove))
        ) {
            throw new BadRequestError('INVALID_INPUT');
        }
    }

    // The allocation (which table each person sits at) is decided by the employee only.
    if (allocation !== undefined && (!isEmployee || !Array.isArray(allocation))) {
        throw new BadRequestError('INVALID_INPUT');
    }

    if (
        slotId === undefined &&
        partySize === undefined &&
        requirements === undefined &&
        allocation === undefined
    ) {
        throw new BadRequestError('INVALID_INPUT');
    }

    // Retrieve the booking details before applying the changes.
    let previousBooking = null;

    try {
        previousBooking = await getBookingConfirmationData(reservationId);
    } catch (err) {
        console.error(
            `[mail] previous details of reservation ${reservationId} not retrieved:`,
            err.message
        );
    }

    const reservation = isEmployee
        ? await employeeUpdateReservation(reservationId, { slotId, partySize, requirements, allocation })
        : await updateReservation(reservationId, userId, { slotId, partySize, requirements });

    // Notify the hiker only if the booking details have actually changed.
    void sendChangesConfirmation(
        reservation.reservationId,
        previousBooking,
        isEmployee
    );

    // Offers created by the waiting list (seats released in the original slot).
    void notifyPendingOffers();

    return res.status(200).json(reservation);
});

/**
 * DELETE /api/reservations/:reservationId
 *
 * Hiker: cancels their own reservation.
 * Warden: cancels any reservation.
 */
router.delete('/:reservationId', ensureRole('hiker', 'warden'), async (req, res) => {
    const userId = req.user?.user_id;
    const reservationId = Number(req.params.reservationId);

    if (!userId) {
        throw new UnauthorizedError('UNAUTHORIZED');
    }

    if (!Number.isInteger(reservationId) || reservationId <= 0) {
        throw new BadRequestError('INVALID_INPUT');
    }

    const isWarden = hasRole(req.user, 'warden');
    const reason = isWarden && typeof req.body?.reason === 'string' ? req.body.reason : '';

    const { previousStatus, ...reservation } = await cancelReservation(
        reservationId,
        userId,
        isWarden
    );

    // Send a cancellation confirmation only for confirmed reservations.
    if (previousStatus === 'confirmed') {
        void sendCancellationConfirmation(
            reservation.reservationId,
            isWarden,
            reason
        );
    }

    // Offers created by the waiting list (seats released by the cancellation).
    void notifyPendingOffers();

    return res.status(200).json(reservation);
});

export default router;