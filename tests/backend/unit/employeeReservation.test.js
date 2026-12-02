import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../backend/db/db.js', () => ({
  default: {},
  DB_PATH: ':memory:',
}));
vi.mock('sqlite3', () => ({
  default: {
    OPEN_READWRITE: 2,
    Database: class { close(callback) { callback(null); } },
  },
}));
vi.mock('../../../backend/utils/dbHelpers.js', () => ({
  dbAll: vi.fn(),
  dbGet: vi.fn(),
  dbRun: vi.fn(),
}));
vi.mock('../../../backend/services/confirmation.js', () => ({
  sendBookingConfirmation: vi.fn(),
  sendChangesConfirmation: vi.fn(),
  sendCancellationConfirmation: vi.fn(),
}));
vi.mock('../../../backend/models/dao/confirmationDAO.js', () => ({
  getBookingConfirmationData: vi.fn(),
}));
vi.mock('../../../backend/models/dao/employeeReservationDAO.js', () => ({
  employeeUpdateReservation: vi.fn(),
  getReservationDetail: vi.fn(),
  getSlotFloor: vi.fn(),
  rearrangeSlotAllocations: vi.fn(),
}));

import { dbAll, dbGet, dbRun } from '../../../backend/utils/dbHelpers.js';
import { sendChangesConfirmation } from '../../../backend/services/confirmation.js';
import { getBookingConfirmationData } from '../../../backend/models/dao/confirmationDAO.js';
import * as employeeDAOMock from '../../../backend/models/dao/employeeReservationDAO.js';
import reservationRouter from '../../../backend/api/reservationRoutes.js';
import slotRouter from '../../../backend/api/slotRoutes.js';

const {
  employeeUpdateReservation,
  rearrangeSlotAllocations,
  getReservationDetail,
  getSlotFloor,
} = await vi.importActual('../../../backend/models/dao/employeeReservationDAO.js');

function handler(router, method, path) {
  const layer = router.stack.find((l) => l.route?.path === path && l.route.methods[method]);
  return layer.route.stack.at(-1).handle;
}

function fakeRes() {
  const res = {};
  res.status = vi.fn(() => res);
  res.json = vi.fn(() => res);
  return res;
}

/* ---------- in-memory database: slots 1 and 2, each with the same three tables ---------- */

const TABLES = [
  { tableId: 1, code: 'T1', seats: 4 },
  { tableId: 2, code: 'T2', seats: 4 },
  { tableId: 3, code: 'T3', seats: 2 },
];
const slotTableId = (slotId, tableId) => slotId * 10 + tableId;

let db;
let snapshot;

function resetDb() {
  db = {
    startedSlots: [],
    reservations: {
      1: { slotId: 1, userId: 3, partySize: 3, status: 'confirmed' },
      2: { slotId: 1, userId: null, partySize: 2, status: 'confirmed' },
      3: { slotId: 1, userId: 5, partySize: 2, status: 'cancelled' },
      4: { slotId: 2, userId: 4, partySize: 2, status: 'confirmed' },
      5: { slotId: 1, userId: 6, partySize: 2, status: 'waiting' },
    },
    allocations: {
      1: [{ tableId: 1, seats: 3 }],
      2: [{ tableId: 2, seats: 1 }, { tableId: 3, seats: 1 }],
      4: [{ tableId: 1, seats: 2 }],
    },
    requirements: {
      1: [
        { id: 7, peopleCount: 1, description: 'vegetarian', isAllergy: 0 },
        { id: 8, peopleCount: 1, description: 'gluten-free', isAllergy: 0 },
      ],
    },
    nextRequirementId: 9,
  };
}

const occupied = (slotId, tableId) => Object.entries(db.allocations)
  .filter(([id]) => db.reservations[id]?.status === 'confirmed' && db.reservations[id].slotId === slotId)
  .flatMap(([, allocation]) => allocation)
  .filter((entry) => entry.tableId === tableId)
  .reduce((sum, entry) => sum + entry.seats, 0);

const sortedAllocation = (id) =>
  [...(db.allocations[id] ?? [])].sort((a, b) => a.tableId - b.tableId);

function mockDb() {
  dbGet.mockImplementation(async (sql, params) => {
    const [id] = params;
    const reservation = db.reservations[id];
    const secondsUntilStart = (slotId) => (db.startedSlots.includes(slotId) ? -60 : 3600);

    if (sql.includes('secondsUntilStart') && sql.includes('FROM reservations r')) {
      return reservation && {
        reservationId: id, slotId: reservation.slotId, userId: reservation.userId,
        partySize: reservation.partySize, status: reservation.status,
        secondsUntilStart: secondsUntilStart(reservation.slotId),
      };
    }
    if (sql.includes('FROM slots')) {
      return [1, 2].includes(id) ? { slot_id: id, secondsUntilStart: secondsUntilStart(id) } : undefined;
    }
    if (sql.includes('reservation_id <> ?')) {
      const [userId, slotId, reservationId] = params;
      const duplicate = Object.entries(db.reservations).find(([otherId, r]) =>
        r.userId === userId && r.slotId === slotId && Number(otherId) !== reservationId
        && ['confirmed', 'waiting'].includes(r.status));
      return duplicate && { reservation_id: Number(duplicate[0]) };
    }
    if (sql.includes('SELECT reservation_id, slot_id, party_size, status')) {
      return reservation && {
        reservation_id: id, slot_id: reservation.slotId,
        party_size: reservation.partySize, status: reservation.status,
      };
    }
    if (sql.includes('createdByName')) {
      return reservation && {
        reservationId: id, slotId: reservation.slotId, partySize: reservation.partySize,
        status: reservation.status, userId: 3, userName: 'Mario Rossi',
      };
    }
    return undefined;
  });

  dbAll.mockImplementation(async (sql, [id]) => {
    if (sql.includes('AS totalSeats')) {
      return TABLES.map((table) => ({
        slotTableId: slotTableId(id, table.tableId), tableId: table.tableId, tableCode: table.code,
        totalSeats: table.seats, occupiedSeats: occupied(id, table.tableId),
      }));
    }
    if (sql.includes('AS occupied')) {
      return TABLES.map((table) => ({
        ...table, slotTableId: slotTableId(id, table.tableId), occupied: occupied(id, table.tableId),
      }));
    }
    if (sql.includes('st.table_id AS tableId')) {
      return sortedAllocation(id).map((entry) => ({
        ...entry, slotTableId: slotTableId(db.reservations[id].slotId, entry.tableId),
      }));
    }
    if (sql.includes('FROM reservation_requirements')) {
      return db.requirements[id] ?? [];
    }
    if (sql.includes('AS allocatedSeats')) {
      return sortedAllocation(id).map((entry) => ({
        tableId: entry.tableId,
        tableCode: TABLES.find((table) => table.tableId === entry.tableId).code,
        allocatedSeats: entry.seats,
      }));
    }
    return [];
  });

  dbRun.mockImplementation(async (sql, params) => {
    if (sql.includes('BEGIN')) {
      snapshot = structuredClone(db);
    } else if (sql.includes('ROLLBACK')) {
      db = snapshot;
    } else if (sql.includes('DELETE FROM reservation_table')) {
      db.allocations[params[0]] = [];
    } else if (sql.includes('INSERT INTO reservation_table')) {
      db.allocations[params[0]].push({ tableId: params[1] % 10, seats: params[2] });
    } else if (sql.includes('UPDATE reservations SET slot_id = ?, party_size')) {
      const [slotId, partySize, id] = params;
      Object.assign(db.reservations[id], { slotId, partySize });
    } else if (sql.includes('UPDATE reservation_requirements')) {
      const [peopleCount, description, isAllergy, id, reservationId] = params;
      db.requirements[reservationId] = db.requirements[reservationId]
        .map((r) => (r.id === id ? { id, peopleCount, description, isAllergy } : r));
    } else if (sql.includes('DELETE FROM reservation_requirements')) {
      const [id, reservationId] = params;
      db.requirements[reservationId] = db.requirements[reservationId].filter((r) => r.id !== id);
    } else if (sql.includes('INSERT INTO reservation_requirements')) {
      const [reservationId, peopleCount, description, isAllergy] = params;
      db.requirements[reservationId] = [
        ...(db.requirements[reservationId] ?? []),
        { id: db.nextRequirementId++, peopleCount, description, isAllergy },
      ];
    }
    return { changes: 1 };
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  resetDb();
  mockDb();
});

/* ---------- DAO ---------- */

describe('employeeUpdateReservation', () => {
  it('seats the new people at the current table first, then at the other free tables', async () => {
    const result = await employeeUpdateReservation(1, { partySize: 6 });

    expect(result.partySize).toBe(6);
    expect(result.tableAllocation).toEqual([
      { tableId: 1, tableCode: 'T1', allocatedSeats: 4 },
      { tableId: 2, tableCode: 'T2', allocatedSeats: 2 },
    ]);
    expect(result.overbookedTables).toEqual([]);
  });

  it('refuses a bigger party when there are not enough free seats and saves nothing', async () => {
    await expect(employeeUpdateReservation(1, { partySize: 10 }))
      .rejects.toThrow('NO_AVAILABILITY');

    expect(db.reservations[1].partySize).toBe(3);
    expect(db.allocations[1]).toEqual([{ tableId: 1, seats: 3 }]);
  });

  it('frees the seats automatically when a party at a single table gets smaller', async () => {
    const result = await employeeUpdateReservation(1, { partySize: 2 });

    expect(result.partySize).toBe(2);
    expect(db.allocations[1]).toEqual([{ tableId: 1, seats: 2 }]);
  });

  it('asks for the allocation when a party at more tables gets smaller', async () => {
    await expect(employeeUpdateReservation(2, { partySize: 1 }))
      .rejects.toThrow('ALLOCATION_REQUIRED');

    expect(db.reservations[2].partySize).toBe(2);
  });

  it.each([
    ['seats not matching the party size', [{ tableId: 1, seats: 2 }], 'ALLOCATION_MISMATCH'],
    ['more people at a table than its seats', [{ tableId: 3, seats: 3 }], 'TABLE_OVERBOOKED'],
    ['a table not in the slot', [{ tableId: 9, seats: 3 }], 'TABLE_NOT_IN_SLOT'],
    ['the same table twice', [{ tableId: 1, seats: 1 }, { tableId: 1, seats: 2 }], 'INVALID_INPUT'],
  ])('rejects an allocation with %s and saves nothing', async (_, allocation, error) => {
    await expect(employeeUpdateReservation(1, {
      allocation,
      requirements: { remove: [8] },
    })).rejects.toThrow(error);

    expect(db.allocations[1]).toEqual([{ tableId: 1, seats: 3 }]);
    expect(db.requirements[1]).toHaveLength(2);
  });

  it('moves the reservation to another slot and seats the party there automatically', async () => {
    const result = await employeeUpdateReservation(1, { slotId: 2 });

    expect(result.slotId).toBe(2);
    expect(result.tableAllocation).toEqual([{ tableId: 2, tableCode: 'T2', allocatedSeats: 3 }]);
    expect(db.reservations[1].slotId).toBe(2);
  });

  it.each([
    ['the new slot has started', () => db.startedSlots.push(2), {}, 'BOOKING_TOO_LATE'],
    ['the hiker is already booked in the new slot', () => { db.reservations[4].userId = 3; }, {}, 'ALREADY_BOOKED'],
    ['the new slot has not enough free seats', () => {}, { partySize: 9 }, 'NO_AVAILABILITY'],
  ])('refuses to move the reservation if %s', async (_, setup, changes, error) => {
    setup();

    await expect(employeeUpdateReservation(1, { slotId: 2, ...changes })).rejects.toThrow(error);

    expect(db.reservations[1]).toMatchObject({ slotId: 1, partySize: 3 });
    expect(db.allocations[1]).toEqual([{ tableId: 1, seats: 3 }]);
  });

  it('adds, updates and removes dietary requirements and allergies', async () => {
    const result = await employeeUpdateReservation(1, {
      requirements: {
        add: [{ peopleCount: 1, description: ' nut allergy ', isAllergy: true }],
        update: [{ id: 7, peopleCount: 2, description: 'vegan', isAllergy: false }],
        remove: [8],
      },
    });

    expect(db.requirements[1]).toEqual([
      { id: 7, peopleCount: 2, description: 'vegan', isAllergy: 0 },
      { id: 9, peopleCount: 1, description: 'nut allergy', isAllergy: 1 },
    ]);
    expect(result.tableAllocation).toEqual([{ tableId: 1, tableCode: 'T1', allocatedSeats: 3 }]);
  });

  it.each([
    ['cover more people than the party', { add: [{ peopleCount: 2, description: 'vegan', isAllergy: false }] }, 'INVALID_INPUT'],
    ['are not of the reservation', { remove: [99] }, 'REQUIREMENT_NOT_FOUND'],
  ])('rejects requirements that %s', async (_, requirements, error) => {
    await expect(employeeUpdateReservation(1, { requirements })).rejects.toThrow(error);

    expect(db.requirements[1]).toHaveLength(2);
  });

  it.each([
    ['a missing reservation', 99, 'RESERVATION_NOT_FOUND'],
    ['a cancelled reservation', 3, 'RESERVATION_NOT_EDITABLE'],
  ])('refuses to change %s', async (_, reservationId, error) => {
    await expect(employeeUpdateReservation(reservationId, { partySize: 1 })).rejects.toThrow(error);
  });

  it('refuses to change a reservation of a slot that has started', async () => {
    db.startedSlots.push(1);

    await expect(employeeUpdateReservation(1, { partySize: 4 })).rejects.toThrow('SLOT_ALREADY_STARTED');
    expect(db.reservations[1].partySize).toBe(3);
  });
});

describe('rearrangeSlotAllocations', () => {
  it('rearranges people across tables and returns only the reservations that changed', async () => {
    const result = await rearrangeSlotAllocations(1, [
      { reservationId: 1, tables: [{ tableId: 2, seats: 3 }] },
      { reservationId: 2, tables: [{ tableId: 3, seats: 1 }, { tableId: 2, seats: 1 }] },
    ]);

    expect(result).toEqual({ slotId: 1, changedReservationIds: [1], overbookedTables: [] });
    expect(db.allocations[1]).toEqual([{ tableId: 2, seats: 3 }]);
  });

  it.each([
    ['a reservation is listed twice', 1, [
      { reservationId: 1, tables: [{ tableId: 2, seats: 3 }] },
      { reservationId: 1, tables: [{ tableId: 1, seats: 3 }] },
    ], 'INVALID_INPUT'],
    ['a reservation is of another slot', 1, [{ reservationId: 4, tables: [{ tableId: 2, seats: 2 }] }], 'RESERVATION_NOT_IN_SLOT'],
    ['a reservation is not confirmed', 1, [{ reservationId: 5, tables: [{ tableId: 2, seats: 2 }] }], 'RESERVATION_NOT_EDITABLE'],
    ['the seats do not match a party size', 1, [{ reservationId: 1, tables: [{ tableId: 2, seats: 2 }] }], 'ALLOCATION_MISMATCH'],
    ['a table gets more people than its seats', 1, [{ reservationId: 1, tables: [{ tableId: 3, seats: 3 }] }], 'TABLE_OVERBOOKED'],
  ])('refuses the whole rearrangement if %s', async (_, slotId, moves, error) => {
    const valid = { reservationId: 2, tables: [{ tableId: 1, seats: 2 }] };

    await expect(rearrangeSlotAllocations(slotId, [valid, ...moves])).rejects.toThrow(error);

    expect(db.allocations[2]).toEqual([{ tableId: 2, seats: 1 }, { tableId: 3, seats: 1 }]);
  });

  it('refuses to rearrange a slot that has started', async () => {
    db.startedSlots.push(1);

    await expect(rearrangeSlotAllocations(1, [{ reservationId: 1, tables: [{ tableId: 2, seats: 3 }] }]))
      .rejects.toThrow('SLOT_ALREADY_STARTED');
  });
});

describe('getReservationDetail', () => {
  it('returns the guest name and phone for a reservation of a temporary hiker', async () => {
    dbGet.mockResolvedValueOnce({
      reservationId: 6, slotId: 1, startAt: '2028-06-01T10:00:00.000Z', endAt: '2028-06-01T12:00:00.000Z',
      partySize: 2, status: 'confirmed', createdAt: '2028-05-01T10:00:00.000Z',
      userId: null, guestName: 'Mark Rossi', guestPhone: '0123456789',
      createdById: 2, createdByName: 'Employee',
    });
    dbAll
      .mockResolvedValueOnce([{ id: 1, peopleCount: 1, description: 'peanuts', isAllergy: 1 }])
      .mockResolvedValueOnce([{ tableId: 1, tableCode: 'T1', allocatedSeats: 2 }]);

    await expect(getReservationDetail(6)).resolves.toEqual({
      reservationId: 6, slotId: 1, startAt: '2028-06-01T10:00:00.000Z', endAt: '2028-06-01T12:00:00.000Z',
      partySize: 2, status: 'confirmed', createdAt: '2028-05-01T10:00:00.000Z',
      createdBy: { userId: 2, name: 'Employee' },
      hiker: { userId: null, isGuest: true, name: 'Mark Rossi', email: null, phone: '0123456789', notes: null, emergencyContact: null },
      requirements: [{ id: 1, peopleCount: 1, description: 'peanuts', isAllergy: true }],
      tableAllocation: [{ tableId: 1, tableCode: 'T1', allocatedSeats: 2 }],
    });
  });

  it('returns the contacts of a registered hiker', async () => {
    dbGet.mockResolvedValueOnce({
      reservationId: 1, userId: 3, userName: 'Mario Rossi', userEmail: 'mario@example.com',
      userPhone: '3331234567', userNotes: 'arrives late', userEmergencyContact: 'Anna 3337654321',
    });
    dbAll.mockResolvedValue([]);

    const detail = await getReservationDetail(1);

    expect(detail.hiker).toEqual({
      userId: 3, isGuest: false, name: 'Mario Rossi', email: 'mario@example.com',
      phone: '3331234567', notes: 'arrives late', emergencyContact: 'Anna 3337654321',
    });
  });
});

describe('getSlotFloor', () => {
  it('returns who is seated at each table and the tables of each reservation', async () => {
    const slot = { slotId: 1, startAt: '2028-06-01T10:00:00.000Z', endAt: '2028-06-01T12:00:00.000Z', menu: null };
    dbGet.mockResolvedValueOnce(slot);
    dbAll
      .mockResolvedValueOnce([
        { slotTableId: 11, tableId: 1, code: 'T1', seats: 4, occupied: 5 },
        { slotTableId: 12, tableId: 2, code: 'T2', seats: 4, occupied: 0 },
      ])
      .mockResolvedValueOnce([
        { reservationId: 1, partySize: 5, status: 'confirmed', userId: 3, displayName: 'Mario Rossi', phone: '333' },
        { reservationId: 5, partySize: 2, status: 'waiting', userId: null, displayName: 'Mark Rossi', phone: '012' },
      ])
      .mockResolvedValueOnce([
        { reservationId: 1, id: 7, peopleCount: 1, description: 'peanuts', isAllergy: 1 },
      ])
      .mockResolvedValueOnce([
        { reservationId: 1, tableId: 1, tableCode: 'T1', seats: 5 },
      ]);

    await expect(getSlotFloor(1)).resolves.toEqual({
      slot,
      tables: [
        {
          tableId: 1, code: 'T1', seats: 4, bookedSeats: 5, remainingSeats: -1, overbooked: true,
          guests: [{ reservationId: 1, displayName: 'Mario Rossi', allocatedSeats: 5, hasRequirements: true, hasAllergy: true }],
        },
        { tableId: 2, code: 'T2', seats: 4, bookedSeats: 0, remainingSeats: 4, overbooked: false, guests: [] },
      ],
      reservations: [
        {
          reservationId: 1, displayName: 'Mario Rossi', phone: '333', isGuest: false, partySize: 5,
          status: 'confirmed', editable: true, hasRequirements: true, hasAllergy: true,
          requirements: [{ id: 7, peopleCount: 1, description: 'peanuts', isAllergy: true }],
          allocation: [{ tableId: 1, tableCode: 'T1', seats: 5 }],
        },
        {
          reservationId: 5, displayName: 'Mark Rossi', phone: '012', isGuest: true, partySize: 2,
          status: 'waiting', editable: false, hasRequirements: false, hasAllergy: false,
          requirements: [], allocation: [],
        },
      ],
    });
  });
});

/* ---------- routes ---------- */

const employee = { user_id: 2, role: 'employee' };
const hiker = { user_id: 3, role: 'hiker' };

describe('GET /api/reservations/:reservationId', () => {
  const getDetail = handler(reservationRouter, 'get', '/:reservationId');

  it('returns the detail of the reservation', async () => {
    employeeDAOMock.getReservationDetail.mockResolvedValue({ reservationId: 1 });
    const res = fakeRes();

    await getDetail({ user: employee, params: { reservationId: '1' } }, res);

    expect(employeeDAOMock.getReservationDetail).toHaveBeenCalledWith(1);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ reservationId: 1 });
  });
});

describe('PATCH /api/reservations/:reservationId (employee)', () => {
  const patchReservation = handler(reservationRouter, 'patch', '/:reservationId');

  it('lets the employee change slot, party size, requirements and tables and emails the hiker', async () => {
    employeeDAOMock.employeeUpdateReservation.mockResolvedValue({ reservationId: 1, partySize: 4 });
    getBookingConfirmationData.mockResolvedValue({ reservationId: 1, partySize: 3 });
    const body = {
      slotId: 2,
      partySize: 4,
      requirements: { add: [{ peopleCount: 1, description: 'vegan', isAllergy: false }] },
      allocation: [{ tableId: 1, seats: 4 }],
    };
    const res = fakeRes();

    await patchReservation({ user: employee, params: { reservationId: '1' }, body }, res);

    expect(employeeDAOMock.employeeUpdateReservation).toHaveBeenCalledWith(1, body);
    expect(sendChangesConfirmation).toHaveBeenCalledWith(1, { reservationId: 1, partySize: 3 }, true);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ reservationId: 1, partySize: 4 });
  });

  it.each([
    ['the hiker sends an allocation', hiker, { allocation: [{ tableId: 1, seats: 3 }] }, 'INVALID_INPUT'],
    ['the allocation is not a list', employee, { allocation: { tableId: 1, seats: 3 } }, 'INVALID_INPUT'],
  ])('rejects the request if %s', async (_, user, body, error) => {
    await expect(patchReservation({ user, params: { reservationId: '1' }, body }, fakeRes()))
      .rejects.toThrow(error);

    expect(employeeDAOMock.employeeUpdateReservation).not.toHaveBeenCalled();
    expect(sendChangesConfirmation).not.toHaveBeenCalled();
  });
});

describe('GET /api/slots/:slotId/floor', () => {
  const getFloor = handler(slotRouter, 'get', '/:slotId/floor');

  it('returns the floor of the slot', async () => {
    employeeDAOMock.getSlotFloor.mockResolvedValue({ tables: [], reservations: [] });
    const res = fakeRes();

    await getFloor({ params: { slotId: '1' } }, res);

    expect(employeeDAOMock.getSlotFloor).toHaveBeenCalledWith(1);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ tables: [], reservations: [] });
  });
});

describe('PUT /api/slots/:slotId/allocations', () => {
  const putAllocations = handler(slotRouter, 'put', '/:slotId/allocations');
  const moves = [
    { reservationId: 1, tables: [{ tableId: 2, seats: 3 }] },
    { reservationId: 2, tables: [{ tableId: 1, seats: 2 }] },
  ];

  it('saves the new seating, emails each moved party and returns the new floor', async () => {
    employeeDAOMock.rearrangeSlotAllocations.mockResolvedValue({
      slotId: 1, changedReservationIds: [1, 2], overbookedTables: [],
    });
    employeeDAOMock.getSlotFloor.mockResolvedValue({ tables: [], reservations: [] });
    getBookingConfirmationData.mockImplementation(async (reservationId) => ({ reservationId }));
    const res = fakeRes();

    await putAllocations({ params: { slotId: '1' }, body: { reservations: moves } }, res);

    expect(employeeDAOMock.rearrangeSlotAllocations).toHaveBeenCalledWith(1, moves);
    expect(sendChangesConfirmation.mock.calls).toEqual([
      [1, { reservationId: 1 }, true],
      [2, { reservationId: 2 }, true],
    ]);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      slotId: 1, changedReservationIds: [1, 2], overbookedTables: [],
      floor: { tables: [], reservations: [] },
    });
  });

  it.each([
    ['no reservations', '1', { reservations: [] }],
    ['a reservation without tables', '1', { reservations: [{ reservationId: 1 }] }],
    ['more than 200 reservations', '1', { reservations: Array.from({ length: 201 }, (_, i) => ({ reservationId: i + 1, tables: [] })) }],
  ])('rejects %s', async (_, slotId, body) => {
    await expect(putAllocations({ params: { slotId }, body }, fakeRes())).rejects.toThrow('INVALID_INPUT');

    expect(employeeDAOMock.rearrangeSlotAllocations).not.toHaveBeenCalled();
  });
});
