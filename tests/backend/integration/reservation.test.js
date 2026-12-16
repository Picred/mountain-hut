import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

// The real backend runs on a temporary copy of the demo database (backend/db/init-db.js):
// routes, DAO, transactions and SQLite are all real, nothing is mocked.
const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
const PORT = 3211;
const BASE_URL = `http://localhost:${PORT}`;

// Demo data: slot 1 (tomorrow) has free seats on T2 (4), T3 (1, shared with Anna's party) and T5 (2);
// slot 4 (in two days) is empty with T1 (4) and T3 (6). Anna and Bruno already booked slot 1, Edward did not.
const ANNA = 'anna@mountainhut.test';
const BRUNO = 'bruno@mountainhut.test';
const EDWARD = 'edward@mountainhut.test';
const EMPLOYEE = 'employee@mountainhut.test';
const WARDEN = 'warden@mountainhut.test';

let tmpDir;
let db;
let server;
let seed;
const cookies = {};

function startServer(dbPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('node', ['index.js'], {
      cwd: BACKEND_DIR,
      // real hours for the alerts job, whatever backend/.env sets for demos:
      // scaled, the job writes to the database every second while the tests run
      env: { ...process.env, DB_PATH: dbPath, PORT: String(PORT), MISSING_HIKE_TIME_SCALE: '1' },
    });
    proc.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('backend running')) resolve(proc);
    });
    proc.on('exit', (code) => reject(new Error(`backend exited with code ${code}`)));
  });
}

async function loginAs(email, password = 'password') {
  const res = await fetch(`${BASE_URL}/api/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  expect(res.status).toBe(201);
  return res.headers.getSetCookie()[0].split(';')[0];
}

async function book(cookie, body) {
  const res = await fetch(`${BASE_URL}/api/reservations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

// YYYY-MM-DD in the server's timezone, as used by GET /api/slots
function localDate(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

beforeAll(async () => {
  tmpDir = mkdtempSync(path.join(tmpdir(), 'mountain-hut-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  execFileSync('node', ['db/init-db.js'], {
    cwd: BACKEND_DIR,
    env: { ...process.env, DB_PATH: dbPath },
  });

  db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 5000');
  seed = db
    .prepare(
      `
    SELECT (SELECT MAX(reservation_id) FROM reservations) AS reservationId,
           (SELECT MAX(user_id) FROM users) AS userId,
           (SELECT MAX(slot_id) FROM slots) AS slotId
  `,
    )
    .get();

  server = await startServer(dbPath);

  // logged in once for the whole file: every login hashes the password (scrypt), which is slow
  [cookies.anna, cookies.bruno, cookies.edward, cookies.employee, cookies.warden] =
    await Promise.all([ANNA, BRUNO, EDWARD, EMPLOYEE, WARDEN].map((email) => loginAs(email)));
}, 20000);

// Every test starts from the demo data: remove what the previous test created.
// The busy timeout waits for the server's writes still running, no retry needed.
afterEach(() => {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM reservation_table WHERE reservation_id > ?').run(seed.reservationId);
    db.prepare('DELETE FROM reservation_requirements WHERE reservation_id > ?').run(
      seed.reservationId,
    );
    db.prepare('DELETE FROM reservations WHERE reservation_id > ?').run(seed.reservationId);
    db.prepare('DELETE FROM slot_tables WHERE slot_id > ?').run(seed.slotId);
    db.prepare('DELETE FROM slots WHERE slot_id > ?').run(seed.slotId);
    db.prepare('DELETE FROM users WHERE user_id > ?').run(seed.userId);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
});

afterAll(async () => {
  if (server && server.exitCode === null) {
    await new Promise((resolve) => {
      server.once('exit', resolve);
      server.kill();
    });
  }

  db?.close();

  if (tmpDir) {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

const MINUTE = 60 * 1000;

// A slot starting in the given minutes (negative: already started) with the given tables
function createSlot(minutesFromNow, tableIds = [1]) {
  const start = new Date(Date.now() + minutesFromNow * MINUTE);
  const end = new Date(start.getTime() + 60 * MINUTE);
  const slotId = Number(
    db
      .prepare('INSERT INTO slots (start_at, end_at) VALUES (?, ?)')
      .run(start.toISOString(), end.toISOString()).lastInsertRowid,
  );
  for (const tableId of tableIds)
    db.prepare('INSERT INTO slot_tables (slot_id, table_id) VALUES (?, ?)').run(slotId, tableId);
  return { slotId, startAt: start.toISOString() };
}

const count = (sql, ...params) => db.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).get(...params).n;
const newReservations = () => count('reservations WHERE reservation_id > ?', seed.reservationId);
const newUsers = () => count('users WHERE user_id > ?', seed.userId);

async function getSlots(date, cookie) {
  const res = await fetch(`${BASE_URL}/api/slots?date=${date}`, {
    headers: cookie ? { Cookie: cookie } : {},
  });
  return { status: res.status, body: await res.json() };
}

describe('GET /api/slots', () => {
  it('returns the slots of a date with their availability, which closes earlier for hikers than for employees', async () => {
    const { start_at } = db.prepare('SELECT start_at FROM slots WHERE slot_id = 1').get();
    const soon = createSlot(60);
    const started = createSlot(-10);

    const [ofDay, invalid, soonForHiker, soonForEmployee, startedForEmployee] = await Promise.all([
      getSlots(localDate(start_at)),
      getSlots('not-a-date'),
      getSlots(localDate(soon.startAt)),
      getSlots(localDate(soon.startAt), cookies.employee),
      getSlots(localDate(started.startAt), cookies.employee),
    ]);
    const slotIn = (res, { slotId }) => res.body.find((slot) => slot.slotId === slotId);

    expect(ofDay.status).toBe(200);
    const demoSlotsOfDay = ofDay.body.filter((s) => [1, 2, 3].includes(s.slotId));
    expect(demoSlotsOfDay.map((s) => s.slotId)).toEqual([1, 2, 3]);
    expect(demoSlotsOfDay.every((s) => s.bookingAllowed && s.restrictionReason === null)).toBe(
      true,
    );
    expect(invalid).toEqual({ status: 400, body: { error: 'INVALID_DATE' } });
    expect(slotIn(soonForHiker, soon)).toMatchObject({
      bookingAllowed: false,
      restrictionReason: 'Less than 2 hours',
    });
    expect(slotIn(soonForEmployee, soon)).toMatchObject({
      bookingAllowed: true,
      restrictionReason: null,
    });
    expect(slotIn(startedForEmployee, started)).toMatchObject({
      bookingAllowed: false,
      restrictionReason: 'Already started',
    });
  });
});

describe('POST /api/reservations (hiker)', () => {
  it('rejects anonymous users and bookings that are invalid or cannot be made, saving nothing', async () => {
    const soon = createSlot(60);
    const cases = [
      ['slotId is not an id', { slotId: 'abc', partySize: 2 }, 400, 'INVALID_INPUT'],
      ['partySize is zero', { slotId: 4, partySize: 0 }, 400, 'INVALID_INPUT'],
      [
        'requirements is not a list',
        { slotId: 4, partySize: 2, requirements: 'vegan' },
        400,
        'INVALID_INPUT',
      ],
      [
        'a requirement is invalid',
        {
          slotId: 4,
          partySize: 2,
          requirements: [{ peopleCount: 1, description: 'peanuts', isAllergy: 'yes' }],
        },
        400,
        'INVALID_INPUT',
      ],
      [
        'requirements for more people than the party',
        {
          slotId: 4,
          partySize: 2,
          requirements: [{ peopleCount: 3, description: 'vegan', isAllergy: false }],
        },
        400,
        'INVALID_INPUT',
      ],
      ['the slot does not exist', { slotId: 999, partySize: 2 }, 404, 'SLOT_NOT_FOUND'],
      [
        'the slot starts in less than 2 hours',
        { slotId: soon.slotId, partySize: 2 },
        409,
        'BOOKING_TOO_LATE',
      ],
      // Anna already booked slot 1
      ['the hiker already booked the slot', { slotId: 1, partySize: 1 }, 409, 'ALREADY_BOOKED'],
      ['the party exceeds the free seats', { slotId: 4, partySize: 11 }, 409, 'NO_AVAILABILITY'],
    ];

    const [anonymous, ...results] = await Promise.all([
      book(null, { slotId: 4, partySize: 2 }),
      ...cases.map(([, body]) => book(cookies.anna, body)),
    ]);

    expect(anonymous.status).toBe(401);
    cases.forEach(([label, , status, error], i) => {
      expect({ label, ...results[i] }).toEqual({ label, status, body: { error } });
    });
    expect(newReservations()).toBe(0);
  });

  it('seats every party at the best tables and saves the reservation with its requirements', async () => {
    // T1 (4) and T3 (6): no single table fits 8 people
    const big = createSlot(72 * 60, [1, 3]);

    // different slots, so the order does not matter
    const [smallest, shared, split] = await Promise.all([
      book(cookies.anna, {
        slotId: 4,
        partySize: 3,
        requirements: [
          { peopleCount: 1, description: 'peanuts', isAllergy: true },
          { peopleCount: 2, description: '  vegetarian ', isAllergy: false },
        ],
      }),
      book(cookies.edward, { slotId: 1, partySize: 1 }),
      book(cookies.bruno, { slotId: big.slotId, partySize: 8 }),
    ]);

    // the smallest single table that fits
    expect(smallest).toEqual({
      status: 201,
      body: {
        reservationId: expect.any(Number),
        slotId: 4,
        partySize: 3,
        status: 'confirmed',
        requirements: [
          { peopleCount: 1, description: 'peanuts', isAllergy: true },
          { peopleCount: 2, description: 'vegetarian', isAllergy: false },
        ],
        tableAllocation: [{ tableId: 1, tableCode: 'T1', allocatedSeats: 3 }],
      },
    });
    const saved = db
      .prepare(
        `
      SELECT r.user_id, r.status, t.table_id, rt.allocated_seats
      FROM reservations r
      JOIN reservation_table rt ON rt.reservation_id = r.reservation_id
      JOIN slot_tables st ON st.slot_table_id = rt.slot_table_id
      JOIN tables t ON t.table_id = st.table_id
      WHERE r.reservation_id = ?
    `,
      )
      .all(smallest.body.reservationId);
    expect(saved.map((row) => ({ ...row }))).toEqual([
      { user_id: 3, status: 'confirmed', table_id: 1, allocated_seats: 3 },
    ]);
    const requirements = db
      .prepare(
        `
      SELECT people_count, description, is_allergy FROM reservation_requirements WHERE reservation_id = ? ORDER BY id
    `,
      )
      .all(smallest.body.reservationId);
    expect(requirements.map((row) => ({ ...row }))).toEqual([
      { people_count: 1, description: 'peanuts', is_allergy: 1 },
      { people_count: 2, description: 'vegetarian', is_allergy: 0 },
    ]);

    // T3 has 1 free seat next to Anna's party of 5: preferred to the empty T2 (4) and T5 (2)
    expect(shared.status).toBe(201);
    expect(shared.body.tableAllocation).toEqual([
      { tableId: 3, tableCode: 'T3', allocatedSeats: 1 },
    ]);
    expect(shared.body).not.toHaveProperty('requirements');

    // the fewest tables when no single table is big enough
    expect(split.status).toBe(201);
    expect(split.body.tableAllocation).toEqual([
      { tableId: 1, tableCode: 'T1', allocatedSeats: 4 },
      { tableId: 3, tableCode: 'T3', allocatedSeats: 4 },
    ]);
  });

  it('never overbooks when two users book the last seats at the same time', async () => {
    // 10 free seats in slot 4: only one party of 6 can fit
    const results = await Promise.all([
      book(cookies.anna, { slotId: 4, partySize: 6 }),
      book(cookies.bruno, { slotId: 4, partySize: 6 }),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const { seats } = db
      .prepare(
        `
      SELECT SUM(rt.allocated_seats) AS seats
      FROM reservation_table rt
      JOIN slot_tables st ON st.slot_table_id = rt.slot_table_id
      WHERE st.slot_id = 4
    `,
      )
      .get();
    expect(seats).toBe(6);
  });
});

describe('POST /api/reservations (employee)', () => {
  it('books for a registered, a new or a temporary hiker, also shortly before the slot', async () => {
    const soon = createSlot(60);
    const newHiker = {
      name: 'New Hiker',
      email: 'new-hiker@mountainhut.test',
      phone: '0123456789',
      emergency_contact: '  Maria Bianchi, 3331112222 ',
      notes: ' Mountain guide ',
      // a password sent by the employee is ignored
      password: 'chosen-password',
    };

    // slot 4 has 10 seats: the four parties of 2 fit
    const [registered, created, walkIn, sameName1, sameName2] = await Promise.all([
      book(cookies.employee, { slotId: 4, partySize: 2, hiker: { userId: 3 } }),
      book(cookies.employee, { slotId: 4, partySize: 2, hiker: newHiker }),
      book(cookies.employee, {
        slotId: soon.slotId,
        partySize: 2,
        hiker: { name: 'Walk-in Guest', phone: '0987654321' },
      }),
      book(cookies.employee, { slotId: 4, partySize: 2, hiker: { name: 'Same Name' } }),
      book(cookies.employee, { slotId: 4, partySize: 2, hiker: { name: 'Same Name' } }),
    ]);
    const savedReservation = (id) => ({
      ...db
        .prepare(
          `
      SELECT user_id, guest_name, guest_phone, created_by FROM reservations WHERE reservation_id = ?
    `,
        )
        .get(id),
    });

    // a registered hiker
    expect(registered.status).toBe(201);
    expect(registered.body.hiker).toEqual({
      userId: 3,
      name: 'Anna Winden',
      email: ANNA,
      phone: '+393401234567',
    });
    expect(registered.body).not.toHaveProperty('temporaryPassword');
    expect(savedReservation(registered.body.reservationId)).toEqual({
      user_id: 3,
      guest_name: null,
      guest_phone: null,
      created_by: 2,
    });

    // a new hiker, registered with the reservation with a temporary password
    expect(created.status).toBe(201);
    expect(created.body.hiker).toEqual({
      userId: expect.any(Number),
      name: 'New Hiker',
      email: newHiker.email,
      phone: newHiker.phone,
    });
    expect(created.body.temporaryPassword).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect({
      ...db
        .prepare(
          `
      SELECT role, name, email, password_to_change, emergency_contact, notes FROM users WHERE user_id = ?
    `,
        )
        .get(created.body.hiker.userId),
    }).toEqual({
      role: 'hiker',
      name: 'New Hiker',
      email: newHiker.email,
      password_to_change: 1,
      emergency_contact: 'Maria Bianchi, 3331112222',
      notes: 'Mountain guide',
    });
    expect(savedReservation(created.body.reservationId)).toMatchObject({
      user_id: created.body.hiker.userId,
      created_by: 2,
    });
    const [withTemporary, withChosen] = await Promise.all([
      fetch(`${BASE_URL}/api/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: newHiker.email, password: created.body.temporaryPassword }),
      }),
      fetch(`${BASE_URL}/api/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: newHiker.email, password: 'chosen-password' }),
      }),
    ]);
    expect(withTemporary.status).toBe(201);
    expect(await withTemporary.json()).toMatchObject({
      email: newHiker.email,
      role: 'hiker',
      passwordToChange: true,
    });
    expect(withChosen.status).toBe(401);

    // temporary hikers, also with the same name and without phone, less than 2 hours before the slot
    expect(walkIn.status).toBe(201);
    expect(walkIn.body.hiker).toEqual({
      userId: null,
      name: 'Walk-in Guest',
      email: null,
      phone: '0987654321',
    });
    expect(walkIn.body).not.toHaveProperty('temporaryPassword');
    expect(savedReservation(walkIn.body.reservationId)).toEqual({
      user_id: null,
      guest_name: 'Walk-in Guest',
      guest_phone: '0987654321',
      created_by: 2,
    });
    for (const res of [sameName1, sameName2]) {
      expect(res.status).toBe(201);
      expect(res.body.hiker).toEqual({ userId: null, name: 'Same Name', email: null, phone: null });
    }
  });

  it('rejects bookings without a valid hiker or that cannot be made, creating nothing', async () => {
    const started = createSlot(-10);
    const cases = [
      ['no hiker', { slotId: 4, partySize: 2 }, 400, 'INVALID_INPUT'],
      ['the hiker is a list', { slotId: 4, partySize: 2, hiker: [] }, 400, 'INVALID_INPUT'],
      [
        'userId is not an id',
        { slotId: 4, partySize: 2, hiker: { userId: 0 } },
        400,
        'INVALID_INPUT',
      ],
      [
        'a new hiker without phone',
        {
          slotId: 4,
          partySize: 2,
          hiker: { name: 'No Phone', email: 'no-phone@mountainhut.test' },
        },
        400,
        'INVALID_INPUT',
      ],
      [
        'a temporary hiker with a blank name',
        { slotId: 4, partySize: 2, hiker: { name: '   ' } },
        400,
        'INVALID_INPUT',
      ],
      [
        'a temporary hiker with a phone that is not text',
        { slotId: 4, partySize: 2, hiker: { name: 'Guest', phone: 123 } },
        400,
        'INVALID_INPUT',
      ],
      [
        'the userId does not exist',
        { slotId: 4, partySize: 2, hiker: { userId: 99999 } },
        404,
        'HIKER_NOT_FOUND',
      ],
      [
        'the userId is not a hiker (the employee)',
        { slotId: 4, partySize: 2, hiker: { userId: 2 } },
        404,
        'HIKER_NOT_FOUND',
      ],
      // Anna (userId 3) already booked slot 1
      [
        'the hiker already booked the slot',
        { slotId: 1, partySize: 1, hiker: { userId: 3 } },
        409,
        'ALREADY_BOOKED',
      ],
      [
        'the email of the new hiker is registered',
        {
          slotId: 4,
          partySize: 2,
          hiker: { name: 'Anna Again', email: ANNA, phone: '0123456789' },
        },
        409,
        'EMAIL_ALREADY_USED',
      ],
      [
        'the party of a new hiker does not fit',
        {
          slotId: 4,
          partySize: 11,
          hiker: {
            name: 'Unavailable',
            email: 'unavailable-hiker@mountainhut.test',
            phone: '0111111111',
          },
        },
        409,
        'NO_AVAILABILITY',
      ],
      [
        'the slot has already started',
        { slotId: started.slotId, partySize: 2, hiker: { name: 'Too Late' } },
        409,
        'BOOKING_TOO_LATE',
      ],
    ];

    const results = await Promise.all(cases.map(([, body]) => book(cookies.employee, body)));

    cases.forEach(([label, , status, error], i) => {
      expect({ label, ...results[i] }).toEqual({ label, status, body: { error } });
    });
    expect(newReservations()).toBe(0);
    expect(newUsers()).toBe(0);
  });
});

describe('GET /api/hikers', () => {
  it('lets only employees and wardens search hikers, with a search text', async () => {
    const search = async (cookie, text = 'Anna') => {
      const res = await fetch(`${BASE_URL}/api/hikers?search=${encodeURIComponent(text)}`, {
        headers: cookie ? { Cookie: cookie } : {},
      });
      return { status: res.status, body: await res.json() };
    };

    const [anonymous, hiker, employee, warden, blank] = await Promise.all([
      search(),
      search(cookies.anna),
      search(cookies.employee),
      search(cookies.warden),
      search(cookies.employee, '   '),
    ]);

    expect(anonymous.status).toBe(401);
    expect(hiker.status).toBe(403);
    expect(employee).toEqual({
      status: 200,
      body: [{ userId: 3, name: 'Anna Winden', email: ANNA, phone: '+393401234567' }],
    });
    expect(warden).toEqual(employee);
    expect(blank).toEqual({ status: 400, body: { error: 'INVALID_INPUT' } });
  });
});
