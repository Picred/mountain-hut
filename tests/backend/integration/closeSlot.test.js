import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

// US17: PUT /api/slots/:slotId/close.
// The real backend runs on a temporary copy of the demo database (backend/db/init-db.js):
// routes, DAO, transactions and SQLite are all real, nothing is mocked.
const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
const PORT = 3219;
const BASE_URL = `http://localhost:${PORT}`;

// Demo data: Anna owns the confirmed reservation 1 of slot 1, never touched by these tests.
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
            // MAIL_USER empty: emails are printed, never sent
            env: { ...process.env, DB_PATH: dbPath, PORT: String(PORT), MAIL_USER: '' },
        });
        proc.stdout.on('data', (chunk) => {
            serverOutput += chunk.toString();
            if (serverOutput.includes('backend running')) resolve(proc);
        });
        proc.once('exit', (code) => reject(new Error(`backend exited with code ${code}`)));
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
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
}

const closeSlot = (cookie, slotId) => request('PUT', `/api/slots/${slotId}/close`, cookie);
const book = (cookie, body) => request('POST', '/api/reservations', cookie, body);
const joinWaitingList = (cookie, body) => request('POST', '/api/reservations/waiting-list', cookie, body);
const floorOf = async (slotId) => (await request('GET', `/api/slots/${slotId}/floor`, cookies.employee)).body;
const reservationOf = async (cookie, reservationId) =>
    (await request('GET', '/api/reservations', cookie)).body.find((r) => r.reservationId === reservationId);

// An open slot starting in 72 hours with T1 (4 seats)
function createSlot() {
    const start = new Date(Date.now() + 72 * 60 * 60 * 1000);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    const slotId = Number(db.prepare('INSERT INTO slots (start_at, end_at) VALUES (?, ?)')
        .run(start.toISOString(), end.toISOString()).lastInsertRowid);
    db.prepare('INSERT INTO slot_tables (slot_id, table_id) VALUES (?, 1)').run(slotId);
    return slotId;
}

// The cancellation emails printed by the backend (MAIL_USER is empty) after the given position of its output
const cancellationEmailsSince = (from) => serverOutput.slice(from).split('[mail] SMTP is not configured, email NOT sent.')
    .filter((block) => block.includes('Subject: Mountain Hut - Booking cancellation'));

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

    const users = { anna: ANNA, bruno: BRUNO, edward: EDWARD, employee: EMPLOYEE, warden: WARDEN };
    await Promise.all(Object.entries(users).map(async ([name, email]) => { cookies[name] = await loginAs(email); }));
}, 20000);

// Every test starts from the demo data. Reservations go first: their slot cannot be deleted before them.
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
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5 });
});

describe('PUT /api/slots/:slotId/close', () => {
    it('rejects anonymous users, hikers, employees, invalid and unknown slots', async () => {
        const slotId = createSlot();
        const cases = [
            ['not logged in', null, slotId, 401, 'UNAUTHORIZED'],
            ['hiker', cookies.anna, slotId, 403, 'FORBIDDEN'],
            ['employee', cookies.employee, slotId, 403, 'FORBIDDEN'],
            ['not a number', cookies.warden, 'abc', 400, 'INVALID_INPUT'],
            ['unknown', cookies.warden, 99999, 404, 'SLOT_NOT_FOUND'],
        ];

        const results = await Promise.all(cases.map(([, cookie, id]) => closeSlot(cookie, id)));

        cases.forEach(([label, , , status, error], i) => {
            expect({ label, status: results[i].status, error: results[i].body.error })
                .toEqual({ label, status, error });
        });
    });

    it('cancels the confirmed, offered and waiting reservations, emails the booked hiker and accepts no new reservations', async () => {
        // T1 is full (Anna 2 + a guest 2), so Bruno and Edward join the waiting list;
        // when the warden cancels the guest, Bruno (the largest party that fits) receives an offer
        const slotId = createSlot();
        const anna = await book(cookies.anna, { slotId, partySize: 2 });
        const guest = await book(cookies.employee, { slotId, partySize: 2, hiker: { name: 'Guest' } });
        const bruno = await joinWaitingList(cookies.bruno, { slotId, partySize: 2 });
        const edward = await joinWaitingList(cookies.edward, { slotId, partySize: 1 });
        expect([anna, guest, bruno, edward].map((res) => res.status)).toEqual([201, 201, 201, 201]);
        expect((await request('DELETE', `/api/reservations/${guest.body.reservationId}`, cookies.warden)).status).toBe(200);
        expect((await reservationOf(cookies.bruno, bruno.body.reservationId)).status).toBe('offered');
        expect((await reservationOf(cookies.edward, edward.body.reservationId)).status).toBe('waiting');
        const from = serverOutput.length;

        expect(await closeSlot(cookies.warden, slotId)).toEqual({ status: 204, body: null });

        const [annaAfter, brunoAfter, edwardAfter, demo, floor] = await Promise.all([
            reservationOf(cookies.anna, anna.body.reservationId),
            reservationOf(cookies.bruno, bruno.body.reservationId),
            reservationOf(cookies.edward, edward.body.reservationId),
            // a reservation of another slot is not touched
            reservationOf(cookies.anna, 1),
            floorOf(slotId),
        ]);
        for (const reservation of [annaAfter, brunoAfter, edwardAfter]) {
            expect(reservation).toMatchObject({ status: 'cancelled', tableAllocation: [] });
        }
        expect(demo.status).toBe('confirmed');
        expect(floor.slot.isOpen).toBe(false);

        const email = await vi.waitFor(() => {
            const [first] = cancellationEmailsSince(from);
            expect(first).toBeDefined();
            return first;
        }, { timeout: 3000, interval: 50 });
        expect(email).toContain(`To: ${ANNA}`);
        expect(email).toContain('Reason: The meal slot has been closed due to service unavailability.');

        const [again, ...refused] = await Promise.all([
            closeSlot(cookies.warden, slotId),
            book(cookies.anna, { slotId, partySize: 2 }),
            joinWaitingList(cookies.anna, { slotId, partySize: 2 }),
        ]);
        expect(again).toMatchObject({ status: 409, body: { error: 'SLOT_ALREADY_CLOSED' } });
        for (const res of refused) expect(res).toMatchObject({ status: 409, body: { error: 'SLOT_CLOSED' } });
    });
});
