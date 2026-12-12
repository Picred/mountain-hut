import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';

// The real backend runs on a temporary copy of the demo database (backend/db/init-db.js):
// routes, passport, session, DAO and SQLite are all real, nothing is mocked.
const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
const PORT = 3206;
const BASE_URL = `http://localhost:${PORT}`;


const CARL_empl = "employee@mountainhut.test"
const WARDEN = 'warden@mountainhut.test';
const ANNA_hiker = "anna@mountainhut.test"

let tmpDir;
let db;
let server;
let seed;
const cookies = {};

function startServer(dbPath) {
    return new Promise((resolve, reject) => {
        const proc = spawn('node', ['index.js'], {
            cwd: BACKEND_DIR,
            env: { ...process.env, DB_PATH: dbPath, PORT: String(PORT) },
        });
        proc.stdout.on('data', (chunk) => {
            if (chunk.toString().includes('backend running')) resolve(proc);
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
// YYYY-MM-DD in the server's timezone, as used by the API
function localDate(iso) {
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const addHours = (iso, hours) => new Date(new Date(iso).getTime() + hours * 60 * 60 * 1000).toISOString();


beforeAll(async () => {
    tmpDir = mkdtempSync(path.join(tmpdir(), 'mountain-hut-'));
    const dbPath = path.join(tmpDir, 'test.sqlite');
    execFileSync('node', ['db/init-db.js'], { cwd: BACKEND_DIR, env: { ...process.env, DB_PATH: dbPath } });

    db = new DatabaseSync(dbPath);
    // waits for the writes of the backend instead of failing with "database is locked"
    db.exec('PRAGMA busy_timeout = 5000');
    seed = db.prepare(`
    SELECT (SELECT MAX(reservation_id) FROM reservations) AS reservationId,
           (SELECT MAX(slot_id) FROM slots) AS slotId,
           (SELECT MAX(slot_table_id) FROM slot_tables) AS slotTableId,
           (SELECT MAX(table_id) FROM tables) AS tableId
  `).get();

    server = await startServer(dbPath);

    // logged in once for the whole file: every login hashes the password (scrypt), which is slow
    [cookies.carl, cookies.anna, cookies.warden] = await Promise.all([loginAs(CARL_empl), loginAs(ANNA_hiker), loginAs(WARDEN)]);
}, 20000);

// Every test starts from the demo data: remove what the previous test created
afterEach(() => {
    db.prepare('DELETE FROM reservation_table WHERE reservation_id > ?').run(seed.reservationId);
    db.prepare('DELETE FROM reservations WHERE reservation_id > ?').run(seed.reservationId);
    db.prepare('DELETE FROM slot_tables WHERE slot_id > ?').run(seed.slotId);
    db.prepare('DELETE FROM slots WHERE slot_id > ?').run(seed.slotId);
    db.prepare('DELETE FROM tables WHERE table_id > ?').run(seed.tableId);
});

afterAll(async () => {
    db?.close();
    if (server) {
        server.kill();
        await once(server, 'exit');
    }
    rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5 });
});

async function request(method, url, cookie, body) {
    const res = await fetch(`${BASE_URL}${url}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
}

const lastEnd = () => db.prepare('SELECT MAX(end_at) AS end_at FROM slots').get().end_at;
// One hour starting `days` days after the end of the last slot: different days never overlap
const freeHour = (days = 1) => ({ startAt: addHours(lastEnd(), 24 * days), endAt: addHours(lastEnd(), 24 * days + 1) });
const createSlot = (cookie, body) => request('POST', '/api/slots', cookie, body);

// Creates new empty slots, one per day after the last slot, and returns their ids
async function newSlots(count) {
    const created = await Promise.all(Array.from({ length: count }, (_, i) => createSlot(cookies.carl, freeHour(i + 1))));
    for (const res of created) expect(res.status).toBe(201);
    return created.map((res) => res.body.slotId);
}

const addTables = (cookie, slotId, tableIds) => request('POST', `/api/slots/${slotId}/tables`, cookie, { tableIds });
const copyTables = (cookie, slotId, fromSlotId) => request('POST', `/api/slots/${slotId}/copy-tables`, cookie, { fromSlotId });
const tableCount = (slotId) => db.prepare('SELECT COUNT(*) AS n FROM slot_tables WHERE slot_id = ?').get(slotId).n;

describe('GET /api/slots/capacity', () => {
    it('lists the slots of a range of days to employees only, after checking the dates', async () => {
        const { start_at } = db.prepare('SELECT start_at FROM slots WHERE slot_id = 1').get();
        const day = localDate(start_at);
        const dayBefore = new Date(start_at);
        dayBefore.setDate(dayBefore.getDate() - 1);
        const capacity = (cookie, query) => request('GET', `/api/slots/capacity?${new URLSearchParams(query)}`, cookie);

        const [ofDay, all, anonymous, hiker, invalidFrom, invalidTo, invalidRange] = await Promise.all([
            capacity(cookies.carl, { from: day, to: day }),
            capacity(cookies.carl, {}),
            capacity(null, { from: day, to: day }),
            capacity(cookies.anna, { from: day, to: day }),
            capacity(cookies.carl, { from: 'invalid_date', to: day }),
            capacity(cookies.carl, { from: day, to: 'invalid_date' }),
            capacity(cookies.carl, { from: day, to: localDate(dayBefore) }),
        ]);

        expect(ofDay.status).toBe(200);
        // slot 4 is two days later, so it must be excluded
        expect(ofDay.body.map((s) => s.slotId).sort()).toEqual([1, 2, 3]);
        // without a range every slot is listed
        expect(all.body.map((s) => s.slotId)).toEqual(expect.arrayContaining([1, 2, 3, 4]));
        expect(anonymous.status).toBe(401);
        expect(hiker.status).toBe(403);
        expect(invalidFrom).toMatchObject({ status: 400, body: { error: 'INVALID_DATE' } });
        expect(invalidTo).toMatchObject({ status: 400, body: { error: 'INVALID_DATE' } });
        expect(invalidRange).toMatchObject({ status: 400, body: { error: 'INVALID_DATE_RANGE' } });
    });
});

describe('POST /api/slots', () => {
    it('creates an empty slot, rejecting invalid, past or overlapping ones and other users', async () => {
        const { startAt, endAt } = freeHour();

        const [created, invalidStart, invalidEnd, noBody, reversed, past, overlap, anonymous, hiker] = await Promise.all([
            createSlot(cookies.carl, { startAt, endAt }),
            createSlot(cookies.carl, { startAt: 'invalid_input', endAt }),
            createSlot(cookies.carl, { startAt, endAt: 'invalid_input' }),
            createSlot(cookies.carl),
            createSlot(cookies.carl, { startAt: endAt, endAt: startAt }),
            createSlot(cookies.carl, { startAt: addHours(lastEnd(), -2000), endAt: addHours(lastEnd(), -1999) }),
            createSlot(cookies.carl, { startAt: addHours(lastEnd(), -25), endAt: addHours(lastEnd(), -24) }),
            createSlot(null, { startAt, endAt }),
            createSlot(cookies.anna, { startAt, endAt }),
        ]);

        expect(created).toEqual({
            status: 201,
            body: {
                slotId: expect.any(Number), startAt, endAt, hasTables: false, tables: [], menu: null, isOpen: true,
                totalSeats: 0, bookedSeats: 0, temporarilyReservedSeats: 0, remainingSeats: 0, occupancyPercentage: 0,
            },
        });
        for (const res of [invalidStart, invalidEnd, noBody]) expect(res).toMatchObject({ status: 400, body: { error: 'INVALID_INPUT' } });
        expect(reversed).toMatchObject({ status: 400, body: { error: 'INVALID_TIME_RANGE' } });
        expect(past).toMatchObject({ status: 400, body: { error: 'SLOT_IN_THE_PAST' } });
        expect(overlap).toMatchObject({ status: 409, body: { error: 'SLOT_OVERLAP' } });
        expect(anonymous.status).toBe(401);
        expect(hiker.status).toBe(403);
    });
});

describe('POST /api/slots/:id/tables', () => {
    it('adds the tables to a slot, ignoring an id repeated in the request', async () => {
        const [first, second] = await newSlots(2);

        const [res, repeated] = await Promise.all([addTables(cookies.carl, first, [1, 2, 3]), addTables(cookies.carl, second, [1, 2, 2])]);

        expect(res.status).toBe(201);
        expect(res.body.tables).toMatchObject([
            { tableId: 1, code: 'T1', seats: 4 },
            { tableId: 2, code: 'T2', seats: 4 },
            { tableId: 3, code: 'T3', seats: 6 },
        ]);
        expect(repeated.status).toBe(201);
        expect(repeated.body.tables.map((t) => t.tableId)).toEqual([1, 2]);
    });

    it('rejects invalid, unknown or conflicting tables and other users, saving none of them', async () => {
        const [slotId, withT1] = await newSlots(2);
        expect((await addTables(cookies.carl, withT1, [1])).status).toBe(201);
        // same code, different seats: allowed in the catalogue, but not together in the same slot
        const insertTable = db.prepare('INSERT INTO tables (table_code, seats) VALUES (?, ?)');
        const dupA = Number(insertTable.run('DUP', 4).lastInsertRowid);
        const dupB = Number(insertTable.run('DUP', 6).lastInsertRowid);

        const [
            invalidSlot, invalidTables, noTables, tooManyTables, anonymous, hiker,
            unknownSlot, unknownTable, sameCode, alreadyInSlot,
        ] = await Promise.all([
            addTables(cookies.carl, 'invalidSlot', [1, 2, 3]),
            addTables(cookies.carl, slotId, [-1, 'Carla', '?']),
            addTables(cookies.carl, slotId, []),
            addTables(cookies.carl, slotId, Array.from({ length: 101 }, (_, i) => i + 1)),
            addTables(null, slotId, [1, 2, 3]),
            addTables(cookies.anna, slotId, [1, 2, 3]),
            addTables(cookies.carl, 999999999, [1, 2, 3]),
            addTables(cookies.carl, slotId, [999999, 2, 3]),
            addTables(cookies.carl, slotId, [dupA, dupB]),
            addTables(cookies.carl, withT1, [1]),
        ]);

        for (const res of [invalidSlot, invalidTables, noTables, tooManyTables]) {
            expect(res).toMatchObject({ status: 400, body: { error: 'INVALID_INPUT' } });
        }
        expect(anonymous.status).toBe(401);
        expect(hiker.status).toBe(403);
        expect(unknownSlot).toMatchObject({ status: 404, body: { error: 'SLOT_NOT_FOUND' } });
        expect(unknownTable).toMatchObject({ status: 404, body: { error: 'TABLE_NOT_FOUND' } });
        expect(sameCode).toMatchObject({ status: 400, body: { error: 'DUPLICATE_TABLE_CODE' } });
        expect(alreadyInSlot).toMatchObject({ status: 409, body: { error: 'TABLE_CODE_ALREADY_IN_SLOT' } });
        expect(tableCount(slotId)).toBe(0);

        // a slot with reservations keeps its tables as they are
        const reservation = await request('POST', '/api/reservations', cookies.carl, { slotId: 4, partySize: 2, hiker: { name: 'Walk-in' } });
        expect(reservation.status).toBe(201);
        expect(await addTables(cookies.carl, 4, [2])).toMatchObject({ status: 409, body: { error: 'SLOT_HAS_RESERVATIONS' } });
    });
});

describe('POST /api/slots/:id/copy-tables', () => {
    it('copies the tables of another slot, rejecting invalid, unknown or empty slots and other users', async () => {
        const [target, empty] = await newSlots(2);

        const [
            copied, invalidSource, invalidTarget, sameSlot, noTables, anonymous, hiker,
            unknownTarget, unknownSource, withReservations,
        ] = await Promise.all([
            copyTables(cookies.carl, target, 1),
            copyTables(cookies.carl, empty, 'invalid'),
            copyTables(cookies.carl, 'invalid', 1),
            copyTables(cookies.carl, 1, 1),
            copyTables(cookies.carl, 3, empty),
            copyTables(null, empty, 1),
            copyTables(cookies.anna, empty, 1),
            copyTables(cookies.carl, 99999, 1),
            copyTables(cookies.carl, empty, 99999),
            // slot 2 has reservations
            copyTables(cookies.carl, 2, 1),
        ]);

        expect(copied.status).toBe(201);
        expect(copied.body.tables).toMatchObject([
            { tableId: 1, code: 'T1', seats: 4 },
            { tableId: 2, code: 'T2', seats: 4 },
            { tableId: 3, code: 'T3', seats: 6 },
            { tableId: 4, code: 'T4', seats: 2 },
            { tableId: 5, code: 'T5', seats: 2 },
        ]);
        expect(invalidSource).toMatchObject({ status: 400, body: { error: 'INVALID_INPUT' } });
        expect(invalidTarget).toMatchObject({ status: 400, body: { error: 'INVALID_INPUT' } });
        expect(sameSlot).toMatchObject({ status: 400, body: { error: 'SAME_SLOT' } });
        expect(noTables).toMatchObject({ status: 400, body: { error: 'NO_TABLES_TO_COPY' } });
        expect(anonymous.status).toBe(401);
        expect(hiker.status).toBe(403);
        expect(unknownTarget).toMatchObject({ status: 404, body: { error: 'SLOT_NOT_FOUND' } });
        expect(unknownSource).toMatchObject({ status: 404, body: { error: 'SOURCE_SLOT_NOT_FOUND' } });
        expect(withReservations).toMatchObject({ status: 409, body: { error: 'SLOT_HAS_RESERVATIONS' } });
        expect(tableCount(empty)).toBe(0);
    });
});

describe('/api/tables', () => {
    it('lists the catalogue of table types to employees and wardens only', async () => {
        const [list, warden, anonymous, hiker] = await Promise.all([
            request('GET', '/api/tables', cookies.carl),
            request('GET', '/api/tables', cookies.warden),
            request('GET', '/api/tables'),
            request('GET', '/api/tables', cookies.anna),
        ]);

        expect(list.status).toBe(200);
        expect(list.body).toHaveLength(db.prepare('SELECT COUNT(*) AS n FROM tables').get().n);
        for (const table of list.body) {
            expect(table).toEqual({ tableId: expect.any(Number), code: expect.any(String), seats: expect.any(Number) });
        }
        expect(warden).toEqual(list);
        expect(anonymous.status).toBe(401);
        expect(hiker.status).toBe(403);
    });

    it('creates a table type, also with an existing code but other seats, and rejects invalid ones', async () => {
        const createTable = (cookie, body) => request('POST', '/api/tables', cookie, body);
        const invalid = [
            ['code is missing', { seats: 4 }],
            ['code is not a string', { code: 10, seats: 4 }],
            ['code is blank', { code: '   ', seats: 4 }],
            ['code is longer than 20 characters', { code: 'A'.repeat(21), seats: 4 }],
            ['seats are missing', { code: 'T11' }],
            ['seats are less than 1', { code: 'T11', seats: 0 }],
            ['seats are more than 100', { code: 'T11', seats: 101 }],
            ['seats are not an integer', { code: 'T11', seats: 2.5 }],
        ];

        const [created, sameCode, existing, anonymous, hiker, ...results] = await Promise.all([
            createTable(cookies.carl, { code: 'T10', seats: 6 }),
            // T1 already exists in the demo data with 4 seats
            createTable(cookies.carl, { code: 'T1', seats: 8 }),
            createTable(cookies.carl, { code: 'T1', seats: 4 }),
            createTable(null, { code: 'T11', seats: 4 }),
            createTable(cookies.anna, { code: 'T11', seats: 4 }),
            ...invalid.map(([, body]) => createTable(cookies.carl, body)),
        ]);

        expect(created).toEqual({ status: 201, body: { tableId: expect.any(Number), code: 'T10', seats: 6 } });
        expect({ ...db.prepare('SELECT table_code, seats FROM tables WHERE table_id = ?').get(created.body.tableId) })
            .toEqual({ table_code: 'T10', seats: 6 });
        expect(sameCode.status).toBe(201);
        expect(existing).toMatchObject({ status: 409, body: { error: 'TABLE_ALREADY_EXISTS' } });
        expect(anonymous.status).toBe(401);
        expect(hiker.status).toBe(403);
        invalid.forEach(([label], i) => {
            expect({ label, ...results[i] }).toEqual({ label, status: 400, body: { error: 'INVALID_INPUT' } });
        });
    });
});
