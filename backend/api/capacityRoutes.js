import { Router } from 'express';
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat.js';
import { isId, parseId, isValidDate as isDate } from '../utils/validator.js';

import ensureRole from '../middlewares/role-middleware.js';
import {
    listSlots,
    createSlot,
    modifySlot,
    addTablesToSlot,
    copyTablesToSlot,
    copyWeek
} from '../models/dao/capacityDAO.js';
import { listTables, createTable } from '../models/dao/tableDAO.js';
import BadRequestError from '../models/errors/BadRequestError.js';
import { notifySlotChanges } from '../services/slotChangesNotification.js';
import { notifyPendingOffers } from '../services/waitingListNotification.js';

dayjs.extend(customParseFormat);

const router = Router();

// only the employee defines slots and capacity
const employeeOnly = ensureRole('employee');

const MAX_TABLES_PER_REQUEST = 100;


// ISO 8601
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const isDateTime = value =>
    typeof value === 'string' &&
    ISO_DATE_TIME.test(value) &&
    isDate(value.slice(0, 10)) &&
    !Number.isNaN(Date.parse(value));



// GET /api/slots/capacity?from=YYYY-MM-DD&to=YYYY-MM-DD
router.get('/api/slots/capacity', employeeOnly, async (req, res) => {
    const { from, to } = req.query;

    if ((from !== undefined && !isDate(from)) || (to !== undefined && !isDate(to))) {
        throw new BadRequestError('INVALID_DATE');
    }
    if (from && to && from > to) {
        throw new BadRequestError('INVALID_DATE_RANGE');
    }

    const slots = await listSlots({ from, to });

    return res.status(200).json(slots);
});

// POST /api/slots
router.post('/api/slots', employeeOnly, async (req, res) => {
    const { startAt, endAt } = req.body ?? {};

    if (!isDateTime(startAt) || !isDateTime(endAt)) {
        throw new BadRequestError('INVALID_INPUT');
    }

    const slot = await createSlot(startAt, endAt);

    return res.status(201).json(slot);
});

// PATCH /api/slots/:id
router.patch('/api/slots/:id', employeeOnly, async (req, res) => {
    const slotId = parseId(req.params.id);
    const { startAt, endAt, tableIds } = req.body ?? {};

    if (
        !isId(slotId) ||
        (startAt === undefined &&
            endAt === undefined &&
            tableIds === undefined) ||
        (startAt !== undefined && !isDateTime(startAt)) ||
        (endAt !== undefined && !isDateTime(endAt)) ||
        (tableIds !== undefined && (
            !Array.isArray(tableIds) ||
            tableIds.length > MAX_TABLES_PER_REQUEST ||
            !tableIds.every(isId)
        ))
    ) {
        throw new BadRequestError('INVALID_INPUT');
    }

    const { slot, notifications } = await modifySlot(slotId, {
        startAt,
        endAt,
        tableIds
    });

    // Notify hikers only after the transaction has committed.
    void notifySlotChanges(notifications);
    void notifyPendingOffers();

    return res.status(200).json(slot);
});

// POST /api/slots/:id/tables
router.post('/api/slots/:id/tables', employeeOnly, async (req, res) => {
    const slotId = parseId(req.params.id);
    const { tableIds } = req.body ?? {};

    if (
        !isId(slotId) ||
        !Array.isArray(tableIds) ||
        tableIds.length === 0 ||
        tableIds.length > MAX_TABLES_PER_REQUEST ||
        !tableIds.every(isId)
    ) {
        throw new BadRequestError('INVALID_INPUT');
    }

    const slot = await addTablesToSlot(slotId, tableIds);

    return res.status(201).json(slot);
});

// POST /api/slots/:id/copy-tables
router.post('/api/slots/:id/copy-tables', employeeOnly, async (req, res) => {
    const slotId = parseId(req.params.id);
    const { fromSlotId } = req.body ?? {};

    if (!isId(slotId) || !isId(fromSlotId)) {
        throw new BadRequestError('INVALID_INPUT');
    }

    const slot = await copyTablesToSlot(slotId, fromSlotId);

    return res.status(201).json(slot);
});

// POST /api/slots/copy-week
router.post('/api/slots/copy-week', employeeOnly, async (req, res) => {
    const { fromDate, toDate } = req.body ?? {};
    // copyTables and copyMenu (default true) indicate whether tables and menu are copied too
    const copyTables = req.body?.copyTables === undefined ? true : req.body.copyTables;
    const copyMenu = req.body?.copyMenu === undefined ? true : req.body.copyMenu;

    if (
        !isDate(fromDate) ||
        !isDate(toDate) ||
        typeof copyTables !== 'boolean' ||
        typeof copyMenu !== 'boolean'
    ) {
        throw new BadRequestError('INVALID_INPUT');
    }

    const result = await copyWeek(fromDate, toDate, { copyTables, copyMenu });
    // Return 200 when every slot was skipped and nothing was created
    return res.status(result.created.length > 0 ? 201 : 200).json(result);
});

// GET /api/tables
router.get('/api/tables', employeeOnly, async (req, res) => {
    const tables = await listTables();

    return res.status(200).json(tables);
});

// POST /api/tables
router.post('/api/tables', employeeOnly, async (req, res) => {
    const { seats } = req.body ?? {};
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

    if (code === '' || code.length > 20 || !isId(seats) || seats > 100) {
        throw new BadRequestError('INVALID_INPUT');
    }

    const table = await createTable(code, seats);

    return res.status(201).json(table);
});

export default router;