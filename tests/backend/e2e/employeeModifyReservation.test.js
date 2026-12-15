import request from 'supertest';
import { execFileSync } from 'node:child_process';
import { beforeAll, describe, expect, it } from 'vitest';

const BACKEND_URL = 'http://localhost:3002';
const T1 = 1,
  T2 = 2,
  T3 = 3,
  T4 = 4;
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
  const { slotId } = (
    await employee.post('/api/slots').send({
      startAt: futureIso(80 + counter, 12),
      endAt: futureIso(80 + counter, 13),
    })
  ).body;
  await employee.post(`/api/slots/${slotId}/tables`).send({ tableIds });
  return slotId;
}

async function createGuestReservation(employee, slotId, partySize) {
  counter += 1;
  const res = await employee.post('/api/reservations').send({
    slotId,
    partySize,
    hiker: { name: `Guest ${counter}`, phone: '3330001122' },
  });
  return res.body;
}

beforeAll(async () => {
  execFileSync('node', ['db/init-db.js', '--reset'], {
    cwd: new URL('../../../backend', import.meta.url),
  });
  await import('../../../backend/index.js');
});

describe('Employee modifies reservation e2e', () => {
  describe('Add people', () => {
    it('adds people, seating the party again automatically', async () => {
      const employee = await loginAs('employee@mountainhut.test');
      const slotId = await createSlot(employee, [T1, T2, T3]); // 4, 4, 6

      const autoGuest = await createGuestReservation(employee, slotId, 2);
      const autoUpdated = await employee
        .patch(`/api/reservations/${autoGuest.reservationId}`)
        .send({ partySize: 5 });
      expect(autoUpdated.status).toBe(200);
      expect(autoUpdated.body.partySize).toBe(5);
      expect(autoUpdated.body.tableAllocation.reduce((s, t) => s + t.allocatedSeats, 0)).toBe(5);
    });

    it('rejects adding people when no seats are available and keeps reservation unchanged', async () => {
      const employee = await loginAs('employee@mountainhut.test');
      const slotId = await createSlot(employee, [T4]); // 2 seats
      const created = await createGuestReservation(employee, slotId, 1);

      const failed = await employee
        .patch(`/api/reservations/${created.reservationId}`)
        .send({ partySize: 4 });
      expect(failed.status).toBe(409);
      expect(failed.body.error).toBe('NO_AVAILABILITY');

      const fetched = await employee.get(`/api/reservations/${created.reservationId}`);
      expect(fetched.body.partySize).toBe(1);
    });
  });
});
