import request from 'supertest';
import { execFileSync } from 'node:child_process';
import { beforeAll, describe, expect, it } from 'vitest';

const BACKEND_URL = 'http://localhost:3002';
const T1 = 1, T2 = 2, T3 = 3, T4 = 4;
let counter = 0;

const futureIso = (dayOffset, hours) => {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hours, 0, 0, 0);
  return d.toISOString();
};

async function loginAs(email) {
  const agent = request.agent(BACKEND_URL);
  await agent.post('/api/sessions').send({ email, password: 'password' });
  return agent;
}

async function createSlot(employee, tableIds = [T1, T2, T3]) {
  counter += 1;
  const { slotId } = (await employee.post('/api/slots').send({
    startAt: futureIso(80 + counter, 12),
    endAt: futureIso(80 + counter, 13),
  })).body;
  await employee.post(`/api/slots/${slotId}/tables`).send({ tableIds });
  return slotId;
}

async function createGuestReservation(employee, slotId, partySize, allocation) {
  counter += 1;
  const res = await employee.post('/api/reservations').send({
    slotId,
    partySize,
    hiker: { name: `Guest ${counter}`, phone: '3330001122' },
  });
  if (allocation) {
    return (await employee.patch(`/api/reservations/${res.body.reservationId}`).send({ allocation })).body;
  }
  return res.body;
}

beforeAll(async () => {
  execFileSync('node', ['db/init-db.js', '--reset'], { cwd: new URL('../../../backend', import.meta.url) });
  await import('../../../backend/index.js');
});

describe('Employee modifies reservation & rearranges tables e2e', () => {
  describe('Add people & explicit table allocation', () => {
    it('adds people with automatic or explicit table allocation', async () => {
      const employee = await loginAs('employee@mountainhut.test');
      const slotId = await createSlot(employee, [T1, T2, T3]); // 4, 4, 6

      const autoGuest = await createGuestReservation(employee, slotId, 2, [{ tableId: T1, seats: 2 }]);
      const autoUpdated = await employee.patch(`/api/reservations/${autoGuest.reservationId}`).send({ partySize: 5 });
      expect(autoUpdated.status).toBe(200);
      expect(autoUpdated.body.partySize).toBe(5);
      expect(autoUpdated.body.tableAllocation.reduce((s, t) => s + t.allocatedSeats, 0)).toBe(5);

      const explicitGuest = await createGuestReservation(employee, slotId, 2, [{ tableId: T2, seats: 2 }]);
      const explicitUpdated = await employee.patch(`/api/reservations/${explicitGuest.reservationId}`).send({
        partySize: 6,
        allocation: [{ tableId: T3, seats: 6 }],
      });
      expect(explicitUpdated.status).toBe(200);
      expect(explicitUpdated.body.tableAllocation).toEqual([{ tableId: T3, tableCode: 'T3', allocatedSeats: 6 }]);
    });

    it('rejects adding people when no seats are available and keeps reservation unchanged', async () => {
      const employee = await loginAs('employee@mountainhut.test');
      const slotId = await createSlot(employee, [T4]); // 2 seats
      const created = await createGuestReservation(employee, slotId, 1);

      const failed = await employee.patch(`/api/reservations/${created.reservationId}`).send({ partySize: 4 });
      expect(failed.status).toBe(409);
      expect(failed.body.error).toBe('NO_AVAILABILITY');

      const fetched = await employee.get(`/api/reservations/${created.reservationId}`);
      expect(fetched.body.partySize).toBe(1);
    });
  });

  describe('Rearrange people across tables (PUT /api/slots/:slotId/allocations)', () => {
    it('enforces auth and role permissions', async () => {
      const payload = { reservations: [{ reservationId: 1, tables: [{ tableId: T1, seats: 2 }] }] };
      expect((await request(BACKEND_URL).put('/api/slots/1/allocations').send(payload)).status).toBe(401);

      const anna = await loginAs('anna@mountainhut.test');
      expect((await anna.put('/api/slots/1/allocations').send(payload)).status).toBe(403);
    });

    it('rearranges multiple parties across tables in a single transaction', async () => {
      const employee = await loginAs('employee@mountainhut.test');
      const anna = await loginAs('anna@mountainhut.test');
      const slotId = await createSlot(employee, [T1, T2, T3]);

      const annaRes = await anna.post('/api/reservations').send({ slotId, partySize: 4 });
      const guestA = await createGuestReservation(employee, slotId, 4);
      const guestB = await createGuestReservation(employee, slotId, 2);
      await anna.delete(`/api/reservations/${annaRes.body.reservationId}`);

      const rearrange = await employee.put(`/api/slots/${slotId}/allocations`).send({
        reservations: [
          { reservationId: guestA.reservationId, tables: [{ tableId: T3, seats: 4 }] },
          { reservationId: guestB.reservationId, tables: [{ tableId: T1, seats: 2 }] },
        ],
      });

      expect(rearrange.status).toBe(200);
      expect(rearrange.body.changedReservationIds).toEqual(expect.arrayContaining([guestA.reservationId, guestB.reservationId]));
      expect((await employee.get(`/api/reservations/${guestA.reservationId}`)).body.tableAllocation).toEqual([
        { tableId: T3, tableCode: 'T3', allocatedSeats: 4 },
      ]);
      expect((await employee.get(`/api/reservations/${guestB.reservationId}`)).body.tableAllocation).toEqual([
        { tableId: T1, tableCode: 'T1', allocatedSeats: 2 },
      ]);
    });

    it('rejects overbooked tables (409) and seat count mismatches (400) without partial changes', async () => {
      const employee = await loginAs('employee@mountainhut.test');
      const slotId = await createSlot(employee, [T1, T2]); // 4, 4

      const guestA = await createGuestReservation(employee, slotId, 3, [{ tableId: T1, seats: 3 }]);
      const guestB = await createGuestReservation(employee, slotId, 3, [{ tableId: T2, seats: 3 }]);

      const overbooked = await employee.put(`/api/slots/${slotId}/allocations`).send({
        reservations: [
          { reservationId: guestA.reservationId, tables: [{ tableId: T1, seats: 3 }] },
          { reservationId: guestB.reservationId, tables: [{ tableId: T1, seats: 3 }] },
        ],
      });
      expect(overbooked.status).toBe(409);
      expect(overbooked.body.error).toBe('TABLE_OVERBOOKED');

      const mismatch = await employee.put(`/api/slots/${slotId}/allocations`).send({
        reservations: [{ reservationId: guestA.reservationId, tables: [{ tableId: T2, seats: 2 }] }],
      });
      expect(mismatch.status).toBe(400);
      expect(mismatch.body.error).toBe('ALLOCATION_MISMATCH');

      expect((await employee.get(`/api/reservations/${guestB.reservationId}`)).body.tableAllocation).toEqual([
        { tableId: T2, tableCode: 'T2', allocatedSeats: 3 },
      ]);
    });
  });
});