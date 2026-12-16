import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

// The real backend runs on a temporary copy of the demo database (backend/db/init-db.js):
// routes, DAO, transactions and SQLite are all real, nothing is mocked.
const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
const PORT = 3203;
const BASE_URL = `http://localhost:${PORT}`;

// Demo data: Anna owns reservation 1 (slot 1, tables), Bruno's reservation 7 is already cancelled.
// Every test books its own slots, so the demo reservations are never cancelled.
const ANNA = 'anna@mountainhut.test';
const BRUNO = 'bruno@mountainhut.test';
const EDWARD = 'edward@mountainhut.test';
const EMPLOYEE = 'employee@mountainhut.test';
const WARDEN = 'warden@mountainhut.test';

let tmpDir;
let db;
let server;
let seed;
let serverOutput = '';

function startServer(dbPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('node', ['index.js'], {
      cwd: BACKEND_DIR,
      env: { ...process.env, DB_PATH: dbPath, PORT: String(PORT), MAIL_USER: '' },
    });
    proc.stdout.on('data', (chunk) => {
      serverOutput += chunk.toString();
      if (serverOutput.includes('backend running')) resolve(proc);
    });
    proc.on('exit', (code) => reject(new Error(`backend exited with code ${code}`)));
  });
}

async function loginAs(email) {
  const res = await fetch(`${BASE_URL}/api/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'password' }),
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
const cancel = (cookie, reservationId, body) =>
  request('DELETE', `/api/reservations/${reservationId}`, cookie, body);

// The cancellation email printed by the backend (MAIL_USER is empty) after the given position of its output
const cancellationEmail = (from) =>
  vi.waitFor(
    () => {
      const email = serverOutput
        .slice(from)
        .split('[mail] SMTP is not configured, email NOT sent.')
        .find((block) => block.includes('Subject: Mountain Hut - Booking cancellation'));
      expect(email).toBeDefined();
      return email;
    },
    { timeout: 3000, interval: 50 },
  );

// Creates a slot starting in the given hours with the given tables and returns its id
function createSlot(hours, tableIds) {
  const start = new Date(Date.now() + hours * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const { lastInsertRowid: slotId } = db
    .prepare('INSERT INTO slots (start_at, end_at) VALUES (?, ?)')
    .run(start.toISOString(), end.toISOString());
  for (const tableId of tableIds) {
    db.prepare('INSERT INTO slot_tables (slot_id, table_id) VALUES (?, ?)').run(slotId, tableId);
  }
  return Number(slotId);
}

// Session cookies, logged in once for the whole file: every login hashes the password (scrypt), which is slow
const cookies = {};

// As Anna, books a new slot starting in 72 hours with T1 (4 seats), returns the slot and the reservation
async function annaBooks(body = { partySize: 2 }) {
  const slotId = createSlot(72, [1]);
  const res = await book(cookies.anna, { slotId, ...body });
  expect(res.status).toBe(201);
  return { slotId, reservation: res.body };
}

const savedStatus = (reservationId) =>
  db.prepare('SELECT status FROM reservations WHERE reservation_id = ?').get(reservationId).status;
const allocatedSeats = (reservationId) =>
  db
    .prepare(
      'SELECT COALESCE(SUM(allocated_seats), 0) AS seats FROM reservation_table WHERE reservation_id = ?',
    )
    .get(reservationId).seats;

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
           (SELECT MAX(slot_id) FROM slots) AS slotId
  `,
    )
    .get();

  server = await startServer(dbPath);

  const users = { anna: ANNA, bruno: BRUNO, edward: EDWARD, employee: EMPLOYEE, warden: WARDEN };
  await Promise.all(
    Object.entries(users).map(async ([name, email]) => {
      cookies[name] = await loginAs(email);
    }),
  );
}, 20000);

// Every test starts from the demo data: remove what the previous test created
afterEach(() => {
  db.prepare('DELETE FROM reservations WHERE reservation_id > ?').run(seed.reservationId);
  db.prepare('DELETE FROM slot_tables WHERE slot_id > ?').run(seed.slotId);
  db.prepare('DELETE FROM slots WHERE slot_id > ?').run(seed.slotId);
});

afterAll(async () => {
  if (server && server.exitCode === null) {
    await new Promise((resolve) => {
      server.once('exit', resolve);
      server.kill();
    });
  }
  db?.close();
  if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
});

// Moves the slot so that it starts in the given minutes (negative: already started)
const moveSlot = (slotId, minutes) =>
  db
    .prepare('UPDATE slots SET start_at = ?, end_at = ? WHERE slot_id = ?')
    .run(
      new Date(Date.now() + minutes * 60 * 1000).toISOString(),
      new Date(Date.now() + (minutes + 60) * 60 * 1000).toISOString(),
      slotId,
    );

describe('DELETE /api/reservations/:reservationId', () => {
  it('rejects anonymous users, invalid or unknown ids, other hikers and inactive reservations, changing nothing', async () => {
    const seatsBefore = allocatedSeats(1);

    const [anonymous, invalid, unknown, ofAnother, inactive] = await Promise.all([
      cancel(null, 1),
      Promise.all(['abc', '0', '-1', '1.5'].map((id) => cancel(cookies.anna, id))),
      cancel(cookies.anna, 99999),
      // reservation 1 belongs to Anna
      cancel(cookies.bruno, 1),
      // the demo reservation 7 was already cancelled by Bruno
      cancel(cookies.bruno, 7),
    ]);

    expect(anonymous.status).toBe(401);
    for (const res of invalid)
      expect(res).toMatchObject({ status: 400, body: { error: 'INVALID_INPUT' } });
    expect(unknown).toMatchObject({ status: 404, body: { error: 'RESERVATION_NOT_FOUND' } });
    expect(ofAnother).toMatchObject({ status: 403, body: { error: 'FORBIDDEN' } });
    expect(inactive).toMatchObject({ status: 409, body: { error: 'RESERVATION_NOT_CANCELLABLE' } });

    expect(savedStatus(1)).toBe('confirmed');
    expect(allocatedSeats(1)).toBe(seatsBefore);
  });

  it('cancels the reservation, releases its seats for other hikers and emails the hiker without a reason', async () => {
    // T1 has 4 seats: Anna takes all of them, so Edward cannot book
    const { slotId, reservation } = await annaBooks({
      partySize: 4,
      requirements: [{ peopleCount: 1, description: 'vegan', isAllergy: false }],
    });
    const cookie = cookies.anna;
    const edward = cookies.edward;
    expect((await book(edward, { slotId, partySize: 2 })).body.error).toBe('NO_AVAILABILITY');
    const from = serverOutput.length;

    // a reason sent by a hiker is ignored
    const res = await cancel(cookie, reservation.reservationId, { reason: 'Changed plans' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ reservationId: reservation.reservationId, status: 'cancelled' });
    expect(savedStatus(reservation.reservationId)).toBe('cancelled');
    expect(allocatedSeats(reservation.reservationId)).toBe(0);

    const email = await cancellationEmail(from);
    expect(email).toContain('has been successfully cancelled');
    expect(email).not.toContain('Reason:');

    // The hiker still sees it among their reservations, as cancelled and without tables
    const mine = await request('GET', '/api/reservations', cookie);
    expect(mine.body.find((r) => r.reservationId === reservation.reservationId)).toMatchObject({
      status: 'cancelled',
      tableAllocation: [],
    });

    // it cannot be cancelled twice, and its seats are free again
    // (both are transactions: the backend runs them one at a time)
    const [again, edwardBooks] = await Promise.all([
      cancel(cookie, reservation.reservationId),
      book(edward, { slotId, partySize: 2 }),
    ]);
    expect(again).toMatchObject({ status: 409, body: { error: 'RESERVATION_NOT_CANCELLABLE' } });
    expect(edwardBooks.status).toBe(201);
  });

  it('lets the hiker cancel shortly before or after the slot starts', async () => {
    const soon = await annaBooks();
    const started = await annaBooks();
    // Cancellation remains available after the booking/change cutoff and slot start.
    moveSlot(soon.slotId, 30);
    moveSlot(started.slotId, -10);

    const [cancelledSoon, cancelledStarted] = await Promise.all([
      cancel(cookies.anna, soon.reservation.reservationId),
      cancel(cookies.anna, started.reservation.reservationId),
    ]);

    expect(cancelledSoon.status).toBe(200);
    expect(savedStatus(soon.reservation.reservationId)).toBe('cancelled');
    expect(cancelledStarted.status).toBe(200);
    expect(cancelledStarted.body).toMatchObject({
      reservationId: started.reservation.reservationId,
      status: 'cancelled',
    });
    expect(savedStatus(started.reservation.reservationId)).toBe('cancelled');
  });

  it('lets the hiker cancel a reservation made for them by an employee, but not the employee', async () => {
    const slotId = createSlot(72, [1]);
    const booked = await book(cookies.employee, { slotId, partySize: 2, hiker: { userId: 5 } });
    expect(booked.status).toBe(201);

    // the reservation belongs to the hiker, not to the employee who entered it
    expect((await cancel(cookies.employee, booked.body.reservationId)).status).toBe(403);
    expect((await cancel(cookies.edward, booked.body.reservationId)).status).toBe(200);
  });
});

describe('DELETE /api/reservations/:reservationId (warden)', () => {
  it('cancels any active reservation, also of a guest, and emails the hiker with the reason', async () => {
    const slotId = createSlot(72, [2]);
    const [{ reservation }, guest] = await Promise.all([
      annaBooks({ partySize: 3 }),
      book(cookies.employee, {
        slotId,
        partySize: 2,
        hiker: { name: 'Guest', phone: '3331234567' },
      }),
    ]);
    expect(guest.status).toBe(201);
    const warden = cookies.warden;
    const from = serverOutput.length;

    const res = await cancel(warden, reservation.reservationId, {
      reason: 'Hut closed for bad weather',
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ reservationId: reservation.reservationId, status: 'cancelled' });
    expect(savedStatus(reservation.reservationId)).toBe('cancelled');
    expect(allocatedSeats(reservation.reservationId)).toBe(0);

    const email = await cancellationEmail(from);
    expect(email).toContain(`To: ${ANNA}`);
    expect(email).toContain('has been cancelled by our staff');
    expect(email).toContain('Reason: Hut closed for bad weather');

    // a guest without an account has nobody to email
    expect((await cancel(warden, guest.body.reservationId)).status).toBe(200);
    expect(savedStatus(guest.body.reservationId)).toBe('cancelled');

    // a reservation already cancelled stays as it is, also for the warden
    expect(await cancel(warden, 7)).toMatchObject({
      status: 409,
      body: { error: 'RESERVATION_NOT_CANCELLABLE' },
    });
  });
});
