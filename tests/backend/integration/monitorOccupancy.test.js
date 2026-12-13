import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';

const BACKEND_DIR = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../../backend'
);

const PORT = 3208;
const BASE_URL = `http://localhost:${PORT}`;

const EMPLOYEE = 'employee@mountainhut.test';
const HIKER = 'anna@mountainhut.test';
const WARDEN = 'warden@mountainhut.test';

let tmpDir;
let db;
let server;
let employeeId;
let hikerId;
let seed;
const cookies = {};

function startServer(dbPath) {
    return new Promise((resolve, reject) => {
        const proc = spawn('node', ['index.js'], {
            cwd: BACKEND_DIR,
            env: {
                ...process.env,
                DB_PATH: dbPath,
                PORT: String(PORT),
                // real hours for the alerts job, whatever backend/.env sets for demos:
                // scaled, the job writes to the database every second while the tests run
                MISSING_HIKE_TIME_SCALE: '1',
            },
        });

        let started = false;

        proc.stdout.on('data', (chunk) => {
            if (!started && chunk.toString().includes('backend running')) {
                started = true;
                resolve(proc);
            }
        });

        proc.once('exit', (code) => {
            if (!started) {
                reject(new Error(`Backend exited with code ${code}`));
            }
        });

        proc.once('error', reject);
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

async function getCapacity(cookie, query = '') {
    const res = await fetch(`${BASE_URL}/api/slots/capacity${query}`, {
        headers: cookie ? { Cookie: cookie } : {},
    });

    return {
        status: res.status,
        body: await res.json().catch(() => null),
    };
}

// Create an isolated slot in the future, without modifying demo slots.
function createSlot(daysFromNow, tableSeats = []) {
    const start = new Date();
    start.setUTCDate(start.getUTCDate() + daysFromNow);
    start.setUTCHours(12, 0, 0, 0);

    const end = new Date(start.getTime() + 60 * 60 * 1000);

    const result = db.prepare(`
    INSERT INTO slots (start_at, end_at, menu)
    VALUES (?, ?, ?)
  `).run(start.toISOString(), end.toISOString(), 'Test menu');

    const slotId = Number(result.lastInsertRowid);
    const tables = [];

    for (const [index, seats] of tableSeats.entries()) {
        const tableResult = db.prepare(`
      INSERT INTO tables (table_code, seats)
      VALUES (?, ?)
    `).run(`US12-${slotId}-${index}`, seats);

        const tableId = Number(tableResult.lastInsertRowid);

        const assignment = db.prepare(`
      INSERT INTO slot_tables (slot_id, table_id)
      VALUES (?, ?)
    `).run(slotId, tableId);

        tables.push({
            tableId,
            slotTableId: Number(assignment.lastInsertRowid),
            code: `US12-${slotId}-${index}`,
            seats,
        });
    }

    return {
        slotId,
        startAt: start.toISOString(),
        endAt: end.toISOString(),
        tables,
    };
}

// Insert a real reservation and its allocated seats.
function createReservation(slot, allocations, status = 'confirmed') {
    const partySize = allocations.reduce(
        (sum, allocation) => sum + allocation.seats,
        0
    );

    const result = db.prepare(`
    INSERT INTO reservations
      (slot_id, user_id, created_by, party_size, status)
    VALUES (?, ?, ?, ?, ?)
  `).run(slot.slotId, hikerId, employeeId, partySize, status);

    const reservationId = Number(result.lastInsertRowid);

    for (const allocation of allocations) {
        db.prepare(`
      INSERT INTO reservation_table
        (reservation_id, slot_table_id, allocated_seats)
      VALUES (?, ?, ?)
    `).run(
            reservationId,
            slot.tables[allocation.tableIndex].slotTableId,
            allocation.seats
        );
    }

    return reservationId;
}

beforeAll(async () => {
    tmpDir = mkdtempSync(path.join(tmpdir(), 'mountain-hut-us12-'));
    const dbPath = path.join(tmpDir, 'test.sqlite');

    execFileSync('node', ['db/init-db.js'], {
        cwd: BACKEND_DIR,
        env: { ...process.env, DB_PATH: dbPath },
    });

    db = new DatabaseSync(dbPath);
    db.exec('PRAGMA busy_timeout = 5000');

    employeeId = db.prepare(
        'SELECT user_id FROM users WHERE email = ?'
    ).get(EMPLOYEE).user_id;

    hikerId = db.prepare(
        'SELECT user_id FROM users WHERE email = ?'
    ).get(HIKER).user_id;

    seed = db.prepare(`
    SELECT
      (SELECT COALESCE(MAX(reservation_id), 0) FROM reservations) AS reservationId,
      (SELECT COALESCE(MAX(slot_id), 0) FROM slots) AS slotId,
      (SELECT COALESCE(MAX(table_id), 0) FROM tables) AS tableId
  `).get();

    server = await startServer(dbPath);

    // logged in once for the whole file: every login hashes the password (scrypt), which is slow
    [cookies.employee, cookies.warden, cookies.hiker] = await Promise.all([EMPLOYEE, WARDEN, HIKER].map(loginAs));
}, 20000);

// Restore the demo database after each test.
afterEach(() => {
    if (!db || !seed) return;

    db.prepare(`
    DELETE FROM reservation_table
    WHERE reservation_id > ?
  `).run(seed.reservationId);

    db.prepare(`
    DELETE FROM reservations
    WHERE reservation_id > ?
  `).run(seed.reservationId);

    db.prepare(`
    DELETE FROM slot_tables
    WHERE slot_id > ?
  `).run(seed.slotId);

    db.prepare(`
    DELETE FROM slots
    WHERE slot_id > ?
  `).run(seed.slotId);

    db.prepare(`
    DELETE FROM tables
    WHERE table_id > ?
  `).run(seed.tableId);
});

afterAll(async () => {
    if (server && server.exitCode === null) {
        server.kill();
        await once(server, 'exit');
    }

    db?.close();

    if (tmpDir) {
        rmSync(tmpDir, { recursive: true, force: true });
    }
});

// Occupancy of a slot or a table, from its booked, temporarily reserved and total seats
const occupancy = (seats, bookedSeats, temporarilyReservedSeats = 0) => ({
    bookedSeats,
    temporarilyReservedSeats,
    remainingSeats: seats - bookedSeats - temporarilyReservedSeats,
    occupancyPercentage: seats === 0 ? 0 : Math.round((bookedSeats / seats) * 100),
});

// Local date (YYYY-MM-DD) of a slot, matching the DAO's SQLite localtime filter
const localDay = (slot) => new Date(slot.startAt).toLocaleDateString('en-CA');

describe('Monitor Occupancy (Backend Integration)', () => {
    it('shows the occupancy to employees and wardens only', async () => {
        const [anonymous, hiker, warden, employee] = await Promise.all([
            getCapacity(),
            getCapacity(cookies.hiker),
            getCapacity(cookies.warden),
            getCapacity(cookies.employee),
        ]);

        expect(anonymous.status).toBe(401);
        expect(hiker.status).toBe(403);
        expect(warden.status).toBe(200);
        expect(employee.status).toBe(200);
        expect(warden.body).toEqual(employee.body);
    });

    it('computes the occupancy of every slot and table from its confirmed reservations only', async () => {
        const empty = createSlot(40, [4, 6]);
        const perTable = createSlot(41, [4, 6]);
        createReservation(perTable, [{ tableIndex: 0, seats: 2 }, { tableIndex: 1, seats: 3 }]);
        const notConfirmed = createSlot(42, [6]);
        createReservation(notConfirmed, [{ tableIndex: 0, seats: 2 }], 'confirmed');
        createReservation(notConfirmed, [{ tableIndex: 0, seats: 3 }], 'cancelled');
        createReservation(notConfirmed, [{ tableIndex: 0, seats: 1 }], 'waiting');
        const several = createSlot(43, [6, 4]);
        createReservation(several, [{ tableIndex: 0, seats: 2 }]);
        createReservation(several, [{ tableIndex: 0, seats: 3 }]);
        createReservation(several, [{ tableIndex: 1, seats: 1 }]);
        const full = createSlot(44, [4]);
        createReservation(full, [{ tableIndex: 0, seats: 4 }]);
        const noTables = createSlot(45);
        const toCancel = createSlot(46, [4]);
        const reservationId = createReservation(toCancel, [{ tableIndex: 0, seats: 3 }]);

        const res = await getCapacity(cookies.employee);
        expect(res.status).toBe(200);
        const slotOf = (slot) => res.body.find((item) => item.slotId === slot.slotId);

        expect(slotOf(empty)).toEqual({
            slotId: empty.slotId,
            startAt: empty.startAt,
            endAt: empty.endAt,
            menu: 'Test menu',
            isOpen: true,
            hasTables: true,
            totalSeats: 10,
            ...occupancy(10, 0),
            tables: empty.tables.map(({ tableId, code, seats }) => ({ tableId, code, seats, ...occupancy(seats, 0) })),
        });
        expect(slotOf(perTable)).toMatchObject({ totalSeats: 10, ...occupancy(10, 5) });
        expect(slotOf(perTable).tables).toMatchObject([{ seats: 4, ...occupancy(4, 2) }, { seats: 6, ...occupancy(6, 3) }]);
        expect(slotOf(notConfirmed)).toMatchObject({ totalSeats: 6, ...occupancy(6, 2), tables: [occupancy(6, 2)] });
        // reservations at the same table are summed, the table capacity is counted once
        expect(slotOf(several)).toMatchObject({ totalSeats: 10, ...occupancy(10, 6) });
        expect(slotOf(several).tables).toMatchObject([{ seats: 6, ...occupancy(6, 5) }, { seats: 4, ...occupancy(4, 1) }]);
        expect(slotOf(full)).toMatchObject({ totalSeats: 4, ...occupancy(4, 4), tables: [occupancy(4, 4)] });
        expect(slotOf(noTables)).toMatchObject({ hasTables: false, totalSeats: 0, ...occupancy(0, 0), tables: [] });
        expect(slotOf(toCancel)).toMatchObject({ totalSeats: 4, ...occupancy(4, 3) });

        // after a cancellation the seats are free again, without changing the other slots
        db.prepare("UPDATE reservations SET status = 'cancelled' WHERE reservation_id = ?").run(reservationId);
        const after = await getCapacity(cookies.employee);
        const slotAfter = (slot) => after.body.find((item) => item.slotId === slot.slotId);
        expect(slotAfter(toCancel)).toMatchObject({ ...occupancy(4, 0), tables: [occupancy(4, 0)] });
        expect(slotAfter(perTable)).toEqual(slotOf(perTable));
    });

    it('filters the slots by date, also with only one end of the range, and rejects invalid dates', async () => {
        const first = createSlot(50, [4]);
        const second = createSlot(55, [6]);
        const ids = (res) => res.body.map((slot) => slot.slotId);

        const [sameDay, fromSecond, toFirst, ...invalid] = await Promise.all([
            getCapacity(cookies.employee, `?from=${localDay(first)}&to=${localDay(first)}`),
            getCapacity(cookies.employee, `?from=${localDay(second)}`),
            getCapacity(cookies.employee, `?to=${localDay(first)}`),
            getCapacity(cookies.employee, '?from=invalid'),
            getCapacity(cookies.employee, '?to=2027-99-99'),
            getCapacity(cookies.employee, '?from=2027-01-12&to=2027-01-10'),
        ]);

        expect(ids(sameDay)).toContain(first.slotId);
        expect(ids(sameDay)).not.toContain(second.slotId);
        expect(ids(fromSecond)).toContain(second.slotId);
        expect(ids(fromSecond)).not.toContain(first.slotId);
        expect(ids(toFirst)).toContain(first.slotId);
        expect(ids(toFirst)).not.toContain(second.slotId);
        expect(invalid.map((res) => res.body)).toEqual([
            { error: 'INVALID_DATE' }, { error: 'INVALID_DATE' }, { error: 'INVALID_DATE_RANGE' },
        ]);
        for (const res of invalid) expect(res.status).toBe(400);
    });
});
