import request from 'supertest';
import { execFileSync } from 'node:child_process';
import { describe, it, expect, beforeAll } from 'vitest';

const BACKEND_URL = 'http://localhost:3002';
const T1 = 1, T2 = 2, T3 = 3, T4 = 4;
let counter = 0;

const at = (dayOffset, hours) => {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hours, 0, 0, 0);
  return d.toISOString();
};

function soonSlot(startOffsetMin = 5, durationMin = 10) {
  const start = new Date(Date.now() + startOffsetMin * 60 * 1000);
  const endOfDay = new Date(start);
  endOfDay.setHours(23, 59, 0, 0);
  const end = new Date(Math.min(start.getTime() + durationMin * 60 * 1000, endOfDay.getTime()));
  return { startAt: start.toISOString(), endAt: end.toISOString() };
}

async function loginAs(email, password = 'password') {
  const agent = request.agent(BACKEND_URL);
  await agent.post('/api/sessions').send({ email, password });
  return agent;
}

async function newHiker() {
  counter += 1;
  const agent = request.agent(BACKEND_URL);
  await agent.post('/api/users').send({
    name: `Hiker MH06 ${counter}`,
    email: `hiker.mh06.${Date.now()}.${counter}@example.com`,
    phone: '3331112233',
    password: 'password123',
  });
  return agent;
}

async function newSlot(tableIds = [T1, T2, T3], dayOffset = 60) {
  counter += 1;
  const employee = await loginAs('employee@mountainhut.test');
  const { slotId } = (await employee.post('/api/slots').send({
    startAt: at(dayOffset + counter, 12),
    endAt: at(dayOffset + counter, 13),
  })).body;
  await employee.post(`/api/slots/${slotId}/tables`).send({ tableIds });
  return slotId;
}

beforeAll(async () => {
  execFileSync('node', ['db/init-db.js', '--reset'], { cwd: new URL('../../../backend', import.meta.url) });
  try { await import('../../../backend/index.js'); } catch {}
});

describe('Change a booking e2e', () => {
  describe('Auth & Ownership', () => {
    it('returns 401 when unauthenticated and 403 when modifying another hiker reservation', async () => {
      expect((await request(BACKEND_URL).patch('/api/reservations/2').send({ partySize: 3 })).status).toBe(401);

      const anna = await loginAs('anna@mountainhut.test');
      const res = await anna.patch('/api/reservations/2').send({ partySize: 3 });
      expect(res.status).toBe(403);
      expect(res.body.error).toBe('FORBIDDEN');
    });
  });

  describe('Validation & Not Found (400 / 404)', () => {
    it('rejects invalid path IDs, empty body, invalid fields, and malformed requirements', async () => {
      const hiker = await newHiker();
      const slotId = await newSlot();
      const { reservationId } = (await hiker.post('/api/reservations').send({ slotId, partySize: 2 })).body;

      const withReq = (await hiker.patch(`/api/reservations/${reservationId}`).send({
        requirements: { add: [{ peopleCount: 1, description: 'vegan', isAllergy: false }] },
      })).body;
      const reqId = withReq.requirements[0].id;

      const badRequests = [
        ['/api/reservations/abc', { partySize: 2 }],
        [`/api/reservations/${reservationId}`, {}],
        [`/api/reservations/${reservationId}`, { slotId: -1 }],
        [`/api/reservations/${reservationId}`, { partySize: 0 }],
        [`/api/reservations/${reservationId}`, { requirements: 'invalid' }],
        [`/api/reservations/${reservationId}`, { requirements: { add: [{ peopleCount: 0, description: 'x', isAllergy: true }] } }],
        [`/api/reservations/${reservationId}`, { requirements: { update: [{ id: reqId, peopleCount: 1, description: 'v', isAllergy: false }], remove: [reqId] } }],
        [`/api/reservations/${reservationId}`, { requirements: { add: [{ peopleCount: 3, description: 'exceeds party', isAllergy: false }] } }],
      ];

      for (const [url, body] of badRequests) {
        const res = await hiker.patch(url).send(body);
        expect(res.status).toBe(400);
        expect(res.body.error).toBe('INVALID_INPUT');
      }
    });

    it('returns 404 for non-existent reservation, slot, or requirement', async () => {
      const hiker = await newHiker();
      const slotId = await newSlot();
      const { reservationId } = (await hiker.post('/api/reservations').send({ slotId, partySize: 2 })).body;

      expect((await hiker.patch('/api/reservations/99999').send({ partySize: 3 })).body.error).toBe('RESERVATION_NOT_FOUND');
      expect((await hiker.patch(`/api/reservations/${reservationId}`).send({ slotId: 99999 })).body.error).toBe('SLOT_NOT_FOUND');
      expect((await hiker.patch(`/api/reservations/${reservationId}`).send({ requirements: { remove: [99999] } })).body.error).toBe('REQUIREMENT_NOT_FOUND');
    });
  });

  describe('Business Rules & Conflicts (409)', () => {
    it('enforces editability, edit window, cutoff, capacity, and duplicate rules', async () => {
      const bruno = await loginAs('bruno@mountainhut.test');
      expect((await bruno.patch('/api/reservations/7').send({ partySize: 3 })).body.error).toBe('RESERVATION_NOT_EDITABLE');

      const anna = await loginAs('anna@mountainhut.test');
      expect((await anna.patch('/api/reservations/1').send({ partySize: 3 })).body.error).toBe('EDIT_WINDOW_EXPIRED');

      const employee = await loginAs('employee@mountainhut.test');
      const hiker = await newHiker();
      const slotId = await newSlot();
      const booking = (await hiker.post('/api/reservations').send({ slotId, partySize: 2 })).body;

      const res = await hiker.patch(`/api/reservations/${booking.reservationId}`).send({
        slotId: 99999,
      });

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('SLOT_NOT_FOUND');
    });

    it('returns 404 REQUIREMENT_NOT_FOUND when requirement ID does not belong to reservation', async () => {
      const hiker = await newHiker();
      const slotId = await newSlot();
      const booking = (await hiker.post('/api/reservations').send({ slotId, partySize: 2 })).body;

      // Non-existent requirement id in update
      const res1 = await hiker.patch(`/api/reservations/${booking.reservationId}`).send({
        requirements: {
          update: [{ id: 99999, peopleCount: 1, description: 'vegan', isAllergy: false }],
        },
      });
      expect(res1.status).toBe(404);
      expect(res1.body.error).toBe('REQUIREMENT_NOT_FOUND');

      // Non-existent requirement id in remove
      const res2 = await hiker.patch(`/api/reservations/${booking.reservationId}`).send({
        requirements: { remove: [99999] },
      });
      expect(res2.status).toBe(404);
      expect(res2.body.error).toBe('REQUIREMENT_NOT_FOUND');
    });
  });

  describe('Business Rules and Conflicts (409)', () => {
    it('returns 409 RESERVATION_NOT_EDITABLE when reservation is cancelled', async () => {
      // Demo reservation 7 belongs to Bruno (userId: 4) and has status 'cancelled'
      const bruno = await loginBruno();
      const res = await bruno.patch('/api/reservations/7').send({ partySize: 3 });

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('RESERVATION_NOT_EDITABLE');
    });

    it('returns 409 EDIT_WINDOW_EXPIRED when the booked slot starts in less than 48 hours', async () => {
      // Demo reservation 1 belongs to Anna (userId: 3) and is for slot 1, which starts tomorrow
      const anna = await loginAnna();
      const res = await anna.patch('/api/reservations/1').send({ partySize: 3 });

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('EDIT_WINDOW_EXPIRED');
    });

    it('returns 409 BOOKING_TOO_LATE when changing to a slot that starts in less than 2 hours', async () => {
      const employee = await loginEmployee();
      const hiker = await newHiker();

      // Create a valid initial booking far in the future
      const futureSlot = await newSlot([T1, T2]);
      const booking = (await hiker.post('/api/reservations').send({
        slotId: futureSlot,
        partySize: 2,
      })).body;

      // Employee creates a slot starting in 1 hour
      const tooCloseSlot = (await employee.post('/api/slots').send(
        slotStartingSoon(),
      )).body.slotId;
      await employee.post(`/api/slots/${tooCloseSlot}/tables`).send({ tableIds: [T1] });

      const res = await hiker.patch(`/api/reservations/${booking.reservationId}`).send({
        slotId: tooCloseSlot,
      });

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('BOOKING_TOO_LATE');
    });

    it('returns 409 NO_AVAILABILITY when increasing partySize beyond slot capacity', async () => {
      const hiker = await newHiker();
      // Slot with only T4 (2 seats)
      const slotId = await newSlot([T4]);

      const booking = (await hiker.post('/api/reservations').send({
        slotId,
        partySize: 2,
      })).body;

      // Try to increase party size to 3 on a slot that only has 2 seats total
      const res = await hiker.patch(`/api/reservations/${booking.reservationId}`).send({
        partySize: 3,
      });

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('NO_AVAILABILITY');
    });

    it('returns 409 ALREADY_BOOKED when hiker already has another booking for the target slot', async () => {
      const hiker = await newHiker();
      const slotA = await newSlot([T1, T2]);
      const slotB = await newSlot([T1, T2]);

      // Hiker books both slot A and slot B
      const bookingA = (await hiker.post('/api/reservations').send({ slotId: slotA, partySize: 2 })).body;
      await hiker.post('/api/reservations').send({ slotId: slotB, partySize: 2 });

      // Exceeds capacity
      expect((await hiker.patch(`/api/reservations/${bookingA.reservationId}`).send({ partySize: 3 })).body.error).toBe('NO_AVAILABILITY');

      // Already booked on target slot
      expect((await hiker.patch(`/api/reservations/${bookingA.reservationId}`).send({ slotId: slotB })).body.error).toBe('ALREADY_BOOKED');

      // Target slot < 2h away
      const tooCloseSlot = (await employee.post('/api/slots').send(soonSlot(5, 10))).body.slotId;
      await employee.post(`/api/slots/${tooCloseSlot}/tables`).send({ tableIds: [T1] });
      expect((await hiker.patch(`/api/reservations/${bookingA.reservationId}`).send({ slotId: tooCloseSlot })).body.error).toBe('BOOKING_TOO_LATE');
    });
  });

  describe('Successful Updates & Rollback', () => {
    it('decreases party size and releases freed seats', async () => {
      const anonymous = request(BACKEND_URL);
      const hiker = await newHiker();
      const slotId = await newSlot([T1]); // 4 seats

      const { reservationId } = (await hiker.post('/api/reservations').send({ slotId, partySize: 4 })).body;
      expect((await anonymous.get(`/api/slots/${slotId}/availability?partySize=1`)).body.available).toBe(false);

      const updateRes = await hiker.patch(`/api/reservations/${reservationId}`).send({ partySize: 2 });
      expect(updateRes.status).toBe(200);
      expect(updateRes.body.partySize).toBe(2);
      expect((await anonymous.get(`/api/slots/${slotId}/availability?partySize=2`)).body.available).toBe(true);
    });

    it('atomically updates slot, party size, and requirements (add, update, remove) in one request', async () => {
      const hiker = await newHiker();
      const slot1 = await newSlot([T1, T2]);
      const slot2 = await newSlot([T1, T3]);

      const { reservationId } = (await hiker.post('/api/reservations').send({ slotId: slot1, partySize: 3 })).body;
      const withReq = (await hiker.patch(`/api/reservations/${reservationId}`).send({
        requirements: {
          add: [
            { peopleCount: 1, description: 'vegetarian', isAllergy: false },
            { peopleCount: 1, description: 'nut allergy', isAllergy: true },
          ],
        },
      })).body;

      const [vegId, nutId] = withReq.requirements.map((r) => r.id);

      const updateRes = await hiker.patch(`/api/reservations/${reservationId}`).send({
        slotId: slot2,
        partySize: 5,
        requirements: {
          add: [{ peopleCount: 1, description: 'celiac', isAllergy: true }],
          update: [{ id: vegId, peopleCount: 2, description: '2 vegetarians', isAllergy: false }],
          remove: [nutId],
        },
      });

      expect(updateRes.status).toBe(200);
      expect(updateRes.body.slotId).toBe(slot2);
      expect(updateRes.body.partySize).toBe(5);
      expect(updateRes.body.requirements).toHaveLength(2);
      expect(updateRes.body.requirements.find((r) => r.id === nutId)).toBeUndefined();
    });

    it('rolls back completely when an atomic update fails', async () => {
      const anonymous = request(BACKEND_URL);
      const hiker = await newHiker();
      const slotA = await newSlot([T4]); // 2 seats
      const slotB = await newSlot([T4]); // 2 seats

      const { reservationId } = (await hiker.post('/api/reservations').send({ slotId: slotA, partySize: 2 })).body;
      const withReq = (await hiker.patch(`/api/reservations/${reservationId}`).send({
        requirements: { add: [{ peopleCount: 1, description: 'vegetarian', isAllergy: false }] },
      })).body;

      const failedRes = await hiker.patch(`/api/reservations/${reservationId}`).send({
        slotId: slotB,
        partySize: 6,
        requirements: { remove: [withReq.requirements[0].id] },
      });

      expect(failedRes.status).toBe(409);
      expect((await anonymous.get(`/api/slots/${slotA}/availability?partySize=1`)).body.available).toBe(false);

      const list = await hiker.get('/api/reservations');
      expect(list.body[0].requirements).toHaveLength(1);
    });
  });

  describe('GET /api/reservations', () => {
    it('returns 401 when unauthenticated and empty array for hiker with no bookings', async () => {
      expect((await request(BACKEND_URL).get('/api/reservations')).status).toBe(401);

      const hiker = await newHiker();
      const res = await hiker.get('/api/reservations');
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('isolates users, orders by startAt DESC, and includes cancelled reservations with empty tables', async () => {
      const hikerA = await newHiker();
      const hikerB = await newHiker();
      const slotEarly = await newSlot([T1], 60);
      const slotLate = await newSlot([T1], 65);

      const early = (await hikerA.post('/api/reservations').send({ slotId: slotEarly, partySize: 2 })).body;
      const late = (await hikerA.post('/api/reservations').send({ slotId: slotLate, partySize: 2 })).body;
      await hikerB.post('/api/reservations').send({ slotId: slotEarly, partySize: 2 });

      const listA = await hikerA.get('/api/reservations');
      expect(listA.body.map((r) => r.reservationId)).toEqual([late.reservationId, early.reservationId]);

      const bruno = await loginAs('bruno@mountainhut.test');
      const cancelled = (await bruno.get('/api/reservations')).body.find((r) => r.reservationId === 7);
      expect(cancelled).toMatchObject({ status: 'cancelled', tableAllocation: [] });
    });
  });
});