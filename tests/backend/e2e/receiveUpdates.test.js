import request from 'supertest';
import { execFileSync } from 'node:child_process';
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';

const BACKEND_URL = 'http://localhost:3002'; // PORT, see backend/vitest.config.js

let counter = 0;

// Local time far enough in the future: the reservations can always be changed
function at(dayOffset, hours) {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hours, 0, 0, 0);
  return d.toISOString();
}

async function login(email) {
  const agent = request.agent(BACKEND_URL);
  expect((await agent.post('/api/sessions').send({ email, password: 'password' })).status).toBe(201);
  return agent;
}

let employee;

// Slot with tables T1 and T2 (4 seats each, see backend/db/init-db.js)
async function newSlot(startHour = 12) {
  counter += 1;
  const created = await employee.post('/api/slots').send({
    startAt: at(100 + counter, startHour),
    endAt: at(100 + counter, startHour + 1),
  });
  expect(created.status).toBe(201);
  const { slotId } = created.body;
  expect((await employee.post(`/api/slots/${slotId}/tables`).send({ tableIds: [1, 2] })).status).toBe(201);
  return slotId;
}

async function newHiker() {
  counter += 1;
  const email = `hiker.mh14.${Date.now()}.${counter}@example.com`;
  const agent = request.agent(BACKEND_URL);
  const res = await agent.post('/api/users').send({ name: 'Mario Rossi', email, phone: '3331112233', password: 'password123' });
  expect(res.status).toBe(201);
  return { agent, email };
}

async function book(agent, body) {
  const res = await agent.post('/api/reservations').send(body);
  expect(res.status).toBe(201);
  return res.body.reservationId;
}

// Without SMTP credentials (MAIL_USER is empty, see backend/vitest.config.js) the emails are printed:
// read the update emails of a reservation from the console
let log;
const updatesOf = (reservationId) => log.mock.calls.flat()
  .filter((message) => String(message).includes(`Subject: Mountain Hut - Booking updates #${reservationId}\n`));

// The email is sent after the response: wait for it
const updateEmail = (reservationId) => vi.waitFor(() => {
  const emails = updatesOf(reservationId);
  expect(emails).toHaveLength(1);
  return emails[0];
});

beforeAll(async () => {
  execFileSync('node', ['db/init-db.js', '--reset'], { cwd: new URL('../../../backend', import.meta.url) });
  await import('../../../backend/index.js');
  employee = await login('employee@mountainhut.test');
});

beforeEach(() => {
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  log.mockRestore();
});

describe('Receive updates e2e', () => {
  it('tells the hiker what the staff changed in the reservation', async () => {
    const hiker = await newHiker();
    const reservationId = await book(hiker.agent, { slotId: await newSlot(), partySize: 2 });

    const res = await employee.patch(`/api/reservations/${reservationId}`).send({
      partySize: 3,
      requirements: { add: [{ peopleCount: 1, description: 'peanuts', isAllergy: true }] },
    });
    expect(res.status).toBe(200);

    const email = await updateEmail(reservationId);
    expect(email).toContain(`To: ${hiker.email}`);
    expect(email).toContain('your reservation at the Mountain Hut has been updated by our staff.');
    expect(email).toContain('Party size: 2 people -> 3 people');
    expect(email).toContain('Requirements: None -> 1 person: peanuts (allergy)');
  });

  it('tells the hiker the new date and time when the staff moves the reservation', async () => {
    const hiker = await newHiker();
    const reservationId = await book(hiker.agent, { slotId: await newSlot(12), partySize: 2 });

    const res = await employee.patch(`/api/reservations/${reservationId}`).send({ slotId: await newSlot(19) });
    expect(res.status).toBe(200);

    const email = await updateEmail(reservationId);
    expect(email).toContain(`To: ${hiker.email}`);
    expect(email).toMatch(/Date and time slot: .*, 12:00 - 13:00 -> .*, 19:00 - 20:00/);
  });

  it('tells only the hikers whose tables were rearranged by the staff', async () => {
    const slotId = await newSlot();
    const moved = await newHiker();
    const stayed = await newHiker();
    const movedId = await book(moved.agent, { slotId, partySize: 2 }); // T1 (2)
    const stayedId = await book(stayed.agent, { slotId, partySize: 2 }); // T1 (2)

    const res = await employee.put(`/api/slots/${slotId}/allocations`).send({
      reservations: [
        { reservationId: movedId, tables: [{ tableId: 2, seats: 2 }] },
        { reservationId: stayedId, tables: [{ tableId: 1, seats: 2 }] },
      ],
    });
    expect(res.status).toBe(200);

    const email = await updateEmail(movedId);
    expect(email).toContain(`To: ${moved.email}`);
    expect(email).toContain('your reservation at the Mountain Hut has been updated by our staff.');
    expect(email).toContain('Tables: T1 (2) -> T2 (2)');
    expect(updatesOf(stayedId)).toHaveLength(0);
  });

  it('confirms to the hiker the changes they made', async () => {
    const hiker = await newHiker();
    const reservationId = await book(hiker.agent, { slotId: await newSlot(), partySize: 2 });

    expect((await hiker.agent.patch(`/api/reservations/${reservationId}`).send({ partySize: 3 })).status).toBe(200);

    const email = await updateEmail(reservationId);
    expect(email).toContain(`To: ${hiker.email}`);
    expect(email).toContain('your reservation at the Mountain Hut has been successfully updated.');
    expect(email).toContain('Party size: 2 people -> 3 people');
  });

  it.each([
    ['nothing actually changed', async () => (await newHiker()).agent, {}, 2],
    ['the reservation is of a guest without an email', () => employee, { hiker: { name: 'Mark Rossi', phone: '0123456789' } }, 3],
  ])('sends no update email if %s', async (_, bookedBy, extra, partySize) => {
    const reservationId = await book(await bookedBy(), { slotId: await newSlot(), partySize: 2, ...extra });

    expect((await employee.patch(`/api/reservations/${reservationId}`).send({ partySize })).status).toBe(200);

    // the email would be sent right after the response
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(updatesOf(reservationId)).toHaveLength(0);
  });
});
