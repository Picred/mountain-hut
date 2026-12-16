import request from 'supertest';
import { execFileSync } from 'node:child_process';
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';

const BACKEND_URL = 'http://localhost:3002';

beforeAll(async () => {
  execFileSync('node', ['db/init-db.js', '--reset'], {
    cwd: new URL('../../../backend', import.meta.url),
  });
  await import('../../../backend/index.js');
});

function getLocalDateString(dayOffset = 1) {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  return d.toISOString().slice(0, 10);
}

describe('Reservation e2e', () => {
  let agent;

  beforeEach(() => {
    agent = request.agent(BACKEND_URL);
  });

  describe('GET /api/slots', () => {
    it('validates date parameter and returns slots for a valid date', async () => {
      expect((await agent.get('/api/slots')).status).toBe(400);
      expect((await agent.get('/api/slots?date=invalid-date')).status).toBe(400);

      const res = await agent.get(`/api/slots?date=${getLocalDateString(1)}`);
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      if (res.body.length > 0) {
        expect(res.body[0]).toMatchObject({
          slotId: expect.any(Number),
          startTime: expect.any(String),
          endTime: expect.any(String),
          bookingAllowed: expect.any(Boolean),
          availableSeats: expect.any(Number),
        });
      }
    });
  });

  describe('POST /api/reservations (Hiker)', () => {
    it('rejects unauthenticated requests (401)', async () => {
      const res = await agent.post('/api/reservations').send({ slotId: 1, partySize: 2 });
      expect(res.status).toBe(401);
    });

    it('validates input and non-existent slot (400 / 404)', async () => {
      await agent.post('/api/users').send({
        name: 'Test Hiker',
        email: `hiker.${Date.now()}@example.com`,
        phone: '3331112233',
        password: 'password123',
      });

      expect((await agent.post('/api/reservations').send({ slotId: 1 })).status).toBe(400);
      expect((await agent.post('/api/reservations').send({ slotId: 1, partySize: 0 })).status).toBe(
        400,
      );
      expect(
        (await agent.post('/api/reservations').send({ slotId: 'abc', partySize: 2 })).status,
      ).toBe(400);
      expect(
        (await agent.post('/api/reservations').send({ slotId: 99999, partySize: 2 })).status,
      ).toBe(404);
    });

    it('creates a reservation and rejects duplicate booking on the same slot (409)', async () => {
      await agent.post('/api/users').send({
        name: 'Marco Neri',
        email: `marco.${Date.now()}@example.com`,
        phone: '3334445566',
        password: 'password123',
      });

      const bookRes = await agent.post('/api/reservations').send({ slotId: 4, partySize: 2 });
      expect(bookRes.status).toBe(201);
      expect(bookRes.body).toMatchObject({
        reservationId: expect.any(Number),
        slotId: 4,
        partySize: 2,
        status: 'confirmed',
      });

      const duplicateRes = await agent.post('/api/reservations').send({ slotId: 4, partySize: 2 });
      expect(duplicateRes.status).toBe(409);
      expect(duplicateRes.body.error).toBe('ALREADY_BOOKED');
    });
  });

  describe('POST /api/reservations (Employee)', () => {
    async function loginEmployeeAndCreateSlot(dayOffset) {
      await agent
        .post('/api/sessions')
        .send({ email: 'employee@mountainhut.test', password: 'password' });
      const start = new Date();
      start.setDate(start.getDate() + dayOffset);
      start.setHours(12, 0, 0, 0);
      const end = new Date(start.getTime() + 3600000);
      const slotRes = await agent
        .post('/api/slots')
        .send({ startAt: start.toISOString(), endAt: end.toISOString() });
      const slotId = slotRes.body.slotId;
      await agent.post(`/api/slots/${slotId}/tables`).send({ tableIds: [1, 2, 3] });
      return slotId;
    }

    it('books for an existing hiker and prevents duplicates', async () => {
      const hikerData = {
        name: 'Luca Bianchi',
        email: `luca.${Date.now()}@example.com`,
        phone: '3339998877',
        password: 'password123',
      };
      await request(BACKEND_URL).post('/api/users').send(hikerData);

      const slotId = await loginEmployeeAndCreateSlot(60);
      const search = await agent.get('/api/hikers').query({ search: hikerData.email });
      const hiker = search.body[0];

      const bookRes = await agent
        .post('/api/reservations')
        .send({ slotId, partySize: 2, hiker: { userId: hiker.userId } });
      expect(bookRes.status).toBe(201);
      expect(bookRes.body.hiker.userId).toBe(hiker.userId);

      const dup = await agent
        .post('/api/reservations')
        .send({ slotId, partySize: 2, hiker: { userId: hiker.userId } });
      expect(dup.status).toBe(409);
      expect(dup.body.error).toBe('ALREADY_BOOKED');
    });

    it('books and registers a new hiker with temporary password', async () => {
      const slotId = await loginEmployeeAndCreateSlot(61);
      const hikerData = {
        name: 'Giovanni Giorgio',
        email: `giovanni.${Date.now()}@example.com`,
        phone: '1234321',
      };

      const bookRes = await agent
        .post('/api/reservations')
        .send({ slotId, partySize: 2, hiker: hikerData });
      expect(bookRes.status).toBe(201);
      expect(bookRes.body.temporaryPassword).toMatch(/^[A-Za-z0-9_-]{12}$/);

      const hikerAgent = request.agent(BACKEND_URL);
      const login = await hikerAgent
        .post('/api/sessions')
        .send({ email: hikerData.email, password: bookRes.body.temporaryPassword });
      expect(login.status).toBe(201);
      expect(login.body.passwordToChange).toBe(true);
    });

    it('books for a walk-in temporary hiker without creating an account', async () => {
      const slotId = await loginEmployeeAndCreateSlot(62);

      const bookRes = await agent
        .post('/api/reservations')
        .send({ slotId, partySize: 2, hiker: { name: 'Mark Rossi' } });
      expect(bookRes.status).toBe(201);
      expect(bookRes.body.hiker).toEqual({
        userId: null,
        name: 'Mark Rossi',
        email: null,
        phone: null,
      });

      const search = await agent.get('/api/hikers').query({ search: 'Mark Rossi' });
      expect(search.body).toEqual([]);
    });

    it('handles validation, not found, and conflict errors for employee bookings', async () => {
      const slotId = await loginEmployeeAndCreateSlot(63);

      // 400 invalid hiker payloads
      expect((await agent.post('/api/reservations').send({ slotId, partySize: 2 })).status).toBe(
        400,
      );
      expect(
        (await agent.post('/api/reservations').send({ slotId, partySize: 2, hiker: { name: ' ' } }))
          .status,
      ).toBe(400);

      // 404 slot or hiker not found (including employee userId)
      expect(
        (
          await agent
            .post('/api/reservations')
            .send({ slotId: 99999, partySize: 2, hiker: { userId: 3 } })
        ).status,
      ).toBe(404);
      expect(
        (await agent.post('/api/reservations').send({ slotId, partySize: 2, hiker: { userId: 2 } }))
          .status,
      ).toBe(404);

      // 409 email already used & no availability (rollback user creation)
      const emailUsed = await agent.post('/api/reservations').send({
        slotId,
        partySize: 2,
        hiker: { name: 'Anna', email: 'anna@mountainhut.test', phone: '3330000000' },
      });
      expect(emailUsed.status).toBe(409);
      expect(emailUsed.body.error).toBe('EMAIL_ALREADY_USED');

      const noSeats = await agent.post('/api/reservations').send({
        slotId,
        partySize: 15,
        hiker: { name: 'Too Many', email: `toomany.${Date.now()}@example.com`, phone: '333000' },
      });
      expect(noSeats.status).toBe(409);
      expect(noSeats.body.error).toBe('NO_AVAILABILITY');
    });

    it('enforces time cutoff rules (employee can book <2h before, nobody after start)', async () => {
      const hikerAgent = request.agent(BACKEND_URL);
      const reg = await hikerAgent.post('/api/users').send({
        name: 'Late Hiker',
        email: `late.${Date.now()}@example.com`,
        phone: '3339998877',
        password: 'password123',
      });

      await agent
        .post('/api/sessions')
        .send({ email: 'employee@mountainhut.test', password: 'password' });

      const endOfDay = new Date();
      endOfDay.setHours(23, 59, 0, 0);

      // Slot 1: tra 10 min -> 15 min
      const start1 = new Date(Date.now() + 10 * 60 * 1000);
      const end1 = new Date(Math.min(start1.getTime() + 5 * 60 * 1000, endOfDay.getTime()));
      const slotId = (
        await agent
          .post('/api/slots')
          .send({ startAt: start1.toISOString(), endAt: end1.toISOString() })
      ).body.slotId;
      await agent.post(`/api/slots/${slotId}/tables`).send({ tableIds: [1] });

      expect(
        (await hikerAgent.post('/api/reservations').send({ slotId, partySize: 2 })).status,
      ).toBe(409);
      expect(
        (
          await agent
            .post('/api/reservations')
            .send({ slotId, partySize: 2, hiker: { userId: reg.body.user_id } })
        ).status,
      ).toBe(201);

      // Slot 2: tra 3s -> 5 min (non si sovrappone a Slot 1)
      const pastStart = new Date(Date.now() + 3000);
      const pastEnd = new Date(Math.min(pastStart.getTime() + 5 * 60 * 1000, endOfDay.getTime()));
      const pastSlotRes = await agent
        .post('/api/slots')
        .send({ startAt: pastStart.toISOString(), endAt: pastEnd.toISOString() });
      expect(pastSlotRes.status).toBe(201);
      const pastSlotId = pastSlotRes.body.slotId;
      await agent.post(`/api/slots/${pastSlotId}/tables`).send({ tableIds: [1] });
      await new Promise((r) => setTimeout(r, 3500));

      const afterStart = await agent
        .post('/api/reservations')
        .send({ slotId: pastSlotId, partySize: 2, hiker: { name: 'Late' } });
      expect(afterStart.status).toBe(409);
      expect(afterStart.body.error).toBe('BOOKING_TOO_LATE');
    });
  });

  describe('GET /api/hikers', () => {
    it('enforces permissions, validates query, and searches by name/email/phone', async () => {
      expect((await agent.get('/api/hikers?search=anna@')).status).toBe(401);

      await agent
        .post('/api/sessions')
        .send({ email: 'anna@mountainhut.test', password: 'password' });
      expect((await agent.get('/api/hikers?search=anna@')).status).toBe(403);

      await agent
        .post('/api/sessions')
        .send({ email: 'employee@mountainhut.test', password: 'password' });
      expect((await agent.get('/api/hikers')).status).toBe(400);
      expect((await agent.get('/api/hikers?search=')).status).toBe(400);

      for (const term of ['Anna', 'anna@', '+3934']) {
        const res = await agent.get(`/api/hikers?search=${encodeURIComponent(term)}`);
        expect(res.status).toBe(200);
        expect(res.body[0]).toMatchObject({ name: 'Anna Winden', email: 'anna@mountainhut.test' });
      }

      expect((await agent.get('/api/hikers?search=nonexistentxyz')).body).toEqual([]);
    });
  });
});
