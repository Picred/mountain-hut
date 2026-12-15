import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

// The real backend runs on a temporary copy of the demo database (backend/db/init-db.js):
// routes, DAO, transactions and SQLite are all real, nothing is mocked.
const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
const PORT = 3217;
const BASE_URL = `http://localhost:${PORT}`;

// Every test creates its own slots in 3 days, so the demo reservations do not matter:
// a full slot has only T5 (2 seats), booked by Bruno. Anna and Edward join waiting lists through the API.
const ANNA = 'anna@mountainhut.test';
const BRUNO = 'bruno@mountainhut.test';
const EDWARD = 'edward@mountainhut.test';
const EMPLOYEE = 'employee@mountainhut.test';
const WARDEN = 'warden@mountainhut.test';
// Test hiker added by this file (no login): their waiting requests are saved directly in the database
const FRANK = 'frank@mountainhut.test';

let tmpDir;
let db;
let server;
let seed;
let frankId;
let serverOutput = '';
const cookies = {};

function startServer(dbPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('node', ['index.js'], {
      cwd: BACKEND_DIR,
      // real hours for the alerts and waiting list jobs, whatever backend/.env sets for demos:
      // scaled, the jobs write to the database every second while the tests run.
      // MAIL_USER empty: emails are printed, never sent
      env: {
        ...process.env,
        DB_PATH: dbPath,
        PORT: String(PORT),
        MISSING_HIKE_TIME_SCALE: '1',
        WAITING_LIST_TIME_SCALE: '1',
        MAIL_USER: '',
      },
    });
    proc.stdout.on('data', (chunk) => {
      serverOutput += chunk.toString();
      if (serverOutput.includes('backend running')) resolve(proc);
    });
    proc.once('exit', (code) => reject(new Error(`backend exited with code ${code}`)));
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

async function request(method, url, cookie, body) {
  const res = await fetch(`${BASE_URL}${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

const book = (cookie, body) => request('POST', '/api/reservations', cookie, body);
const joinWaitingList = (cookie, body) =>
  request('POST', '/api/reservations/waiting-list', cookie, body);
const acceptOffer = (cookie, reservationId) =>
  request('POST', `/api/reservations/${reservationId}/accept-offer`, cookie);
const cancelBooking = (cookie, reservationId) =>
  request('DELETE', `/api/reservations/${reservationId}`, cookie);

beforeAll(async () => {
  tmpDir = mkdtempSync(path.join(tmpdir(), 'mountain-hut-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  execFileSync('node', ['db/init-db.js'], {
    cwd: BACKEND_DIR,
    env: { ...process.env, DB_PATH: dbPath },
  });

  db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 5000');

  // created before the seed, so afterEach keeps it for the whole file
  frankId = Number(
    db
      .prepare(
        `
        INSERT INTO users (name, email, phone, password_hash, salt, role)
        VALUES ('Frank Test', ?, '0000000000', 'unused', 'unused', 'hiker')
    `,
      )
      .run(FRANK).lastInsertRowid,
  );

  seed = db
    .prepare(
      `
        SELECT (SELECT MAX(reservation_id) FROM reservations) AS reservationId,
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
    db.prepare('DELETE FROM waiting_list_offers WHERE reservation_id > ?').run(seed.reservationId);
    db.prepare('DELETE FROM reservation_table WHERE reservation_id > ?').run(seed.reservationId);
    db.prepare('DELETE FROM reservation_requirements WHERE reservation_id > ?').run(
      seed.reservationId,
    );
    db.prepare('DELETE FROM reservations WHERE reservation_id > ?').run(seed.reservationId);
    db.prepare('DELETE FROM slot_tables WHERE slot_id > ?').run(seed.slotId);
    db.prepare('DELETE FROM slots WHERE slot_id > ?').run(seed.slotId);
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
    rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5 });
  }
});

const MINUTE = 60 * 1000;
const IN_3_DAYS = 3 * 24 * 60;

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

// A slot with only T5 (2 seats), filled by Bruno: full, so others can join its waiting list
async function fullSlot(minutesFromNow = IN_3_DAYS) {
  const { slotId } = createSlot(minutesFromNow, [5]);
  const booked = await book(cookies.bruno, { slotId, partySize: 2 });
  expect(booked.status).toBe(201);
  return { slotId, brunoReservationId: booked.body.reservationId };
}

// A full slot whose seats Bruno frees: Anna, waiting with 2 people, gets the offer
async function pendingOffer(minutesFromNow = IN_3_DAYS) {
  const { slotId, brunoReservationId } = await fullSlot(minutesFromNow);
  const joined = await joinWaitingList(cookies.anna, { slotId, partySize: 2 });
  expect(joined.status).toBe(201);
  expect((await cancelBooking(cookies.bruno, brunoReservationId)).status).toBe(200);
  return { slotId, reservationId: joined.body.reservationId };
}

// A waiting request saved in the database, newer than the ones created before it
function waitingRequest(slotId, userId, partySize) {
  return Number(
    db
      .prepare(
        `
        INSERT INTO reservations (slot_id, user_id, created_by, party_size, status)
        VALUES (?, ?, ?, ?, 'waiting')
    `,
      )
      .run(slotId, userId, userId, partySize).lastInsertRowid,
  );
}

const count = (sql, ...params) => db.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).get(...params).n;
const newReservations = () => count('reservations WHERE reservation_id > ?', seed.reservationId);
const statusOf = (reservationId) =>
  db.prepare('SELECT status FROM reservations WHERE reservation_id = ?').get(reservationId).status;
const heldSeats = (reservationId) =>
  db
    .prepare(
      'SELECT COALESCE(SUM(allocated_seats), 0) AS n FROM reservation_table WHERE reservation_id = ?',
    )
    .get(reservationId).n;
const offerOf = (reservationId) =>
  db
    .prepare(
      `
    SELECT offered_at AS offeredAt, expires_at AS expiresAt, email_sent_at AS emailSentAt
    FROM waiting_list_offers WHERE reservation_id = ?
`,
    )
    .get(reservationId);

// The emails printed by the backend (MAIL_USER is empty) after the given position of its output
const emailsSince = (from, subject) =>
  serverOutput
    .slice(from)
    .split('[mail] SMTP is not configured, email NOT sent.')
    .filter((block) => block.includes(`Subject: ${subject}`));

// Emails are sent after the response: wait until the one for the given address is printed
const waitForEmail = (from, subject, to) =>
  vi.waitFor(
    () => {
      const email = emailsSince(from, subject).find((block) => block.includes(`To: ${to}`));
      expect(email).toBeDefined();
      return email;
    },
    { timeout: 3000, interval: 50 },
  );

// Runs labelled requests together and checks status and error of each
async function expectErrors(cases) {
  const results = await Promise.all(cases.map(([, run]) => run()));
  cases.forEach(([label, , status, error], i) => {
    expect({ label, status: results[i].status, error: results[i].body?.error }).toEqual({
      label,
      status,
      error,
    });
  });
}

describe('POST /api/reservations/waiting-list', () => {
  it('adds hikers to the waiting list of a full slot, with or without requirements, without seats', async () => {
    const { slotId } = await fullSlot();

    // the party may be larger than the slot: its capacity can be increased later
    const [anna, edward] = await Promise.all([
      joinWaitingList(cookies.anna, {
        slotId,
        partySize: 8,
        requirements: [{ peopleCount: 1, description: 'vegetarian', isAllergy: false }],
      }),
      joinWaitingList(cookies.edward, { slotId, partySize: 8 }),
    ]);

    expect(anna.status).toBe(201);
    expect(anna.body).toEqual({
      reservationId: expect.any(Number),
      slotId,
      partySize: 8,
      status: 'waiting',
      requirements: [{ peopleCount: 1, description: 'vegetarian', isAllergy: false }],
      tableAllocation: [],
    });
    expect(edward.status).toBe(201);
    expect(edward.body).toEqual({
      reservationId: expect.any(Number),
      slotId,
      partySize: 8,
      status: 'waiting',
      tableAllocation: [],
    });

    // saved as waiting, with the requirements and no seats
    expect([anna, edward].map((res) => statusOf(res.body.reservationId))).toEqual([
      'waiting',
      'waiting',
    ]);
    expect(
      count('reservation_requirements WHERE reservation_id = ?', anna.body.reservationId),
    ).toBe(1);
    expect([anna, edward].map((res) => heldSeats(res.body.reservationId))).toEqual([0, 0]);
  });

  it('rejects anonymous users, staff and requests that cannot join the waiting list, saving nothing', async () => {
    const { slotId } = await fullSlot();
    // the time is checked before the seats: this slot does not need to be full
    const soonSlot = createSlot(10, [5]);
    const emptySlot = createSlot(IN_3_DAYS);
    // Edward is already on the waiting list of the full slot
    expect((await joinWaitingList(cookies.edward, { slotId, partySize: 2 })).status).toBe(201);
    const before = newReservations();

    const join = (cookie, body) => () => joinWaitingList(cookie, body);
    const requirement = (fields) => [
      { peopleCount: 1, description: 'vegetarian', isAllergy: false, ...fields },
    ];

    await expectErrors([
      ['not logged in', join(null, { slotId, partySize: 3 }), 401, 'UNAUTHORIZED'],
      ['an employee', join(cookies.employee, { slotId, partySize: 3 }), 403, 'FORBIDDEN'],
      ['a warden', join(cookies.warden, { slotId, partySize: 3 }), 403, 'FORBIDDEN'],

      [
        'slotId is a string',
        join(cookies.anna, { slotId: 'aaa', partySize: 3 }),
        400,
        'INVALID_INPUT',
      ],
      [
        'slotId is negative',
        join(cookies.anna, { slotId: -1, partySize: 3 }),
        400,
        'INVALID_INPUT',
      ],
      ['slotId is null', join(cookies.anna, { slotId: null, partySize: 3 }), 400, 'INVALID_INPUT'],
      ['partySize is zero', join(cookies.anna, { slotId, partySize: 0 }), 400, 'INVALID_INPUT'],
      [
        'partySize is a string',
        join(cookies.anna, { slotId, partySize: 'aaa' }),
        400,
        'INVALID_INPUT',
      ],
      [
        'requirements is a string',
        join(cookies.anna, { slotId, partySize: 2, requirements: 'aaa' }),
        400,
        'INVALID_INPUT',
      ],
      [
        'peopleCount is a string',
        join(cookies.anna, {
          slotId,
          partySize: 2,
          requirements: requirement({ peopleCount: 'aaa' }),
        }),
        400,
        'INVALID_INPUT',
      ],
      [
        'peopleCount is zero',
        join(cookies.anna, { slotId, partySize: 2, requirements: requirement({ peopleCount: 0 }) }),
        400,
        'INVALID_INPUT',
      ],
      [
        'description is null',
        join(cookies.anna, {
          slotId,
          partySize: 2,
          requirements: requirement({ description: null }),
        }),
        400,
        'INVALID_INPUT',
      ],
      [
        'isAllergy is a string',
        join(cookies.anna, {
          slotId,
          partySize: 2,
          requirements: requirement({ isAllergy: 'false' }),
        }),
        400,
        'INVALID_INPUT',
      ],
      [
        'requirements for more people than the party',
        join(cookies.anna, { slotId, partySize: 1, requirements: requirement({ peopleCount: 2 }) }),
        400,
        'INVALID_INPUT',
      ],

      [
        'the slot does not exist',
        join(cookies.anna, { slotId: 99999, partySize: 3 }),
        404,
        'SLOT_NOT_FOUND',
      ],

      [
        'the slot starts in less than 2 hours',
        join(cookies.anna, { slotId: soonSlot.slotId, partySize: 1 }),
        409,
        'BOOKING_TOO_LATE',
      ],
      [
        'the hiker already booked the slot',
        join(cookies.bruno, { slotId, partySize: 1 }),
        409,
        'ALREADY_BOOKED',
      ],
      [
        'the hiker is already on the waiting list',
        join(cookies.edward, { slotId, partySize: 1 }),
        409,
        'ALREADY_BOOKED',
      ],
      [
        'the party fits: book instead',
        join(cookies.anna, { slotId: emptySlot.slotId, partySize: 1 }),
        409,
        'SEATS_AVAILABLE',
      ],
    ]);

    // nothing was saved
    expect(newReservations()).toBe(before);
  });
});

describe('waiting list offers', () => {
  it('offers the seats freed by a cancellation, holding them for the hiker until the deadline', async () => {
    const { slotId, brunoReservationId } = await fullSlot();
    const joined = await joinWaitingList(cookies.anna, { slotId, partySize: 2 });
    const reservationId = joined.body.reservationId;
    const from = serverOutput.length;

    expect((await cancelBooking(cookies.bruno, brunoReservationId)).status).toBe(200);

    // the offer is created in the same transaction as the cancellation, with the seats held
    expect(statusOf(reservationId)).toBe('offered');
    expect(heldSeats(reservationId)).toBe(2);
    // the slot starts in 3 days: the offer lasts 6 hours
    const offer = offerOf(reservationId);
    expect(new Date(offer.expiresAt) - new Date(offer.offeredAt)).toBe(6 * 60 * MINUTE);

    // the held seats are not free for others
    expect((await book(cookies.edward, { slotId, partySize: 1 })).body.error).toBe(
      'NO_AVAILABILITY',
    );

    // Anna sees the offer with its deadline among her reservations
    const mine = await request('GET', '/api/reservations', cookies.anna);
    expect(mine.body.find((r) => r.reservationId === reservationId)).toMatchObject({
      status: 'offered',
      offer: { offeredAt: offer.offeredAt, expiresAt: offer.expiresAt },
    });

    // she gets the offer email once, with the held tables
    const email = await waitForEmail(from, 'Mountain Hut - Table available', ANNA);
    expect(email).toContain('Tables (held for you): T5 (2)');
    await vi.waitFor(() => expect(offerOf(reservationId).emailSentAt).not.toBeNull());
    expect(emailsSince(from, 'Mountain Hut - Table available')).toHaveLength(1);
  });

  it('offers the seats freed by a change to the largest party that fits, then to the oldest request', async () => {
    // T1 (4 seats) fully booked by Bruno
    const { slotId } = createSlot(IN_3_DAYS, [1]);
    const booked = await book(cookies.bruno, { slotId, partySize: 4 });
    expect(booked.status).toBe(201);

    // from the oldest: Anna (1 person), Edward (2), Frank (2)
    const anna = (await joinWaitingList(cookies.anna, { slotId, partySize: 1 })).body.reservationId;
    const edward = (await joinWaitingList(cookies.edward, { slotId, partySize: 2 })).body
      .reservationId;
    const frank = waitingRequest(slotId, frankId, 2);

    // Bruno's party becomes 2 people: 2 seats are freed
    const changed = await request(
      'PATCH',
      `/api/reservations/${booked.body.reservationId}`,
      cookies.bruno,
      { partySize: 2 },
    );
    expect(changed.status).toBe(200);

    // the parties of 2 come before Anna, even if she is older; Edward is older than Frank
    expect([anna, edward, frank].map(statusOf)).toEqual(['waiting', 'offered', 'waiting']);
    expect(heldSeats(edward)).toBe(2);
  });
});

describe('POST /api/reservations/:reservationId/accept-offer', () => {
  it('confirms the reservation of an accepted offer, keeping its tables', async () => {
    const { slotId, reservationId } = await pendingOffer();
    const from = serverOutput.length;

    const res = await acceptOffer(cookies.anna, reservationId);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      reservationId,
      slotId,
      partySize: 2,
      status: 'confirmed',
      requirements: [],
      tableAllocation: [{ tableId: 5, tableCode: 'T5', allocatedSeats: 2 }],
    });
    expect(statusOf(reservationId)).toBe('confirmed');
    // the offer row is kept as history
    expect(offerOf(reservationId)).toBeDefined();

    await waitForEmail(from, 'Mountain Hut - Booking confirmation', ANNA);

    // an offer is accepted only once
    expect((await acceptOffer(cookies.anna, reservationId)).body.error).toBe('OFFER_NOT_PENDING');
  });

  it('rejects offers that cannot be accepted, changing nothing', async () => {
    // pending offers on slots at different times (a hiker has one request per slot)
    const offer = await pendingOffer(IN_3_DAYS);
    const expired = await pendingOffer(IN_3_DAYS + 120);
    const started = await pendingOffer(IN_3_DAYS + 240);
    // Anna still waiting on a full slot, and confirmed on a free one
    const { slotId: fullSlotId } = await fullSlot(IN_3_DAYS + 360);
    const waiting = (await joinWaitingList(cookies.anna, { slotId: fullSlotId, partySize: 2 })).body
      .reservationId;
    const confirmed = (
      await book(cookies.anna, { slotId: createSlot(IN_3_DAYS, [1]).slotId, partySize: 2 })
    ).body.reservationId;

    // the deadline has passed, or the slot has started (before the job cancels them)
    const ago = (minutes) => new Date(Date.now() - minutes * MINUTE).toISOString();
    db.prepare(
      'UPDATE waiting_list_offers SET offered_at = ?, expires_at = ? WHERE reservation_id = ?',
    ).run(ago(7 * 60), ago(60), expired.reservationId);
    db.prepare('UPDATE slots SET start_at = ?, end_at = ? WHERE slot_id = ?').run(
      ago(10),
      ago(-50),
      started.slotId,
    );

    const accept = (cookie, reservationId) => () => acceptOffer(cookie, reservationId);

    await expectErrors([
      ['not logged in', accept(null, offer.reservationId), 401, 'UNAUTHORIZED'],
      ['an employee', accept(cookies.employee, offer.reservationId), 403, 'FORBIDDEN'],
      ['a warden', accept(cookies.warden, offer.reservationId), 403, 'FORBIDDEN'],

      ['the id is not a number', accept(cookies.anna, 'abc'), 400, 'INVALID_INPUT'],
      ['the id is zero', accept(cookies.anna, 0), 400, 'INVALID_INPUT'],

      [
        'the reservation does not exist',
        accept(cookies.anna, 999999),
        404,
        'RESERVATION_NOT_FOUND',
      ],
      ['the offer of another hiker', accept(cookies.edward, offer.reservationId), 403, 'FORBIDDEN'],

      ['the request is still waiting', accept(cookies.anna, waiting), 409, 'OFFER_NOT_PENDING'],
      [
        'the reservation is already confirmed',
        accept(cookies.anna, confirmed),
        409,
        'OFFER_NOT_PENDING',
      ],
      [
        'the deadline has passed',
        accept(cookies.anna, expired.reservationId),
        409,
        'OFFER_EXPIRED',
      ],
      ['the slot has started', accept(cookies.anna, started.reservationId), 409, 'OFFER_EXPIRED'],
    ]);

    // nothing changed
    expect([offer, expired, started].map((o) => statusOf(o.reservationId))).toEqual([
      'offered',
      'offered',
      'offered',
    ]);
    expect([waiting, confirmed].map(statusOf)).toEqual(['waiting', 'confirmed']);
  });
});

describe('DELETE /api/reservations/:reservationId (waiting list)', () => {
  it('withdraws a waiting request or a pending offer, giving the held seats to the next party', async () => {
    const { slotId, brunoReservationId } = await fullSlot();
    // from the oldest, all of 2 people: Anna gets the offer when Bruno cancels
    const anna = (await joinWaitingList(cookies.anna, { slotId, partySize: 2 })).body.reservationId;
    const edward = (await joinWaitingList(cookies.edward, { slotId, partySize: 2 })).body
      .reservationId;
    const frank = waitingRequest(slotId, frankId, 2);
    const beforeBruno = serverOutput.length;
    await cancelBooking(cookies.bruno, brunoReservationId);
    expect(statusOf(anna)).toBe('offered');
    // Bruno's cancellation email is printed after the response: wait for it before the withdrawals
    await waitForEmail(beforeBruno, 'Mountain Hut - Booking cancellation', BRUNO);
    const from = serverOutput.length;

    // Edward leaves the waiting list, then Anna refuses the offer
    expect(await cancelBooking(cookies.edward, edward)).toEqual({
      status: 200,
      body: { reservationId: edward, status: 'cancelled' },
    });
    expect(await cancelBooking(cookies.anna, anna)).toEqual({
      status: 200,
      body: { reservationId: anna, status: 'cancelled' },
    });

    // the seats held for Anna go to Frank, the next in line
    expect([anna, edward, frank].map(statusOf)).toEqual(['cancelled', 'cancelled', 'offered']);
    expect(heldSeats(anna)).toBe(0);
    expect(heldSeats(frank)).toBe(2);
    await waitForEmail(from, 'Mountain Hut - Table available', FRANK);

    // no cancellation email: they never had a confirmed booking
    expect(emailsSince(from, 'Mountain Hut - Booking cancellation')).toEqual([]);
  });
});
