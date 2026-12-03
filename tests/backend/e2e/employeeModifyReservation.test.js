import request from 'supertest';
import { execFileSync } from 'node:child_process';
import { beforeAll, describe, expect, it } from 'vitest';

const BACKEND_URL = 'http://localhost:3002';

const T1 = 1; // 4 seats
const T2 = 2; // 4 seats
const T3 = 3; // 6 seats
const T4 = 4; // 2 seats

let counter = 0;

function futureIso(dayOffset, hours, minutes = 0) {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hours, minutes, 0, 0);
  return d.toISOString();
}

async function loginAs(email, password = 'password') {
  const agent = request.agent(BACKEND_URL);
  const res = await agent.post('/api/sessions').send({ email, password });
  expect(res.status).toBe(201);
  return agent;
}

const loginEmployee = () => loginAs('employee@mountainhut.test');
const loginAnna = () => loginAs('anna@mountainhut.test');

async function createSlot(employee, tableIds = [T1, T2, T3]) {
  counter += 1;
  const startAt = futureIso(80 + counter, 12, 0);
  const endAt = futureIso(80 + counter, 13, 0);

  const slotRes = await employee.post('/api/slots').send({ startAt, endAt });
  expect(slotRes.status).toBe(201);
  const { slotId } = slotRes.body;

  const tablesRes = await employee.post(`/api/slots/${slotId}/tables`).send({ tableIds });
  expect(tablesRes.status).toBe(201);

  return slotId;
}

async function createGuestReservation(employee, slotId, partySize, requirements = [], allocation = undefined) {
  counter += 1;
  const res = await employee.post('/api/reservations').send({
    slotId,
    partySize,
    requirements,
    hiker: {
      name: `Guest ${counter}`,
      phone: '3330001122',
    },
  });
  expect(res.status).toBe(201);

  if (allocation) {
    const moved = await employee
      .patch(`/api/reservations/${res.body.reservationId}`)
      .send({ allocation });
    expect(moved.status).toBe(200);
    return moved.body;
  }

  return res.body;
}

beforeAll(async () => {
  execFileSync('node', ['db/init-db.js', '--reset'], { cwd: new URL('../../../backend', import.meta.url) });
  await import('../../../backend/index.js');
});

describe('Employee modifies reservation details & rearranges tables', () => {
  describe('Add new people to a party', () => {
    it('adds new people to a guest party and automatically allocates free seats', async () => {
      const employee = await loginEmployee();
      const slotId = await createSlot(employee, [T1, T2]); // T1: 4, T2: 4

      const created = await createGuestReservation(
        employee,
        slotId,
        2,
        [],
        [{ tableId: T1, seats: 2 }],
      );

      const updated = await employee
        .patch(`/api/reservations/${created.reservationId}`)
        .send({ partySize: 5 });

      expect(updated.status, JSON.stringify(updated.body)).toBe(200);
      expect(updated.body.partySize).toBe(5);
      expect(updated.body.overbookedTables).toEqual([]);
      const totalSeats = updated.body.tableAllocation.reduce((sum, t) => sum + t.allocatedSeats, 0);
      expect(totalSeats).toBe(5);

      const fetched = await employee.get(`/api/reservations/${created.reservationId}`);
      expect(fetched.status).toBe(200);
      expect(fetched.body.partySize).toBe(5);
    });

    it('adds new people with an explicit table allocation', async () => {
      const employee = await loginEmployee();
      const slotId = await createSlot(employee, [T1, T3]); // T1: 4, T3: 6

      const created = await createGuestReservation(
        employee,
        slotId,
        2,
        [],
        [{ tableId: T1, seats: 2 }],
      );

      const updated = await employee
        .patch(`/api/reservations/${created.reservationId}`)
        .send({
          partySize: 6,
          allocation: [{ tableId: T3, seats: 6 }],
        });

      expect(updated.status, JSON.stringify(updated.body)).toBe(200);
      expect(updated.body.partySize).toBe(6);
      expect(updated.body.tableAllocation).toEqual([
        { tableId: T3, tableCode: 'T3', allocatedSeats: 6 },
      ]);
      expect(updated.body.overbookedTables).toEqual([]);
    });

    it('rejects adding people when there is not enough availability and leaves reservation unchanged', async () => {
      const employee = await loginEmployee();
      const slotId = await createSlot(employee, [T4]); // T4: 2 seats

      const created = await createGuestReservation(employee, slotId, 1);

      const failed = await employee
        .patch(`/api/reservations/${created.reservationId}`)
        .send({ partySize: 4 });

      expect(failed.status).toBe(409);
      expect(failed.body.error).toBe('NO_AVAILABILITY');

      const fetched = await employee.get(`/api/reservations/${created.reservationId}`);
      expect(fetched.status).toBe(200);
      expect(fetched.body.partySize).toBe(1);
    });
  });

  describe('Change / add dietary restrictions or allergies', () => {
    it('adds, updates, and removes dietary restrictions and allergies on a reservation', async () => {
      const employee = await loginEmployee();
      const slotId = await createSlot(employee, [T1]);

      const created = await createGuestReservation(employee, slotId, 4, [
        { peopleCount: 1, description: 'vegetarian', isAllergy: false },
        { peopleCount: 1, description: 'peanuts', isAllergy: true },
      ]);

      const initial = await employee.get(`/api/reservations/${created.reservationId}`);
      expect(initial.status).toBe(200);
      const vegReq = initial.body.requirements.find((r) => r.description === 'vegetarian');
      const peanutReq = initial.body.requirements.find((r) => r.description === 'peanuts');
      expect(vegReq).toBeDefined();
      expect(peanutReq).toBeDefined();

      const updated = await employee
        .patch(`/api/reservations/${created.reservationId}`)
        .send({
          requirements: {
            add: [{ peopleCount: 1, description: 'celiac', isAllergy: true }],
            update: [{ id: vegReq.id, peopleCount: 2, description: 'vegan', isAllergy: false }],
            remove: [peanutReq.id],
          },
        });

      expect(updated.status, JSON.stringify(updated.body)).toBe(200);
      expect(updated.body.requirements).toHaveLength(2);
      expect(updated.body.requirements).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ peopleCount: 2, description: 'vegan', isAllergy: false }),
          expect.objectContaining({ peopleCount: 1, description: 'celiac', isAllergy: true }),
        ]),
      );
      expect(updated.body.requirements.find((r) => r.id === peanutReq.id)).toBeUndefined();

      const fetched = await employee.get(`/api/reservations/${created.reservationId}`);
      expect(fetched.status).toBe(200);
      expect(fetched.body.requirements).toHaveLength(2);
    });

    it('rejects requirements covering more people than partySize atomically', async () => {
      const employee = await loginEmployee();
      const slotId = await createSlot(employee, [T1]);

      const created = await createGuestReservation(employee, slotId, 2, [
        { peopleCount: 1, description: 'lactose', isAllergy: false },
      ]);

      const failed = await employee
        .patch(`/api/reservations/${created.reservationId}`)
        .send({
          requirements: {
            add: [{ peopleCount: 2, description: 'celiac', isAllergy: true }],
          },
        });

      expect(failed.status).toBe(400);
      expect(failed.body.error).toBe('INVALID_INPUT');

      const fetched = await employee.get(`/api/reservations/${created.reservationId}`);
      expect(fetched.status).toBe(200);
      expect(fetched.body.requirements).toHaveLength(1);
      expect(fetched.body.requirements[0].description).toBe('lactose');
    });
  });

  describe('Rearrange people across tables', () => {
    it('rearranges multiple parties across tables in a single transaction (e.g. after a cancellation)', async () => {
      const employee = await loginEmployee();
      const anna = await loginAnna();
      const slotId = await createSlot(employee, [T1, T2, T3]); // T1: 4, T2: 4, T3: 6

      // Hiker books 4 seats on T3, then cancels to free T3
      const annaRes = await anna.post('/api/reservations').send({
        slotId,
        partySize: 4,
        requirements: [],
      });
      expect(annaRes.status).toBe(201);

      const guestA = await createGuestReservation(employee, slotId, 4, []);
      const guestB = await createGuestReservation(employee, slotId, 2, []);

      const cancelled = await anna.delete(`/api/reservations/${annaRes.body.reservationId}`);
      expect(cancelled.status).toBe(200);

      // Rearrange: move guestA to T3 (4 seats) and guestB to T1 (2 seats, freed by guestA in the same request)
      const rearrange = await employee
        .put(`/api/slots/${slotId}/allocations`)
        .send({
          reservations: [
            { reservationId: guestA.reservationId, tables: [{ tableId: T3, seats: 4 }] },
            { reservationId: guestB.reservationId, tables: [{ tableId: T1, seats: 2 }] },
          ],
        });

      expect(rearrange.status).toBe(200);
      expect(rearrange.body.slotId).toBe(slotId);
      expect(rearrange.body.overbookedTables).toEqual([]);
      expect(rearrange.body.changedReservationIds).toEqual(
        expect.arrayContaining([guestA.reservationId, guestB.reservationId]),
      );
      expect(rearrange.body.floor).toBeDefined();

      const fetchedA = await employee.get(`/api/reservations/${guestA.reservationId}`);
      expect(fetchedA.status).toBe(200);
      expect(fetchedA.body.tableAllocation).toEqual([
        { tableId: T3, tableCode: 'T3', allocatedSeats: 4 },
      ]);

      const fetchedB = await employee.get(`/api/reservations/${guestB.reservationId}`);
      expect(fetchedB.status).toBe(200);
      expect(fetchedB.body.tableAllocation).toEqual([
        { tableId: T1, tableCode: 'T1', allocatedSeats: 2 },
      ]);
    });

    it('rejects rearrangement that overbooks a table and leaves all allocations unchanged', async () => {
      const employee = await loginEmployee();
      const slotId = await createSlot(employee, [T1, T2]); // T1: 4, T2: 4

      const guestA = await createGuestReservation(
        employee,
        slotId,
        3,
        [],
        [{ tableId: T1, seats: 3 }],
      );
      const guestB = await createGuestReservation(
        employee,
        slotId,
        3,
        [],
        [{ tableId: T2, seats: 3 }],
      );

      const failed = await employee
        .put(`/api/slots/${slotId}/allocations`)
        .send({
          reservations: [
            { reservationId: guestA.reservationId, tables: [{ tableId: T1, seats: 3 }] },
            { reservationId: guestB.reservationId, tables: [{ tableId: T1, seats: 3 }] },
          ],
        });

      expect(failed.status).toBe(409);
      expect(failed.body.error).toBe('TABLE_OVERBOOKED');

      const fetchedB = await employee.get(`/api/reservations/${guestB.reservationId}`);
      expect(fetchedB.status).toBe(200);
      expect(fetchedB.body.tableAllocation).toEqual([
        { tableId: T2, tableCode: 'T2', allocatedSeats: 3 },
      ]);
    });

    it('rejects rearrangement when seats do not sum to partySize', async () => {
      const employee = await loginEmployee();
      const slotId = await createSlot(employee, [T1, T2]);

      const guestA = await createGuestReservation(
        employee,
        slotId,
        3,
        [],
        [{ tableId: T1, seats: 3 }],
      );

      const failed = await employee
        .put(`/api/slots/${slotId}/allocations`)
        .send({
          reservations: [
            { reservationId: guestA.reservationId, tables: [{ tableId: T2, seats: 2 }] },
          ],
        });

      expect(failed.status).toBe(400);
      expect(failed.body.error).toBe('ALLOCATION_MISMATCH');
    });
  });

  describe('Authorization & validation', () => {
    it('rejects unauthenticated requests and hiker access to employee endpoints', async () => {
      const unauthPatch = await request(BACKEND_URL)
        .patch('/api/reservations/1')
        .send({ partySize: 2 });
      expect(unauthPatch.status).toBe(401);

      const unauthPut = await request(BACKEND_URL)
        .put('/api/slots/1/allocations')
        .send({ reservations: [{ reservationId: 1, tables: [{ tableId: T1, seats: 2 }] }] });
      expect(unauthPut.status).toBe(401);

      const anna = await loginAnna();
      const hikerPut = await anna
        .put('/api/slots/1/allocations')
        .send({ reservations: [{ reservationId: 1, tables: [{ tableId: T1, seats: 2 }] }] });
      expect(hikerPut.status).toBe(403);
      expect(hikerPut.body.error).toBe('FORBIDDEN');
    });
  });
});
