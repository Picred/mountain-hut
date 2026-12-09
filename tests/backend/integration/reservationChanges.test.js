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
const PORT = 3212;
const BASE_URL = `http://localhost:${PORT}`;

// Demo data: slot 6 (in eight days) is empty with T1 (4), T2 (4), T3 (6) and T5 (2).
// Anna booked slot 1 (reservation 1, tomorrow) and slot 2 (reservation 5), Bruno's reservation 7 is cancelled.
// Changes are admitted until 48 hours before the booked slot starts.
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
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

const book = (cookie, body) => request('POST', '/api/reservations', cookie, body);
const change = (cookie, reservationId, body) => request('PATCH', `/api/reservations/${reservationId}`, cookie, body);
const detail = (cookie, reservationId) => request('GET', `/api/reservations/${reservationId}`, cookie);
const floor = (cookie, slotId) => request('GET', `/api/slots/${slotId}/floor`, cookie);
const rearrange = (cookie, slotId, reservations) => request('PUT', `/api/slots/${slotId}/allocations`, cookie, { reservations });

// Creates a slot starting in the given hours with the given tables and returns its id
function createSlot(hours, tableIds) {
  const start = new Date(Date.now() + hours * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const { lastInsertRowid: slotId } = db.prepare('INSERT INTO slots (start_at, end_at) VALUES (?, ?)')
    .run(start.toISOString(), end.toISOString());
  for (const tableId of tableIds) {
    db.prepare('INSERT INTO slot_tables (slot_id, table_id) VALUES (?, ?)').run(slotId, tableId);
  }
  return Number(slotId);
}

// As Anna, books a new slot starting in the given hours (72) with T1 (4) and T3 (6), returns the slot and the reservation
async function annaBooks(body, hours = 72) {
  const slotId = createSlot(hours, [1, 3]);
  const res = await book(cookies.anna, { slotId, ...body });
  expect(res.status).toBe(201);
  return { slotId, reservation: res.body };
}

// Runs labelled requests together and checks status and error of each
async function expectErrors(cases) {
  const results = await Promise.all(cases.map(([, run]) => run()));
  cases.forEach(([label, , status, error], i) => {
    expect({ label, status: results[i].status, error: results[i].body?.error }).toEqual({ label, status, error });
  });
}

const moveSlotStart = (slotId, minutes) => db.prepare('UPDATE slots SET start_at = ? WHERE slot_id = ?')
  .run(new Date(Date.now() + minutes * 60 * 1000).toISOString(), slotId);

function savedReservation(reservationId) {
  const reservation = db.prepare('SELECT slot_id, party_size FROM reservations WHERE reservation_id = ?')
    .get(reservationId);
  const tables = db.prepare(`
    SELECT st.slot_id, st.table_id, rt.allocated_seats
    FROM reservation_table rt
    JOIN slot_tables st ON st.slot_table_id = rt.slot_table_id
    WHERE rt.reservation_id = ?
    ORDER BY st.table_id
  `).all(reservationId);
  const requirements = db.prepare(`
    SELECT people_count, description, is_allergy
    FROM reservation_requirements
    WHERE reservation_id = ?
    ORDER BY id
  `).all(reservationId);
  return JSON.parse(JSON.stringify({ ...reservation, tables, requirements }));
}

const MAIL_MARKER = '[mail] SMTP is not configured, email NOT sent.';

// the emails printed by the backend after the given position of its output
function emailsSince(from) {
  return serverOutput.slice(from)
    .split(MAIL_MARKER)
    .slice(1)
    .map((block) => ({
      to: block.match(/^To: (.*)$/m)?.[1],
      subject: block.match(/^Subject: (.*)$/m)?.[1],
      text: block,
    }));
}

const changeEmailsSince = (from) =>
  emailsSince(from).filter((email) => email.subject?.startsWith('Mountain Hut - Booking updates'));


async function waitForChangeEmails(from, count = 1) {
  return vi.waitFor(() => {
    const emails = changeEmailsSince(from);
    expect(emails).toHaveLength(count);
    return emails;
  }, { timeout: 3000, interval: 50 });
}

const requirementIds = (reservationId) => db
  .prepare('SELECT id FROM reservation_requirements WHERE reservation_id = ? ORDER BY id')
  .all(reservationId)
  .map((row) => row.id);

beforeAll(async () => {
  tmpDir = mkdtempSync(path.join(tmpdir(), 'mountain-hut-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  execFileSync('node', ['db/init-db.js'], { cwd: BACKEND_DIR, env: { ...process.env, DB_PATH: dbPath } });

  db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 5000');
  seed = db.prepare(`
    SELECT (SELECT MAX(reservation_id) FROM reservations) AS reservationId,
           (SELECT MAX(slot_id) FROM slots) AS slotId
  `).get();

  server = await startServer(dbPath);

  // logged in once for the whole file: every login hashes the password (scrypt), which is slow
  [cookies.anna, cookies.bruno, cookies.edward, cookies.employee, cookies.warden] =
    await Promise.all([ANNA, BRUNO, EDWARD, EMPLOYEE, WARDEN].map(loginAs));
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

const vegan = (peopleCount = 1) => ({ peopleCount, description: 'vegan', isAllergy: false });
const peanuts = (peopleCount = 1) => ({ peopleCount, description: 'peanuts', isAllergy: true });

describe('PATCH /api/reservations/:reservationId (hiker)', () => {
  it('rejects anonymous users and invalid, unknown, foreign, closed or impossible changes, saving nothing', async () => {
    // changes are admitted until 48 hours before the slot
    const { reservation: late } = await annaBooks({ partySize: 2 }, 47);
    const { reservation } = await annaBooks({ partySize: 2, requirements: [peanuts(2)] });
    const id = reservation.reservationId;
    const before = savedReservation(id);
    const lateBefore = savedReservation(late.reservationId);
    const [otherReservationRequirementId] = requirementIds(1);
    const soonSlotId = createSlot(1, [1]);
    const anna = (reservationId, body) => () => change(cookies.anna, reservationId, body);

    await expectErrors([
      ['not logged in', () => change(null, 1, { partySize: 2 }), 401, 'UNAUTHORIZED'],
      ['reservation id is not an id', anna('abc', { partySize: 2 }), 400, 'INVALID_INPUT'],
      ['nothing to change', anna(id, {}), 400, 'INVALID_INPUT'],
      ['slotId is not an id', anna(id, { slotId: 'x' }), 400, 'INVALID_INPUT'],
      ['partySize is zero', anna(id, { partySize: 0 }), 400, 'INVALID_INPUT'],
      ['requirements is a list', anna(id, { requirements: [] }), 400, 'INVALID_INPUT'],
      ['requirements is null', anna(id, { requirements: null }), 400, 'INVALID_INPUT'],
      ['add is not a list', anna(id, { requirements: { add: {} } }), 400, 'INVALID_INPUT'],
      ['a requirement to add has a blank description', anna(id, { requirements: { add: [{ peopleCount: 1, description: ' ', isAllergy: false }] } }), 400, 'INVALID_INPUT'],
      ['a requirement to update has no valid id', anna(id, { requirements: { update: [{ id: 0, ...vegan() }] } }), 400, 'INVALID_INPUT'],
      ['a requirement removed twice', anna(id, { requirements: { remove: [5, 5] } }), 400, 'INVALID_INPUT'],
      ['a requirement updated and removed', anna(id, { requirements: { update: [{ id: 5, ...vegan() }], remove: [5] } }), 400, 'INVALID_INPUT'],
      ['a hiker cannot choose the tables', anna(id, { allocation: [{ tableId: 3, seats: 2 }] }), 400, 'INVALID_INPUT'],
      ['requirements for more people than the party', anna(id, { requirements: { add: [vegan()] } }), 400, 'INVALID_INPUT'],
      ['a party smaller than its requirements', anna(id, { partySize: 1 }), 400, 'INVALID_INPUT'],
      ['the reservation does not exist', anna(999, { partySize: 2 }), 404, 'RESERVATION_NOT_FOUND'],
      ['a requirement of another reservation', anna(id, { requirements: { remove: [otherReservationRequirementId] } }), 404, 'REQUIREMENT_NOT_FOUND'],
      ['the new slot does not exist', anna(id, { slotId: 999 }), 404, 'SLOT_NOT_FOUND'],
      ['the reservation of another hiker', () => change(cookies.edward, 1, { partySize: 2 }), 403, 'FORBIDDEN'],
      ['a cancelled reservation', () => change(cookies.bruno, 7, { partySize: 3 }), 409, 'RESERVATION_NOT_EDITABLE'],
      ['less than 48 hours before the slot', anna(late.reservationId, { partySize: 3 }), 409, 'EDIT_WINDOW_EXPIRED'],
      ['the new slot starts in less than 2 hours', anna(id, { slotId: soonSlotId }), 409, 'BOOKING_TOO_LATE'],
      ['a slot the hiker already booked', anna(id, { slotId: 1 }), 409, 'ALREADY_BOOKED'],
      ['the new party does not fit', anna(id, { partySize: 11 }), 409, 'NO_AVAILABILITY'],
    ]);

    expect(savedReservation(id)).toEqual(before);
    expect(savedReservation(late.reservationId)).toEqual(lateBefore);
  });

  it('changes party size, slot and requirements, seating the party again only when needed', async () => {
    const [bigger, moved, smaller, withRequirements] = await Promise.all([
      annaBooks({ partySize: 3 }),
      annaBooks({ partySize: 2 }),
      annaBooks({ partySize: 4, requirements: [vegan()] }),
      annaBooks({ partySize: 3, requirements: [peanuts(), { ...vegan(2), description: 'vegetarian' }] }),
    ]);
    const [peanutsId, vegetarianId] = requirementIds(withRequirements.reservation.reservationId);

    // each change on its own reservation and slot
    const [biggerRes, movedRes, smallerRes, requirementsRes] = await Promise.all([
      change(cookies.anna, bigger.reservation.reservationId, { partySize: 8 }),
      change(cookies.anna, moved.reservation.reservationId, { slotId: 6 }),
      change(cookies.anna, smaller.reservation.reservationId, { partySize: 2 }),
      change(cookies.anna, withRequirements.reservation.reservationId, {
        requirements: {
          update: [{ id: peanutsId, peopleCount: 1, description: 'nuts', isAllergy: true }],
          remove: [vegetarianId],
          add: [{ peopleCount: 2, description: '  vegan  ', isAllergy: false }],
        },
      }),
    ]);

    // a bigger party is seated again over the fewest tables
    expect(biggerRes).toEqual({
      status: 200,
      body: {
        reservationId: bigger.reservation.reservationId,
        slotId: bigger.slotId,
        partySize: 8,
        status: 'confirmed',
        requirements: [],
        tableAllocation: [
          { tableId: 1, tableCode: 'T1', allocatedSeats: 4 },
          { tableId: 3, tableCode: 'T3', allocatedSeats: 4 },
        ],
      },
    });
    expect(savedReservation(bigger.reservation.reservationId)).toEqual({
      slot_id: bigger.slotId,
      party_size: 8,
      tables: [
        { slot_id: bigger.slotId, table_id: 1, allocated_seats: 4 },
        { slot_id: bigger.slotId, table_id: 3, allocated_seats: 4 },
      ],
      requirements: [],
    });

    // moved to slot 6, the seats of the old slot are free again
    expect(movedRes.status).toBe(200);
    expect(movedRes.body).toMatchObject({ slotId: 6, partySize: 2, tableAllocation: [{ tableId: 5, tableCode: 'T5', allocatedSeats: 2 }] });
    expect(savedReservation(moved.reservation.reservationId).tables).toEqual([{ slot_id: 6, table_id: 5, allocated_seats: 2 }]);
    expect((await request('GET', `/api/slots/${moved.slotId}/availability?partySize=10`, null)).body.available).toBe(true);

    // a smaller party, still bigger than its requirements
    expect(smallerRes.status).toBe(200);
    expect(savedReservation(smaller.reservation.reservationId)).toMatchObject({
      party_size: 2,
      tables: [{ slot_id: smaller.slotId, table_id: 1, allocated_seats: 2 }],
      requirements: [{ people_count: 1, description: 'vegan', is_allergy: 0 }],
    });

    // requirements added, updated and removed, without moving the party
    expect(requirementsRes.status).toBe(200);
    expect(requirementsRes.body.requirements).toEqual([
      { id: peanutsId, peopleCount: 1, description: 'nuts', isAllergy: true },
      { id: expect.any(Number), peopleCount: 2, description: 'vegan', isAllergy: false },
    ]);
    expect(savedReservation(withRequirements.reservation.reservationId)).toEqual({
      slot_id: withRequirements.slotId,
      party_size: 3,
      tables: [{ slot_id: withRequirements.slotId, table_id: 1, allocated_seats: 3 }],
      requirements: [
        { people_count: 1, description: 'nuts', is_allergy: 1 },
        { people_count: 2, description: 'vegan', is_allergy: 0 },
      ],
    });
  });
});

describe('GET /api/reservations', () => {
  it("lists only the hiker's reservations, latest slot first, with the details needed to change them", async () => {
    const { slotId, reservation } = await annaBooks({ partySize: 3, requirements: [peanuts()] });
    const saved = db.prepare(`
      SELECT s.start_at, s.end_at, r.created_at
      FROM reservations r JOIN slots s ON s.slot_id = r.slot_id
      WHERE r.reservation_id = ?
    `).get(reservation.reservationId);

    const [anonymous, res] = await Promise.all([
      request('GET', '/api/reservations', null),
      request('GET', '/api/reservations', cookies.anna),
    ]);

    expect(anonymous).toEqual({ status: 401, body: { error: 'UNAUTHORIZED' } });
    expect(res.status).toBe(200);
    expect(res.body.map((r) => r.reservationId)).toEqual([reservation.reservationId, 5, 1]);
    expect(res.body[0]).toEqual({
      reservationId: reservation.reservationId,
      slotId,
      startAt: saved.start_at,
      endAt: saved.end_at,
      partySize: 3,
      status: 'confirmed',
      createdAt: saved.created_at,
      offer: null,
      requirements: [
        { id: requirementIds(reservation.reservationId)[0], peopleCount: 1, description: 'peanuts', isAllergy: true },
      ],
      tableAllocation: [{ tableId: 1, tableCode: 'T1', allocatedSeats: 3 }],
    });
  });
});

describe('PATCH /api/reservations/:reservationId (employee)', () => {
  it("changes party, requirements, slot and seating of another hiker's reservation", async () => {
    const [grown, requirements, chosen, reduced, moved] = await Promise.all([
      annaBooks({ partySize: 3 }),
      annaBooks({ partySize: 4, requirements: [{ ...vegan(), description: 'vegetarian' }, vegan()] }),
      annaBooks({ partySize: 3 }),
      annaBooks({ partySize: 3 }),
      annaBooks({ partySize: 3 }),
    ]);
    const [vegetarianId, veganId] = requirementIds(requirements.reservation.reservationId);
    const employee = (booking, body) => change(cookies.employee, booking.reservation.reservationId, body);

    const [grownRes, requirementsRes, chosenRes, reducedRes, movedRes] = await Promise.all([
      employee(grown, { partySize: 5 }),
      employee(requirements, {
        requirements: {
          add: [peanuts()],
          update: [{ id: vegetarianId, peopleCount: 2, description: 'gluten-free', isAllergy: false }],
          remove: [veganId],
        },
      }),
      employee(chosen, { partySize: 5, allocation: [{ tableId: 1, seats: 2 }, { tableId: 3, seats: 3 }] }),
      employee(reduced, { partySize: 2 }),
      employee(moved, { slotId: 6 }),
    ]);

    // the new people use the current table first
    expect(grownRes.status).toBe(200);
    expect(grownRes.body).toMatchObject({
      reservationId: grown.reservation.reservationId,
      slotId: grown.slotId,
      partySize: 5,
      status: 'confirmed',
      tableAllocation: [
        { tableId: 1, tableCode: 'T1', allocatedSeats: 4 },
        { tableId: 3, tableCode: 'T3', allocatedSeats: 1 },
      ],
      overbookedTables: [],
    });
    expect(savedReservation(grown.reservation.reservationId)).toEqual({
      slot_id: grown.slotId,
      party_size: 5,
      tables: [
        { slot_id: grown.slotId, table_id: 1, allocated_seats: 4 },
        { slot_id: grown.slotId, table_id: 3, allocated_seats: 1 },
      ],
      requirements: [],
    });

    expect(requirementsRes.status).toBe(200);
    expect(requirementsRes.body.requirements).toEqual([
      { id: vegetarianId, peopleCount: 2, description: 'gluten-free', isAllergy: false },
      { id: expect.any(Number), peopleCount: 1, description: 'peanuts', isAllergy: true },
    ]);
    expect(savedReservation(requirements.reservation.reservationId).requirements).toEqual([
      { people_count: 2, description: 'gluten-free', is_allergy: 0 },
      { people_count: 1, description: 'peanuts', is_allergy: 1 },
    ]);

    // the final seating chosen by the employee
    expect(chosenRes.status).toBe(200);
    expect(chosenRes.body.tableAllocation).toEqual([
      { tableId: 1, tableCode: 'T1', allocatedSeats: 2 },
      { tableId: 3, tableCode: 'T3', allocatedSeats: 3 },
    ]);
    expect(savedReservation(chosen.reservation.reservationId).tables).toEqual([
      { slot_id: chosen.slotId, table_id: 1, allocated_seats: 2 },
      { slot_id: chosen.slotId, table_id: 3, allocated_seats: 3 },
    ]);

    // a smaller party at a single table stays there
    expect(reducedRes.status).toBe(200);
    expect(savedReservation(reduced.reservation.reservationId)).toMatchObject({
      party_size: 2,
      tables: [{ slot_id: reduced.slotId, table_id: 1, allocated_seats: 2 }],
    });

    // moved to another slot, the party is seated again automatically
    expect(movedRes.status).toBe(200);
    expect(movedRes.body).toMatchObject({ slotId: 6, partySize: 3, tableAllocation: [{ tableId: 1, tableCode: 'T1', allocatedSeats: 3 }] });
    expect(savedReservation(moved.reservation.reservationId).tables).toEqual([{ slot_id: 6, table_id: 1, allocated_seats: 3 }]);
  });

  it('rejects invalid or impossible changes, rolling back everything', async () => {
    const [{ reservation }, split, started] = await Promise.all([
      annaBooks({ partySize: 3, requirements: [vegan()] }),
      // over T1 (4) and T3 (4 of 6)
      annaBooks({ partySize: 8 }),
      annaBooks({ partySize: 2 }),
    ]);
    // Bruno takes the last 2 seats of T3 in the slot of the split party
    expect((await book(cookies.bruno, { slotId: split.slotId, partySize: 2 })).status).toBe(201);
    moveSlotStart(started.slotId, -10);
    const startedSlotId = createSlot(-1, [1]);
    const id = reservation.reservationId;
    const [requirementId] = requirementIds(id);
    const [otherReservationRequirementId] = requirementIds(1);
    const before = savedReservation(id);
    const splitBefore = savedReservation(split.reservation.reservationId);
    const employee = (reservationId, body) => () => change(cookies.employee, reservationId, body);

    await expectErrors([
      ['an empty allocation', employee(id, { allocation: [] }), 400, 'INVALID_INPUT'],
      ['an allocation that is not a list', employee(id, { allocation: { tableId: 1, seats: 3 } }), 400, 'INVALID_INPUT'],
      ['no seats at a table', employee(id, { allocation: [{ tableId: 1, seats: 0 }] }), 400, 'INVALID_INPUT'],
      ['seats not an integer', employee(id, { allocation: [{ tableId: 1, seats: 1.5 }] }), 400, 'INVALID_INPUT'],
      ['the same table twice', employee(id, { allocation: [{ tableId: 1, seats: 1 }, { tableId: 1, seats: 2 }] }), 400, 'INVALID_INPUT'],
      ['a table not in the slot', employee(id, { allocation: [{ tableId: 2, seats: 3 }] }), 400, 'TABLE_NOT_IN_SLOT'],
      ['fewer seats than the party', employee(id, { allocation: [{ tableId: 1, seats: 2 }] }), 400, 'ALLOCATION_MISMATCH'],
      ['requirement changes with a wrong allocation', employee(id, {
        partySize: 4,
        requirements: { update: [{ id: requirementId, ...peanuts(2) }] },
        allocation: [{ tableId: 1, seats: 3 }],
      }), 400, 'ALLOCATION_MISMATCH'],
      ['requirements for more people than the party', employee(id, { requirements: { add: [vegan(3)] } }), 400, 'INVALID_INPUT'],
      ['a requirement of another reservation', employee(id, { requirements: { remove: [otherReservationRequirementId] } }), 404, 'REQUIREMENT_NOT_FOUND'],
      ['a smaller party over more tables', employee(split.reservation.reservationId, { partySize: 6 }), 400, 'ALLOCATION_REQUIRED'],
      ['a table over its seats', employee(split.reservation.reservationId, { allocation: [{ tableId: 1, seats: 2 }, { tableId: 3, seats: 6 }] }), 409, 'TABLE_OVERBOOKED'],
      ['the new party does not fit', employee(id, { partySize: 20 }), 409, 'NO_AVAILABILITY'],
      ['the reservation does not exist', employee(99999, { partySize: 2 }), 404, 'RESERVATION_NOT_FOUND'],
      ['a cancelled reservation', employee(7, { partySize: 3 }), 409, 'RESERVATION_NOT_EDITABLE'],
      ['the slot has already started', employee(started.reservation.reservationId, { partySize: 3 }), 409, 'SLOT_ALREADY_STARTED'],
      ['the new slot does not exist', employee(id, { slotId: 999 }), 404, 'SLOT_NOT_FOUND'],
      ['the new slot has already started', employee(id, { slotId: startedSlotId }), 409, 'BOOKING_TOO_LATE'],
      ['a slot the hiker already booked', employee(id, { slotId: 1 }), 409, 'ALREADY_BOOKED'],
    ]);

    expect(savedReservation(id)).toEqual(before);
    expect(savedReservation(split.reservation.reservationId)).toEqual(splitBefore);
  });

  it('emails the hiker, not the employee, only when the reservation of a registered hiker really changes', async () => {
    const { slotId, reservation } = await annaBooks({ partySize: 3 });
    const guest = await book(cookies.employee, { slotId, partySize: 2, hiker: { name: 'Guest', phone: '3331234567' } });
    expect(guest.status).toBe(201);
    const from = serverOutput.length;

    // no email: the same seating as now, an invalid change, the change of a guest without email
    const [same, invalid, ofGuest] = await Promise.all([
      change(cookies.employee, reservation.reservationId, { allocation: [{ tableId: 1, seats: 3 }] }),
      change(cookies.employee, reservation.reservationId, { partySize: 20 }),
      change(cookies.employee, guest.body.reservationId, { partySize: 3 }),
    ]);
    expect([same.status, invalid.status, ofGuest.status]).toEqual([200, 409, 200]);

    // a real change: the only email
    expect((await change(cookies.employee, reservation.reservationId, { partySize: 4 })).status).toBe(200);

    const [email] = await waitForChangeEmails(from);
    expect(email.to).toBe(ANNA);
    expect(email.text).toContain('has been updated by our staff');
    expect(email.text).toContain('Party size: 3 people -> 4 people');
    expect(changeEmailsSince(from)).toHaveLength(1);
  });
});

describe('GET /api/reservations/:reservationId and GET /api/slots/:slotId/floor', () => {
  it('show the reservation and the floor map with seating and dietary information to employees and wardens only', async () => {
    const { slotId, reservation } = await annaBooks({ partySize: 3, requirements: [peanuts()] });

    const [
      detailRes, detailWarden, detailAnonymous, detailHiker, detailInvalid, detailMissing,
      floorRes, floorWarden, floorAnonymous, floorHiker, floorInvalid, floorMissing,
    ] = await Promise.all([
      detail(cookies.employee, reservation.reservationId),
      detail(cookies.warden, reservation.reservationId),
      detail(null, reservation.reservationId),
      detail(cookies.anna, reservation.reservationId),
      detail(cookies.employee, 'abc'),
      detail(cookies.employee, 99999),
      floor(cookies.employee, slotId),
      floor(cookies.warden, slotId),
      floor(null, slotId),
      floor(cookies.anna, slotId),
      floor(cookies.employee, 'abc'),
      floor(cookies.employee, 999999),
    ]);

    expect(detailRes.status).toBe(200);
    expect(detailRes.body).toMatchObject({
      reservationId: reservation.reservationId,
      slotId,
      partySize: 3,
      status: 'confirmed',
      hiker: { email: ANNA, isGuest: false },
      requirements: [{ id: expect.any(Number), peopleCount: 1, description: 'peanuts', isAllergy: true }],
      tableAllocation: reservation.tableAllocation,
    });
    expect(detailWarden).toEqual(detailRes);

    expect(floorRes.status).toBe(200);
    expect(floorRes.body.slot.slotId).toBe(slotId);
    expect(floorRes.body.reservations).toHaveLength(1);
    expect(floorRes.body.reservations[0]).toMatchObject({
      reservationId: reservation.reservationId,
      partySize: 3,
      editable: true,
      hasRequirements: true,
      hasAllergy: true,
      allocation: [{ tableId: 1, tableCode: 'T1', seats: 3 }],
    });
    expect(floorRes.body.tables).toHaveLength(2);
    expect(floorRes.body.tables.find((table) => table.tableId === 1)).toMatchObject({
      seats: 4,
      bookedSeats: 3,
      remainingSeats: 1,
      guests: [{ reservationId: reservation.reservationId, allocatedSeats: 3, hasRequirements: true, hasAllergy: true }],
    });
    expect(floorRes.body.tables.find((table) => table.tableId === 3)).toMatchObject({ seats: 6, bookedSeats: 0, remainingSeats: 6, guests: [] });
    expect(floorWarden).toEqual(floorRes);

    for (const [res, status, error] of [
      [detailAnonymous, 401], [detailHiker, 403], [detailInvalid, 400, 'INVALID_INPUT'], [detailMissing, 404, 'RESERVATION_NOT_FOUND'],
      [floorAnonymous, 401], [floorHiker, 403], [floorInvalid, 400, 'INVALID_INPUT'], [floorMissing, 404, 'SLOT_NOT_FOUND'],
    ]) {
      expect(res.status).toBe(status);
      if (error) expect(res.body.error).toBe(error);
    }
  });
});

describe('PUT /api/slots/:slotId/allocations', () => {
  // A slot with Anna (3), Bruno (3) and Edward (2)
  async function slotWithThreeParties() {
    const { slotId, reservation } = await annaBooks({ partySize: 3 });
    const second = await book(cookies.bruno, { slotId, partySize: 3 });
    const third = await book(cookies.edward, { slotId, partySize: 2 });
    expect([second.status, third.status]).toEqual([201, 201]);
    return { slotId, first: reservation.reservationId, second: second.body.reservationId, third: third.body.reservationId };
  }

  it('rearranges several reservations at once, for employees and wardens only, without changing the others', async () => {
    const { slotId, first, second, third } = await slotWithThreeParties();
    const unchanged = savedReservation(third);
    const firstBefore = savedReservation(first);
    const moves = [
      { reservationId: first, tables: [{ tableId: 3, seats: 3 }] },
      { reservationId: second, tables: [{ tableId: 1, seats: 2 }, { tableId: 3, seats: 1 }] },
    ];

    const [anonymous, hiker] = await Promise.all([rearrange(null, slotId, moves), rearrange(cookies.anna, slotId, moves)]);
    expect([anonymous.status, hiker.status]).toEqual([401, 403]);
    expect(savedReservation(first)).toEqual(firstBefore);

    const res = await rearrange(cookies.employee, slotId, moves);

    expect(res.status).toBe(200);
    expect(res.body.slotId).toBe(slotId);
    expect(res.body.changedReservationIds).toEqual([first, second]);
    expect(res.body.overbookedTables).toEqual([]);
    expect(savedReservation(first).tables).toEqual([{ slot_id: slotId, table_id: 3, allocated_seats: 3 }]);
    expect(savedReservation(second).tables).toEqual([
      { slot_id: slotId, table_id: 1, allocated_seats: 2 },
      { slot_id: slotId, table_id: 3, allocated_seats: 1 },
    ]);
    expect(savedReservation(third)).toEqual(unchanged);
    // The returned floor reflects the new allocation
    expect(res.body.floor.reservations.find((r) => r.reservationId === first).allocation)
      .toEqual([{ tableId: 3, tableCode: 'T3', seats: 3 }]);

    // the warden can do it too; a reservation already seated as asked does not change
    const byWarden = await rearrange(cookies.warden, slotId, [
      { reservationId: first, tables: [{ tableId: 1, seats: 2 }, { tableId: 3, seats: 1 }] },
      { reservationId: third, tables: unchanged.tables.map((t) => ({ tableId: t.table_id, seats: t.allocated_seats })) },
    ]);
    expect(byWarden.status).toBe(200);
    expect(byWarden.body.changedReservationIds).toEqual([first]);
  });

  it('rejects invalid rearrangements, rolling back all of them', async () => {
    const { slotId, first, second, third } = await slotWithThreeParties();
    const cancelled = (await book(cookies.employee, { slotId, partySize: 1, hiker: { name: 'Gone' } })).body.reservationId;
    db.prepare("UPDATE reservations SET status = 'cancelled' WHERE reservation_id = ?").run(cancelled);
    const startedSlotId = createSlot(-1, [1]);
    const before = [first, second, third].map(savedReservation);
    const toT3 = (reservationId, seats) => ({ reservationId, tables: [{ tableId: 3, seats }] });
    const employee = (id, moves) => () => rearrange(cookies.employee, id, moves);

    await expectErrors([
      ['the second move is wrong', employee(slotId, [toT3(first, 3), { reservationId: second, tables: [{ tableId: 1, seats: 2 }] }]), 400, 'ALLOCATION_MISMATCH'],
      ['the slot id is not an id', employee('abc', [toT3(first, 3)]), 400, 'INVALID_INPUT'],
      ['no moves', employee(slotId, []), 400, 'INVALID_INPUT'],
      ['a move without tables', employee(slotId, [{ reservationId: first }]), 400, 'INVALID_INPUT'],
      ['the same reservation twice', employee(slotId, [toT3(first, 3), toT3(first, 3)]), 400, 'INVALID_INPUT'],
      ['a reservation of another slot', employee(slotId, [{ reservationId: 1, tables: [{ tableId: 1, seats: 1 }] }]), 400, 'RESERVATION_NOT_IN_SLOT'],
      ['the slot does not exist', employee(999999, [toT3(first, 3)]), 404, 'SLOT_NOT_FOUND'],
      ['the reservation does not exist', employee(slotId, [toT3(99999, 3)]), 404, 'RESERVATION_NOT_FOUND'],
      ['a cancelled reservation', employee(slotId, [toT3(cancelled, 1)]), 409, 'RESERVATION_NOT_EDITABLE'],
      ['the slot has already started', employee(startedSlotId, [toT3(first, 3)]), 409, 'SLOT_ALREADY_STARTED'],
      ['more people than the seats of a table', employee(slotId, [toT3(first, 3), toT3(second, 3), toT3(third, 2)]), 409, 'TABLE_OVERBOOKED'],
    ]);

    expect([first, second, third].map(savedReservation)).toEqual(before);
  });
});
