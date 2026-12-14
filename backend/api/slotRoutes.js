import { Router } from 'express';
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat.js';
import { getSlotFloor, rearrangeSlotAllocations } from '../models/dao/employeeReservationDAO.js';
import { sendChangesConfirmation, sendCancellationConfirmation } from '../services/confirmation.js';
import { getBookingConfirmationData } from '../models/dao/confirmationDAO.js';
import ensureRole, { hasRole } from '../middlewares/role-middleware.js';
import {
    getSlotsByDate,
    getSecondsUntilStart,
    setSlotMenu,
    getPreviousMenus,
    closeSlot
} from '../models/dao/slotDAO.js';
import { getMealBySlotId, getMealsByDate } from '../models/dao/mealDAO.js';

import { checkAvailability } from '../models/dao/reservationDAO.js';
import BadRequestError from '../models/errors/BadRequestError.js';
import NotFoundError from '../models/errors/NotFoundError.js';
import { isString, isValidDate, isId, parseId } from '../utils/validator.js';
import { getAffectedReservations } from '../services/affectedReservations.js';


dayjs.extend(customParseFormat);

const router = Router();

// only the employee defines the menus
const employeeOnly = ensureRole('employee');
// only the warden can close a slot
const wardenOnly = ensureRole('warden');

const MAX_MENU_LENGTH = 2000;

/**
 * GET /api/slots?date=YYYY-MM-DD
 *
 * Returns the slots for the selected date, including
 * whether each slot can still be booked.
 */
router.get('/', async (req, res) => {
    const { date } = req.query;

    // Validate the date using the expected YYYY-MM-DD format.
    if (!isValidDate(date)) {
        throw new BadRequestError('INVALID_DATE');
    }

    const slots = await getSlotsByDate(date, hasRole(req.user, 'employee'));

    return res.status(200).json(slots);
});


/**
 * GET /api/slots/meals?date=YYYY-MM-DD
 *
 * Public endpoint: returns meal times and menus for bookable slots
 * (filtered by date if provided, otherwise all upcoming slots from today).
 */
router.get('/meals', async (req, res) => {
    const { date } = req.query;

    if (!isValidDate(date) || !isString(date))
        throw new BadRequestError('INVALID_DATE');

    const meals = await getMealsByDate(date);

    return res.status(200).json(meals);
});


/**
 * GET /api/slots/:slotId/availability?partySize=N
 *
 * Public check: tells whether a party can book the slot, based on the
 * free seats and the table layout, and how it would be seated.
 */
router.get('/:slotId/availability', async (req, res) => {
    const slotId = Number(req.params.slotId);
    const partySize = Number(req.query.partySize);

    if (
        !isId(slotId) ||
        !Number.isInteger(partySize) ||
        partySize <= 0
    ) {
        throw new BadRequestError('INVALID_INPUT');
    }

    const secondsUntilStart = await getSecondsUntilStart(slotId);

    if (secondsUntilStart === null) {
        throw new NotFoundError('SLOT_NOT_FOUND');
    }

    // Hikers book at least 2 hours before the slot starts, an employee until it starts.
    const minimumSeconds = hasRole(req.user, 'employee') ? 1 : 7200;
    const { available, tableAllocation } = secondsUntilStart >= minimumSeconds
        ? await checkAvailability(slotId, partySize)
        : { available: false, tableAllocation: [] };

    return res.status(200).json({
        slotId,
        partySize,
        available,
        tableAllocation: tableAllocation.map(table => ({
            tableId: table.tableId,
            tableCode: table.tableCode,
            allocatedSeats: table.allocatedSeats
        }))
    });
});

/**
 * GET /api/slots/menus
 *
 * Returns the menus already defined, to reuse (and change) them.
 */
router.get('/menus', employeeOnly, async (req, res) => {
    const menus = await getPreviousMenus();

    return res.status(200).json(menus);
});


/**
 * GET /api/slots/:slotId/menu
 *
 * Public endpoint: returns meal times and menu for a specific slot.
 */
router.get('/:slotId/menu', async (req, res) => {
    const slotId = parseId(req.params.slotId);

    if (!isId(slotId)) {
        throw new BadRequestError('INVALID_INPUT');
    }

    const meal = await getMealBySlotId(slotId);

    if (!meal) {
        throw new NotFoundError('SLOT_NOT_FOUND');
    }

    return res.status(200).json(meal);
});



/**
 * PUT /api/slots/:slotId/menu
 *
 * Sets the menu of a slot: free text with basic Markdown formatting
 * (**bold**, *italic*, lists and sub-items), rendered by the frontend.
 */
router.put('/:slotId/menu', employeeOnly, async (req, res) => {
    const slotId = parseId(req.params.slotId);
    const menu = typeof req.body?.menu === 'string' ? req.body.menu.trim() : '';

    if (!isId(slotId) || menu === '' || menu.length > MAX_MENU_LENGTH) {
        throw new BadRequestError('INVALID_INPUT');
    }

    const slot = await setSlotMenu(slotId, menu);

    return res.status(200).json(slot);
});

/**
 * DELETE /api/slots/:slotId/menu
 *
 * Removes the menu of a slot.
 */
router.delete('/:slotId/menu', employeeOnly, async (req, res) => {
    const slotId = parseId(req.params.slotId);

    if (!isId(slotId)) {
        throw new BadRequestError('INVALID_INPUT');
    }

    await setSlotMenu(slotId, null);

    return res.status(204).end();
});

const MAX_MOVES_PER_REQUEST = 200;

/**
 * GET /api/slots/:slotId/floor
 *
 * Employee only: data for the floor map of the slot, in a single call.
 * - tables[]: seats, booked/remaining seats and the guests seated there
 * - reservations[]: details of each reservation and the tables where its people are seated
 */
router.get('/:slotId/floor', employeeOnly, async (req, res) => {
    const slotId = parseId(req.params.slotId);

    if (!isId(slotId)) {
        throw new BadRequestError('INVALID_INPUT');
    }

    return res.status(200).json(await getSlotFloor(slotId));
});

/**
 * PUT /api/slots/:slotId/allocations
 *
 * Employee only: rearranges people across tables, all or nothing.
 * Body: { reservations: [{ reservationId, tables: [{ tableId, seats }] }] }
 * Each item is the FINAL seating of that reservation; the ones not listed do not move.
 */
router.put('/:slotId/allocations', employeeOnly, async (req, res) => {
    const slotId = parseId(req.params.slotId);
    const moves = req.body?.reservations;

    if (
        !isId(slotId) ||
        !Array.isArray(moves) ||
        moves.length === 0 ||
        moves.length > MAX_MOVES_PER_REQUEST ||
        !moves.every(move => isId(move?.reservationId) && Array.isArray(move?.tables))
    ) {
        throw new BadRequestError('INVALID_INPUT');
    }

    // Retrieve the previous booking details for each affected reservation.
    const previousBookings = new Map();

    for (const move of moves) {
        const reservationId = move?.reservationId;

        if (!Number.isInteger(reservationId) || reservationId <= 0) continue;

        if (previousBookings.has(reservationId)) continue

        try {
            previousBookings.set(
                reservationId,
                await getBookingConfirmationData(reservationId)
            );
        } catch (err) {
            console.error(
                `[mail] previous details of reservation ${reservationId} not retrieved:`,
                err.message
            );
        }
    }

    const result = await rearrangeSlotAllocations(slotId, moves);

    // Notify only the hikers whose table allocation has changed.
    for (const reservationId of result.changedReservationIds) {
        void sendChangesConfirmation(
            reservationId,
            previousBookings.get(reservationId),
            true
        );
    }

    // The new floor is returned so the frontend does not need another call.
    return res.status(200).json({ ...result, floor: await getSlotFloor(slotId) });
});

/**
 * PUT /:slotId/close
 * Closes an existing slot and cancels all its active reservations,
 * preserving reservation history.
 */
router.put('/:slotId/close', wardenOnly, async (req, res) => {
    const slotId = parseId(req.params.slotId);

    if (!isId(slotId)) {
        throw new BadRequestError('INVALID_INPUT');
    }

    const cancelledReservationIds = await closeSlot(slotId);

    // Notify registered hikers after the transaction has committed.
    for (const reservationId of cancelledReservationIds) {
        void sendCancellationConfirmation(
            reservationId,
            true,
            'The meal slot has been closed due to service unavailability.'
        );
    }

    return res.sendStatus(204);
});


/**
 * GET /:slotId/affected-reservations
 *
 * Returns which reservations will be affected if the slot is closed.
 * This is used by wardens to see the impact before proceeding with closure.
 *
 * Returns a list of reservation IDs and details that will be cancelled
 * when the slot is closed.
 */
router.get('/:slotId/affected-reservations', wardenOnly, async (req, res) => {
    const slotId = parseId(req.params.slotId);

    const affectedReservations = await getAffectedReservations(slotId);

    return res.status(200).json({
        slotId,
        affectedReservations,
        count: affectedReservations.length,
        message: 'These are the reservations that will be affected if the slot is closed.'
    });
});

export default router;
