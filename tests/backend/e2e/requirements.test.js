import request from 'supertest';
import { execFileSync } from 'node:child_process';
import { describe, it, expect, beforeAll } from 'vitest';

const BACKEND_URL = 'http://localhost:3002';
const T1 = 1,
  T2 = 2,
  T3 = 3,
  T4 = 4;
let db;
let counter = 0;

beforeAll(async () => {
  execFileSync('node', ['db/init-db.js', '--reset'], {
    cwd: new URL('../../../backend', import.meta.url),
  });
  try {
    await import('../../../backend/index.js');
  } catch {
    // Ignore backend import errors during test setup.
  }
  db = (await import('../../../backend/db/db.js')).default;
});

const dbAll = (sql, params = []) =>
  new Promise((resolve, reject) =>
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows))),
  );

const storedRequirements = (reservationId) =>
  dbAll(
    'SELECT people_count AS peopleCount, description, is_allergy AS isAllergy FROM reservation_requirements WHERE reservation_id = ? ORDER BY id',
    [reservationId],
  );

const countReservationsInSlot = async (slotId) =>
  (await dbAll('SELECT COUNT(*) AS n FROM reservations WHERE slot_id = ?', [slotId]))[0].n;

function at(dayOffset, hours) {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hours, 0, 0, 0);
  return d.toISOString();
}

async function newHiker() {
  counter += 1;
  const agent = request.agent(BACKEND_URL);
  await agent.post('/api/users').send({
    name: `Req Hiker ${counter}`,
    email: `req.${Date.now()}.${counter}@example.com`,
    phone: '3331112233',
    password: 'password123',
  });
  return agent;
}

async function newSlot(tableIds = [T1, T2, T3]) {
  counter += 1;
  const employee = request.agent(BACKEND_URL);
  await employee
    .post('/api/sessions')
    .send({ email: 'employee@mountainhut.test', password: 'password' });
  const { slotId } = (
    await employee
      .post('/api/slots')
      .send({ startAt: at(100 + counter, 12), endAt: at(100 + counter, 13) })
  ).body;
  await employee.post(`/api/slots/${slotId}/tables`).send({ tableIds });
  return slotId;
}

describe('Party requirements e2e', () => {
  it('saves multiple requirements with separate allergy flags, trims whitespace, and handles SQL-like chars', async () => {
    const hiker = await newHiker();
    const slotId = await newSlot();
    const specialDesc = `senza glutine, "noci" – Robert'); DROP TABLE reservations;-- 🥜`;

    const res = await hiker.post('/api/reservations').send({
      slotId,
      partySize: 4,
      requirements: [
        { peopleCount: 1, description: '  vegan  \n', isAllergy: false },
        { peopleCount: 3, description: specialDesc, isAllergy: true },
      ],
    });

    expect(res.status).toBe(201);
    expect(await storedRequirements(res.body.reservationId)).toEqual([
      { peopleCount: 1, description: 'vegan', isAllergy: 0 },
      { peopleCount: 3, description: specialDesc, isAllergy: 1 },
    ]);
    expect(await countReservationsInSlot(slotId)).toBe(1);
  });

  it('allows booking without requirements or with an empty array', async () => {
    const slotId = await newSlot();
    const r1 = await (await newHiker()).post('/api/reservations').send({ slotId, partySize: 2 });
    const r2 = await (
      await newHiker()
    )
      .post('/api/reservations')
      .send({ slotId, partySize: 2, requirements: [] });

    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    expect(await storedRequirements(r1.body.reservationId)).toEqual([]);
    expect(await storedRequirements(r2.body.reservationId)).toEqual([]);
  });

  it('isolates requirements between different bookings on the same slot', async () => {
    const slotId = await newSlot();
    const first = await (await newHiker()).post('/api/reservations').send({
      slotId,
      partySize: 2,
      requirements: [{ peopleCount: 1, description: 'vegan', isAllergy: false }],
    });
    const second = await (await newHiker()).post('/api/reservations').send({
      slotId,
      partySize: 3,
      requirements: [{ peopleCount: 1, description: 'peanuts', isAllergy: true }],
    });

    expect((await storedRequirements(first.body.reservationId)).map((r) => r.description)).toEqual([
      'vegan',
    ]);
    expect((await storedRequirements(second.body.reservationId)).map((r) => r.description)).toEqual(
      ['peanuts'],
    );
  });

  it.each([
    ['not an array', 'vegan'],
    ['empty description', [{ peopleCount: 1, description: '   ', isAllergy: false }]],
    ['non-boolean isAllergy', [{ peopleCount: 1, description: 'vegan', isAllergy: 'yes' }]],
    ['peopleCount <= 0', [{ peopleCount: 0, description: 'vegan', isAllergy: false }]],
    ['non-integer peopleCount', [{ peopleCount: 1.5, description: 'vegan', isAllergy: false }]],
    [
      'sum of peopleCount > partySize',
      [
        { peopleCount: 1, description: 'a', isAllergy: false },
        { peopleCount: 2, description: 'b', isAllergy: true },
      ],
    ],
  ])('returns 400 INVALID_INPUT and saves nothing when %s', async (_label, requirements) => {
    const hiker = await newHiker();
    const slotId = await newSlot();

    const res = await hiker.post('/api/reservations').send({ slotId, partySize: 2, requirements });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('INVALID_INPUT');
    expect(await countReservationsInSlot(slotId)).toBe(0);
  });

  it('rolls back requirements when booking fails with 409', async () => {
    const hiker = await newHiker();
    const slotId = await newSlot([T4]); // 2 seats

    const res = await hiker.post('/api/reservations').send({
      slotId,
      partySize: 3,
      requirements: [{ peopleCount: 1, description: 'vegan', isAllergy: false }],
    });

    expect(res.status).toBe(409);
    expect(await countReservationsInSlot(slotId)).toBe(0);
  });

  it('handles concurrent bookings with requirements without overbooking', async () => {
    const slotId = await newSlot(); // 14 seats
    const hikers = await Promise.all(Array.from({ length: 8 }, () => newHiker()));

    const responses = await Promise.all(
      hikers.map((hiker, i) =>
        hiker.post('/api/reservations').send({
          slotId,
          partySize: 2,
          requirements: [{ peopleCount: 1, description: `hiker ${i}`, isAllergy: true }],
        }),
      ),
    );

    const confirmed = responses.filter((r) => r.status === 201);
    expect(confirmed).toHaveLength(7);
    expect(responses.filter((r) => r.status === 409)).toHaveLength(1);
    for (const r of confirmed) {
      expect(await storedRequirements(r.body.reservationId)).toHaveLength(1);
    }
  });
});
