import request from 'supertest';
import { execFileSync } from 'node:child_process';
import { beforeAll, describe, expect, it } from 'vitest';

const BACKEND_URL = 'http://localhost:3002';
const T4 = 4; // 2 seats

beforeAll(async () => {
  execFileSync('node', ['db/init-db.js', '--reset'], {
    cwd: new URL('../../../backend', import.meta.url),
  });
  await import('../../../backend/index.js');
});

async function loginAs(email) {
  const agent = request.agent(BACKEND_URL);
  const response = await agent.post('/api/sessions').send({ email, password: 'password' });
  expect(response.status).toBe(201);
  return agent;
}

function at(dayOffset, hour) {
  const date = new Date();
  date.setDate(date.getDate() + dayOffset);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
}

async function createFullSlot(employee, blocker, dayOffset) {
  const created = await employee.post('/api/slots').send({
    startAt: at(dayOffset, 12),
    endAt: at(dayOffset, 13),
  });
  expect(created.status).toBe(201);

  const { slotId } = created.body;
  const tables = await employee.post(`/api/slots/${slotId}/tables`).send({ tableIds: [T4] });
  expect(tables.status).toBe(201);

  const booking = await blocker.post('/api/reservations').send({ slotId, partySize: 2 });
  expect(booking.status).toBe(201);

  return { slotId, blockerReservationId: booking.body.reservationId };
}

describe('Waiting list e2e', () => {
  it('creates a pending offer when seats are freed and confirms it when the hiker accepts', async () => {
    const employee = await loginAs('employee@mountainhut.test');
    const blocker = await loginAs('bruno@mountainhut.test');
    const hiker = await loginAs('anna@mountainhut.test');
    const { slotId, blockerReservationId } = await createFullSlot(employee, blocker, 50);
    const requirements = [{ peopleCount: 1, description: 'vegetarian', isAllergy: false }];

    const joined = await hiker.post('/api/reservations/waiting-list').send({
      slotId,
      partySize: 2,
      requirements,
    });
    expect(joined.status).toBe(201);
    expect(joined.body).toMatchObject({
      slotId,
      partySize: 2,
      status: 'waiting',
      requirements,
      tableAllocation: [],
    });

    const cancelled = await blocker.delete(`/api/reservations/${blockerReservationId}`);
    expect(cancelled.status).toBe(200);

    const offeredReservations = await hiker.get('/api/reservations');
    expect(offeredReservations.status).toBe(200);
    const offer = offeredReservations.body.find(
      ({ reservationId }) => reservationId === joined.body.reservationId,
    );
    expect(offer).toMatchObject({
      status: 'offered',
      partySize: 2,
      tableAllocation: [{ tableCode: 'T4', allocatedSeats: 2 }],
    });
    expect(offer.offer.expiresAt).toEqual(expect.any(String));

    const accepted = await hiker.post(
      `/api/reservations/${joined.body.reservationId}/accept-offer`,
    );
    expect(accepted.status).toBe(200);
    expect(accepted.body).toMatchObject({
      reservationId: joined.body.reservationId,
      slotId,
      status: 'confirmed',
      tableAllocation: [{ tableCode: 'T4', allocatedSeats: 2 }],
    });
  });

  it('lets a hiker withdraw their waiting-list reservation', async () => {
    const employee = await loginAs('employee@mountainhut.test');
    const blocker = await loginAs('bruno@mountainhut.test');
    const hiker = await loginAs('edward@mountainhut.test');
    const { slotId } = await createFullSlot(employee, blocker, 51);

    const joined = await hiker.post('/api/reservations/waiting-list').send({
      slotId,
      partySize: 2,
    });
    expect(joined.status).toBe(201);

    const withdrawn = await hiker.delete(`/api/reservations/${joined.body.reservationId}`);
    expect(withdrawn.status).toBe(200);
    expect(withdrawn.body).toEqual({
      reservationId: joined.body.reservationId,
      status: 'cancelled',
    });

    const reservations = await hiker.get('/api/reservations');
    expect(reservations.status).toBe(200);
    expect(
      reservations.body.find(({ reservationId }) => reservationId === joined.body.reservationId),
    ).toMatchObject({
      status: 'cancelled',
      tableAllocation: [],
    });
  });
});
