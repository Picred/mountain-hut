import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock db.js to prevent opening a real SQLite connection at import time.
vi.mock('../../../backend/db/db.js', () => ({
    DB_PATH: ':memory:',
    default: {
        run: vi.fn(),
        get: vi.fn(),
        all: vi.fn(),
        close: vi.fn((cb) => cb?.(null)),
    },
}));

// Mock database helpers: no real database access.
vi.mock('../../../backend/utils/dbHelpers.js', () => ({
    dbAll: vi.fn(),
    dbGet: vi.fn(),
    dbRun: vi.fn(),
}));

// Mock DAO for Service and Route tests.
vi.mock('../../../backend/models/dao/hikeDAO.js', () => ({
    createHike: vi.fn(),
    getActiveHikes: vi.fn(),
    getMissingHikes: vi.fn(),
    confirmSafeArrival: vi.fn(),
    getHikersHikes: vi.fn(),
    getOverdueHikes: vi.fn(),
    getOverdueHikeDetail: vi.fn(),
}));

import { dbAll, dbGet } from '../../../backend/utils/dbHelpers.js';
import {
    getOverdueHikes as getOverdueHikesMock,
    getOverdueHikeDetail as getOverdueHikeDetailMock,
} from '../../../backend/models/dao/hikeDAO.js';
import {
    listOverdueHikes,
    getOverdueHike,
} from '../../../backend/services/hikeService.js';
import { MAX_ALERTS } from '../../../backend/utils/missingHikeRules.js';
import BadRequestError from '../../../backend/models/errors/BadRequestError.js';
import NotFoundError from '../../../backend/models/errors/NotFoundError.js';
import ConflictError from '../../../backend/models/errors/ConflictError.js';
import ForbiddenError from '../../../backend/models/errors/ForbiddenError.js';
import hikeRouter from '../../../backend/api/hikeRoutes.js';

// Load real DAO implementation for isolated DAO tests.
const { getOverdueHikes, getOverdueHikeDetail } = await vi.importActual(
    '../../../backend/models/dao/hikeDAO.js'
);

const NOW = '2027-07-15T18:00:00.000Z';

const makeOverdueSummaryRow = (overrides = {}) => ({
    hikeId: 1,
    destination: 'Monte Viso',
    scheduledDeparture: '2027-07-15T08:00:00.000Z',
    expectedArrival: '2027-07-15T15:00:00.000Z',
    partySize: 3,
    userId: 10,
    hikerName: 'Mario Rossi',
    hikerPhone: '+393330000000',
    alertNumber: 1,
    lastAlertAt: '2027-07-15T17:00:00.000Z',
    ...overrides,
});

const makeDetailedHikeRow = (overrides = {}) => ({
    hikeId: 1,
    destination: 'Monte Viso',
    route: 'Pian del Re - Summit',
    scheduledDeparture: '2027-07-15T08:00:00.000Z',
    expectedArrival: '2027-07-15T15:00:00.000Z',
    partySize: 3,
    status: 'scheduled',
    createdAt: '2027-07-14T10:00:00.000Z',
    userId: 10,
    hikerName: 'Mario Rossi',
    hikerEmail: 'mario@example.com',
    hikerPhone: '+393330000000',
    hikerNotes: 'Registered mountain guide',
    hikerEmergencyContact: 'Anna Rossi: +393339999999',
    ...overrides,
});

function fakeRes() {
    const res = {};
    res.status = vi.fn(() => res);
    res.json = vi.fn(() => res);
    res.end = vi.fn(() => res);
    return res;
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW));
});

afterEach(() => {
    vi.useRealTimers();
});

// ============================================================
// DAO: getOverdueHikes
// ============================================================

describe('getOverdueHikes DAO', () => {
    it('queries scheduled hikes whose expected arrival is strictly before now', async () => {
        dbAll.mockResolvedValueOnce([]);

        const result = await getOverdueHikes();

        expect(result).toEqual([]);
        expect(dbAll).toHaveBeenCalledTimes(1);

        const [query, params] = dbAll.mock.calls[0];
        expect(query).toMatch(/h\.status\s*=\s*'scheduled'/i);
        expect(query).toMatch(/h\.expected_arrival\s*<\s*\?/i);
        expect(query).toMatch(/ORDER BY\s+h\.expected_arrival\s+ASC/i);
        expect(params).toEqual([NOW]);
    });

    it('maps overdue hike rows including hikes with no alerts yet', async () => {
        dbAll.mockResolvedValueOnce([
            makeOverdueSummaryRow(),
            makeOverdueSummaryRow({
                hikeId: 2,
                destination: 'Lake Chiaretto',
                partySize: 1,
                userId: 11,
                hikerName: 'Giulia Bianchi',
                hikerPhone: '+393331111111',
                alertNumber: 0,
                lastAlertAt: undefined,
            }),
        ]);

        const result = await getOverdueHikes();

        expect(result).toEqual([
            {
                hikeId: 1,
                destination: 'Monte Viso',
                scheduledDeparture: '2027-07-15T08:00:00.000Z',
                expectedArrival: '2027-07-15T15:00:00.000Z',
                partySize: 3,
                hiker: {
                    userId: 10,
                    name: 'Mario Rossi',
                    phone: '+393330000000',
                },
                alertNumber: 1,
                lastAlertAt: '2027-07-15T17:00:00.000Z',
            },
            {
                hikeId: 2,
                destination: 'Lake Chiaretto',
                scheduledDeparture: '2027-07-15T08:00:00.000Z',
                expectedArrival: '2027-07-15T15:00:00.000Z',
                partySize: 1,
                hiker: {
                    userId: 11,
                    name: 'Giulia Bianchi',
                    phone: '+393331111111',
                },
                alertNumber: 0,
                lastAlertAt: null,
            },
        ]);
    });

    it('propagates database errors', async () => {
        const error = new Error('DB query failed');
        dbAll.mockRejectedValueOnce(error);

        await expect(getOverdueHikes()).rejects.toBe(error);
    });
});

// ============================================================
// DAO: getOverdueHikeDetail
// ============================================================

describe('getOverdueHikeDetail DAO', () => {
    const mockDetailQueries = ({ passages = [], members = [], alerts = [] } = {}) => {
        dbAll.mockImplementation(async (query) => {
            if (/FROM\s+hike_passages/i.test(query)) return passages;
            if (/FROM\s+hike_members/i.test(query)) return members;
            if (/FROM\s+hike_alerts/i.test(query)) return alerts;
            return [];
        });
    };

    it('returns full hike, hiker, passages, members, and alert history for an overdue hike', async () => {
        dbGet.mockResolvedValueOnce(makeDetailedHikeRow());
        mockDetailQueries({
            passages: [
                { hikeId: 1, name: 'Lago Fiorenza' },
                { hikeId: 1, name: 'Quintino Sella hut' },
            ],
            members: [
                { hikeId: 1, name: 'Luca Verdi', phone: '+393332222222' },
                { hikeId: 1, name: 'Sara Neri', phone: null },
            ],
            alerts: [
                {
                    alertNumber: 1,
                    createdAt: '2027-07-15T17:00:00.000Z',
                    emailSentAt: '2027-07-15T17:01:00.000Z',
                },
                {
                    alertNumber: 2,
                    createdAt: '2027-07-15T18:00:00.000Z',
                    emailSentAt: null,
                },
            ],
        });

        const result = await getOverdueHikeDetail(1);

        expect(dbGet).toHaveBeenCalledWith(expect.stringMatching(/WHERE\s+h\.hike_id\s*=\s*\?/i), [1]);
        expect(result).toEqual({
            hikeId: 1,
            destination: 'Monte Viso',
            route: 'Pian del Re - Summit',
            passages: ['Lago Fiorenza', 'Quintino Sella hut'],
            scheduledDeparture: '2027-07-15T08:00:00.000Z',
            expectedArrival: '2027-07-15T15:00:00.000Z',
            partySize: 3,
            members: [
                { name: 'Luca Verdi', phone: '+393332222222' },
                { name: 'Sara Neri', phone: null },
            ],
            status: 'scheduled',
            createdAt: '2027-07-14T10:00:00.000Z',
            isOverdue: true,
            hiker: {
                userId: 10,
                name: 'Mario Rossi',
                email: 'mario@example.com',
                phone: '+393330000000',
                notes: 'Registered mountain guide',
                emergencyContact: 'Anna Rossi: +393339999999',
            },
            alertNumber: 2,
            lastAlertAt: '2027-07-15T18:00:00.000Z',
            alerts: [
                {
                    alertNumber: 1,
                    createdAt: '2027-07-15T17:00:00.000Z',
                    emailSentAt: '2027-07-15T17:01:00.000Z',
                },
                {
                    alertNumber: 2,
                    createdAt: '2027-07-15T18:00:00.000Z',
                    emailSentAt: null,
                },
            ],
        });
    });

    it('defaults alertNumber to 0 and lastAlertAt to null when no alerts exist yet', async () => {
        dbGet.mockResolvedValueOnce(
            makeDetailedHikeRow({
                hikerNotes: undefined,
                hikerEmergencyContact: undefined,
            })
        );
        mockDetailQueries({ alerts: [] });

        const result = await getOverdueHikeDetail(1);

        expect(result.alertNumber).toBe(0);
        expect(result.lastAlertAt).toBeNull();
        expect(result.alerts).toEqual([]);
        expect(result.hiker.notes).toBeNull();
        expect(result.hiker.emergencyContact).toBeNull();
    });

    it('throws NotFoundError when the hike does not exist', async () => {
        dbGet.mockResolvedValueOnce(undefined);

        await expect(getOverdueHikeDetail(99)).rejects.toThrow(NotFoundError);
        await expect(getOverdueHikeDetail(99)).rejects.toMatchObject({ message: 'HIKE_NOT_FOUND' });
        expect(dbAll).not.toHaveBeenCalled();
    });

    it.each([
        ['returned status', { status: 'returned' }],
        ['cancelled status', { status: 'cancelled' }],
        ['expectedArrival equal to now', { expectedArrival: NOW }],
        ['expectedArrival in the future', { expectedArrival: '2027-07-15T19:00:00.000Z' }],
    ])('throws ConflictError(HIKE_NOT_OVERDUE) when hike has %s', async (_label, overrides) => {
        dbGet.mockResolvedValueOnce(makeDetailedHikeRow(overrides));

        const error = await getOverdueHikeDetail(1).catch((err) => err);

        expect(error).toBeInstanceOf(ConflictError);
        expect(error.message).toBe('HIKE_NOT_OVERDUE');
        expect(dbAll).not.toHaveBeenCalled();
    });
});

// ============================================================
// SERVICE: listOverdueHikes & getOverdueHike
// ============================================================

describe('listOverdueHikes service', () => {
    it('adds totalAlerts to every overdue hike returned by the DAO', async () => {
        const summaries = [
            { hikeId: 1, destination: 'Monte Viso', alertNumber: 0 },
            { hikeId: 2, destination: 'Monte Rosa', alertNumber: 3 },
        ];
        getOverdueHikesMock.mockResolvedValueOnce(summaries);

        const result = await listOverdueHikes();

        expect(getOverdueHikesMock).toHaveBeenCalledOnce();
        expect(result).toEqual([
            { hikeId: 1, destination: 'Monte Viso', alertNumber: 0, totalAlerts: MAX_ALERTS },
            { hikeId: 2, destination: 'Monte Rosa', alertNumber: 3, totalAlerts: MAX_ALERTS },
        ]);
    });

    it('returns an empty array when there are no overdue hikes', async () => {
        getOverdueHikesMock.mockResolvedValueOnce([]);

        await expect(listOverdueHikes()).resolves.toEqual([]);
    });

    it('propagates DAO errors', async () => {
        const error = new Error('Database error');
        getOverdueHikesMock.mockRejectedValueOnce(error);

        await expect(listOverdueHikes()).rejects.toBe(error);
    });
});

describe('getOverdueHike service', () => {
    it('parses a numeric string ID and attaches totalAlerts to the hike detail', async () => {
        const detail = { hikeId: 7, destination: 'Monte Viso', alertNumber: 2, alerts: [] };
        getOverdueHikeDetailMock.mockResolvedValueOnce(detail);

        const result = await getOverdueHike('7');

        expect(getOverdueHikeDetailMock).toHaveBeenCalledWith(7);
        expect(result).toEqual({ ...detail, totalAlerts: MAX_ALERTS });
    });

    it.each(['0', '-3', '1.5', 'abc', '', undefined])(
        'throws BadRequestError(INVALID_INPUT) for invalid hikeId: %s',
        async (invalidId) => {
            const error = await getOverdueHike(invalidId).catch((err) => err);

            expect(error).toBeInstanceOf(BadRequestError);
            expect(error.message).toBe('INVALID_INPUT');
            expect(getOverdueHikeDetailMock).not.toHaveBeenCalled();
        }
    );

    it.each([
        ['NotFoundError', new NotFoundError('HIKE_NOT_FOUND')],
        ['ConflictError', new ConflictError('HIKE_NOT_OVERDUE')],
    ])('propagates %s from the DAO', async (_label, daoError) => {
        getOverdueHikeDetailMock.mockRejectedValueOnce(daoError);

        await expect(getOverdueHike('1')).rejects.toBe(daoError);
    });
});

// ============================================================
// ROUTES: warden emergency details endpoints
// ============================================================

describe('Warden overdue hikes routes', () => {
    const overdueRoute = hikeRouter.stack.find(
        (layer) => layer.route?.path === '/overdue' && layer.route.methods.get
    );
    const detailRoute = hikeRouter.stack.find(
        (layer) => layer.route?.path === '/:hikeId' && layer.route.methods.get
    );

    it('protects GET /api/hikes/overdue so only wardens can access it', async () => {
        expect(overdueRoute).toBeDefined();

        const stack = overdueRoute.route.stack;
        const roleMiddleware = stack.at(-2).handle;
        const handler = stack.at(-1).handle;

        // Rejects employee and hiker
        for (const role of ['employee', 'hiker']) {
            const next = vi.fn();
            roleMiddleware({ user: { role } }, {}, next);
            expect(next).toHaveBeenCalledWith(expect.any(ForbiddenError));
        }

        // Allows warden
        const wardenNext = vi.fn();
        roleMiddleware({ user: { role: 'warden' } }, {}, wardenNext);
        expect(wardenNext).toHaveBeenCalledWith();

        // Returns 200 with overdue list
        getOverdueHikesMock.mockResolvedValueOnce([{ hikeId: 1, alertNumber: 1 }]);
        const res = fakeRes();
        await handler({ user: { role: 'warden' } }, res);

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith([
            { hikeId: 1, alertNumber: 1, totalAlerts: MAX_ALERTS },
        ]);
    });

    it('protects GET /api/hikes/:hikeId so only wardens can access it and returns hike details', async () => {
        expect(detailRoute).toBeDefined();

        const stack = detailRoute.route.stack;
        const roleMiddleware = stack.at(-2).handle;
        const handler = stack.at(-1).handle;

        // Rejects employee and hiker
        for (const role of ['employee', 'hiker']) {
            const next = vi.fn();
            roleMiddleware({ user: { role } }, {}, next);
            expect(next).toHaveBeenCalledWith(expect.any(ForbiddenError));
        }

        // Allows warden
        const wardenNext = vi.fn();
        roleMiddleware({ user: { role: 'warden' } }, {}, wardenNext);
        expect(wardenNext).toHaveBeenCalledWith();

        // Returns 200 with full detail
        getOverdueHikeDetailMock.mockResolvedValueOnce({ hikeId: 1, alertNumber: 2, alerts: [] });
        const res = fakeRes();
        await handler({ user: { role: 'warden' }, params: { hikeId: '1' } }, res);

        expect(getOverdueHikeDetailMock).toHaveBeenCalledWith(1);
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith({
            hikeId: 1,
            alertNumber: 2,
            alerts: [],
            totalAlerts: MAX_ALERTS,
        });
    });
});