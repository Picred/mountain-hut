import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

// US18: GET /api/slots/:slotId/affected-reservations.
// The real backend runs on a temporary copy of the demo database (backend/db/init-db.js):
// routes, service, DAO and SQLite are all real, nothing is mocked.
const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
const PORT = 3218;
const BASE_URL = `http://localhost:${PORT}`;

const ANNA = 'anna@mountainhut.test';
const EMPLOYEE = 'employee@mountainhut.test';
const WARDEN = 'warden@mountainhut.test';

const MESSAGE = 'These are the reservations that will be affected if the slot is closed.';

let tmpDir;
let db;
let server;
let seed;
let annaId;
let wardenId;
const cookies = {};

function startServer(dbPath) {
  return new Promise((resolve, reject) => {
    let output = '';
    const proc = spawn('node', ['index.js'], {
      cwd: BACKEND_DIR,
      // real hours for the background jobs; MAIL_USER empty: emails are printed, never sent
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
      output += chunk.toString();
      if (output.includes('backend running')) resolve(proc);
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

async function getAffectedReservations(cookie, slotId) {
  const res = await fetch(`${BASE_URL}/api/slots/${slotId}/affected-reservations`, {
    headers: cookie ? { Cookie: cookie } : {},
  });
  return { status: res.status, body: await res.json() };
}

const userIdOf = (email) =>
  db.prepare('SELECT user_id AS id FROM users WHERE email = ?').get(email).id;

// An open slot in 3 days with no tables and no reservations
function createEmptySlot() {
  const start = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  return Number(
    db
      .prepare('INSERT INTO slots (start_at, end_at) VALUES (?, ?)')
      .run(start.toISOString(), end.toISOString()).lastInsertRowid,
  );
}

// userId null: a guest reservation entered by the staff, with a guest name instead of a user
function addReservation(slotId, status, createdAt, partySize = 2, userId = annaId) {
  return Number(
    db
      .prepare(
        `
        INSERT INTO reservations (slot_id, user_id, guest_name, guest_phone, created_by, party_size, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        slotId,
        userId,
        userId === null ? 'Guest Test' : null,
        userId === null ? '0000000000' : null,
        wardenId,
        partySize,
        status,
        createdAt,
      ).lastInsertRowid,
  );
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

  annaId = userIdOf(ANNA);
  wardenId = userIdOf(WARDEN);
  seed = db
    .prepare(
      `
        SELECT (SELECT MAX(reservation_id) FROM reservations) AS reservationId,
               (SELECT MAX(slot_id) FROM slots) AS slotId
    `,
    )
    .get();

  server = await startServer(dbPath);

  [cookies.anna, cookies.employee, cookies.warden] = await Promise.all(
    [ANNA, EMPLOYEE, WARDEN].map((email) => loginAs(email)),
  );
}, 20000);

// Every test starts from the demo data. Reservations go first:
// reservations.slot_id is ON DELETE RESTRICT, so their slot cannot be deleted before them.
afterEach(() => {
  db.prepare('DELETE FROM reservations WHERE reservation_id > ?').run(seed.reservationId);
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
  if (tmpDir) rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5 });
});

describe('GET /api/slots/:slotId/affected-reservations', () => {
  it('returns the confirmed, waiting and offered reservations of the slot, oldest first', async () => {
    const slotId = createEmptySlot();
    const waiting = addReservation(slotId, 'waiting', '2026-01-01T10:00:02.000Z', 3);
    const confirmed = addReservation(slotId, 'confirmed', '2026-01-01T10:00:00.000Z');
    addReservation(slotId, 'cancelled', '2026-01-01T10:00:01.000Z');
    const offered = addReservation(slotId, 'offered', '2026-01-01T10:00:03.000Z', 1);
    const guest = addReservation(slotId, 'confirmed', '2026-01-01T10:00:04.000Z', 4, null);
    // a reservation of another slot is never listed
    addReservation(createEmptySlot(), 'confirmed', '2026-01-01T09:00:00.000Z');

    const res = await getAffectedReservations(cookies.warden, slotId);

    expect(res).toEqual({
      status: 200,
      body: {
        slotId,
        count: 4,
        message: MESSAGE,
        affectedReservations: [
          {
            reservationId: confirmed,
            slotId,
            userId: annaId,
            partySize: 2,
            status: 'confirmed',
            createdAt: '2026-01-01T10:00:00.000Z',
          },
          {
            reservationId: waiting,
            slotId,
            userId: annaId,
            partySize: 3,
            status: 'waiting',
            createdAt: '2026-01-01T10:00:02.000Z',
          },
          {
            reservationId: offered,
            slotId,
            userId: annaId,
            partySize: 1,
            status: 'offered',
            createdAt: '2026-01-01T10:00:03.000Z',
          },
          {
            reservationId: guest,
            slotId,
            userId: null,
            partySize: 4,
            status: 'confirmed',
            createdAt: '2026-01-01T10:00:04.000Z',
          },
        ],
      },
    });
  });

  it('returns an empty list for a slot without active reservations', async () => {
    const slotId = createEmptySlot();
    addReservation(slotId, 'cancelled', '2026-01-01T10:00:00.000Z');

    const res = await getAffectedReservations(cookies.warden, slotId);

    expect(res).toEqual({
      status: 200,
      body: { slotId, affectedReservations: [], count: 0, message: MESSAGE },
    });
  });

  it('rejects anonymous users, hikers, employees, and invalid slot ids', async () => {
    const cases = [
      ['not logged in', null, 1, 401, 'UNAUTHORIZED'],
      ['hiker', cookies.anna, 1, 403, 'FORBIDDEN'],
      ['employee', cookies.employee, 1, 403, 'FORBIDDEN'],
      ['zero', cookies.warden, 0, 400, 'INVALID_INPUT'],
      ['negative', cookies.warden, -1, 400, 'INVALID_INPUT'],
      ['not a number', cookies.warden, 'abc', 400, 'INVALID_INPUT'],
    ];

    const results = await Promise.all(
      cases.map(([, cookie, slotId]) => getAffectedReservations(cookie, slotId)),
    );

    cases.forEach(([label, , , status, error], i) => {
      expect({ label, status: results[i].status, error: results[i].body.error }).toEqual({
        label,
        status,
        error,
      });
    });
  });
});
