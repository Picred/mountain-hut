import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
const PORT = 3218;
const BASE_URL = `http://localhost:${PORT}`;

const ANNA = 'anna@mountainhut.test';
const EMPLOYEE = 'employee@mountainhut.test';
const WARDEN = 'warden@mountainhut.test';
const BRUNO = 'bruno@mountainhut.test';
const EDWARD = 'edward@mountainhut.test';

const MESSAGE = 'These are the reservations that will be affected if the slot is closed.';

let tmpDir;
let db;
let server;
let seed;
let annaId;
let wardenId;
let brunoId;
let edwardId;
let serverOutput = '';
const cookies = {};

function startServer(dbPath) {
    return new Promise((resolve, reject) => {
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


const userIdOf = (email) => db.prepare('SELECT user_id AS id FROM users WHERE email = ?').get(email).id;

// An instant in 3 days (or more) at the given local hour (day 3 has no demo slots)
function inThreeDaysAt(hour, extraDays = 0) {
    const date = new Date();
    date.setDate(date.getDate() + 3 + extraDays);
    date.setHours(hour, 0, 0, 0);
    return date;
}

function createSlotAt(start, end, isOpen = 1) {
    return Number(db.prepare('INSERT INTO slots (start_at, end_at, is_open) VALUES (?, ?, ?)')
        .run(start.toISOString(), end.toISOString(), isOpen).lastInsertRowid);
}

async function expectErrors(cases) {
    const results = await Promise.all(cases.map(([, run]) => run()));
    cases.forEach(([label, , status, error], i) => {
        expect({ label, status: results[i].status, error: results[i].body?.error })
            .toEqual({ label, status, error });
    });
}

function createEmptySlot() {
    const start = inThreeDaysAt(9);
    const end = inThreeDaysAt(10);
    return Number(db.prepare('INSERT INTO slots (start_at, end_at) VALUES (?, ?)')
        .run(start.toISOString(), end.toISOString()).lastInsertRowid);
}

// userId null: a guest reservation entered by the staff, with a guest name instead of a user
function addReservation(slotId, status, createdAt, partySize = 2, userId = annaId) {
    return Number(db.prepare(`
        INSERT INTO reservations (slot_id, user_id, guest_name, guest_phone, created_by, party_size, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        slotId, userId,
        userId === null ? 'Guest Test' : null, userId === null ? '0000000000' : null,
        wardenId, partySize, status, createdAt,
    ).lastInsertRowid);
}

const savedSlot = (slotId) => db.prepare(`
    SELECT s.start_at, s.end_at, s.is_open, (SELECT COUNT(*) FROM slot_tables st WHERE st.slot_id = s.slot_id) AS tables
    FROM slots s WHERE s.slot_id = ?
`).get(slotId);

const MAIL_MARKER = '[mail] SMTP is not configured, email NOT sent.';

function emailsSince(from, subject) {
    return serverOutput.slice(from)
        .split(MAIL_MARKER)
        .slice(1)
        .map((block) => ({
            to: block.match(/^To: (.*)$/m)?.[1],
            subject: block.match(/^Subject: (.*)$/m)?.[1],
            text: block,
        }))
        .filter((email) => email.subject?.startsWith(subject));
}

// emails are sent after the response: wait until the expected number is printed
const waitForEmails = (from, subject, count) => vi.waitFor(() => {
    const emails = emailsSince(from, subject);
    expect(emails).toHaveLength(count);
    return emails;
}, { timeout: 3000, interval: 50 });

const TIME_CHANGED = 'Mountain Hut - Meal slot time changed';
const TABLE_AVAILABLE = 'Mountain Hut - Table available';

function addOffer(reservationId, offeredAt, expiresAt) {
    db.prepare('INSERT INTO waiting_list_offers (reservation_id, offered_at, expires_at, email_sent_at) VALUES (?, ?, ?, ?)')
        .run(reservationId, offeredAt.toISOString(), expiresAt.toISOString(), offeredAt.toISOString());
}

const statusOf = (reservationId) => db.prepare('SELECT status FROM reservations WHERE reservation_id = ?')
    .get(reservationId).status;
const allocatedSeats = (reservationId) => db.prepare(
    'SELECT COALESCE(SUM(allocated_seats), 0) AS seats FROM reservation_table WHERE reservation_id = ?',
).get(reservationId).seats;
const offerExpiry = (reservationId) => db.prepare('SELECT expires_at AS expiresAt FROM waiting_list_offers WHERE reservation_id = ?')
    .get(reservationId)?.expiresAt;

async function modifySlot(cookie, slotId, body) {
    const res = await fetch(`${BASE_URL}/api/slots/${slotId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
        body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
}

beforeAll(async () => {
    tmpDir = mkdtempSync(path.join(tmpdir(), 'mountain-hut-'));
    const dbPath = path.join(tmpDir, 'test.sqlite');
    execFileSync('node', ['db/init-db.js'], { cwd: BACKEND_DIR, env: { ...process.env, DB_PATH: dbPath } });

    db = new DatabaseSync(dbPath);
    db.exec('PRAGMA busy_timeout = 5000');

    annaId = userIdOf(ANNA);
    wardenId = userIdOf(WARDEN);
    brunoId = userIdOf(BRUNO);
    edwardId = userIdOf(EDWARD);
    seed = db.prepare(`
        SELECT (SELECT MAX(reservation_id) FROM reservations) AS reservationId,
               (SELECT MAX(slot_id) FROM slots) AS slotId
    `).get();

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


describe("PATCH /api/slots/:slotId", () => {
    it("successfully moves a slot and keeps its reservations", async () => {
        const slotId = createEmptySlot();
        const reservationId = addReservation(slotId, 'confirmed', new Date().toISOString());

        const startAt = inThreeDaysAt(14).toISOString();
        const endAt = inThreeDaysAt(15).toISOString();
        const res = await modifySlot(cookies.employee, slotId, { startAt, endAt, tableIds: [1, 2] });

        expect(res.status).toBe(200);
        expect(res.body).toEqual({
            slotId,
            startAt,
            endAt,
            menu: null,
            isOpen: true,
            hasTables: true,
            totalSeats: 8,
            bookedSeats: 2,
            temporarilyReservedSeats: 0,
            remainingSeats: 6,
            occupancyPercentage: 25,
            tables: [
                expect.objectContaining({ tableId: 1, code: 'T1', seats: 4 }),
                expect.objectContaining({ tableId: 2, code: 'T2', seats: 4 }),
            ],
        });

        expect(db.prepare('SELECT slot_id AS slotId, status FROM reservations WHERE reservation_id = ?')
            .get(reservationId)).toEqual({ slotId, status: 'confirmed' });
    });

    it("rejects invalid inputs, unauthorized users, missing slots and conflicts, and leaves the slot unchanged", async () => {
        const slotId = createEmptySlot();
        const reservationId = addReservation(slotId, 'confirmed', new Date().toISOString(), 6);
        const closedSlotId = createSlotAt(inThreeDaysAt(11), inThreeDaysAt(12), 0);
        createSlotAt(inThreeDaysAt(16), inThreeDaysAt(17));
        const startedSlotId = createSlotAt(new Date(Date.now() - 60 * 60 * 1000), new Date(Date.now() + 60 * 60 * 1000));

        const iso = (hour, extraDays = 0) => inThreeDaysAt(hour, extraDays).toISOString();
        const employee = (id, body) => () => modifySlot(cookies.employee, id, body);
        const before = savedSlot(slotId);

        await expectErrors([
            ['not logged in', () => modifySlot(null, slotId, { startAt: iso(14) }), 401, 'UNAUTHORIZED'],
            ['a hiker', () => modifySlot(cookies.anna, slotId, { startAt: iso(14) }), 403, 'FORBIDDEN'],
            ['slot id is not an id', employee('abc', { startAt: iso(14) }), 400, 'INVALID_INPUT'],
            ['nothing to change', employee(slotId, {}), 400, 'INVALID_INPUT'],
            ['startAt is an invalid string', employee(slotId, { startAt: 'aaa' }), 400, 'INVALID_INPUT'],
            ['startAt is a number', employee(slotId, { startAt: 1 }), 400, 'INVALID_INPUT'],
            ['startAt has no time zone', employee(slotId, { startAt: iso(14).slice(0, -1) }), 400, 'INVALID_INPUT'],
            ['endAt is an invalid string', employee(slotId, { endAt: 'aaa' }), 400, 'INVALID_INPUT'],
            ['endAt is a number', employee(slotId, { endAt: 1 }), 400, 'INVALID_INPUT'],
            ['tableIds is a string', employee(slotId, { tableIds: 'aaa' }), 400, 'INVALID_INPUT'],
            ['tableIds is an integer', employee(slotId, { tableIds: 1 }), 400, 'INVALID_INPUT'],
            ['tableIds contains a non id', employee(slotId, { tableIds: [1, 0] }), 400, 'INVALID_INPUT'],
            ['too many tableIds', employee(slotId, { tableIds: Array.from({ length: 101 }, (_, i) => i + 1) }), 400, 'INVALID_INPUT'],
            ['end before start', employee(slotId, { startAt: iso(10), endAt: iso(9) }), 400, 'INVALID_TIME_RANGE'],
            ['new end before the current start', employee(slotId, { endAt: iso(8) }), 400, 'INVALID_TIME_RANGE'],
            ['start and end on different days', employee(slotId, { startAt: iso(22), endAt: iso(1, 1) }), 400, 'SLOT_NOT_SAME_DAY'],
            ['moved to another day', employee(slotId, { startAt: iso(9, 1), endAt: iso(10, 1) }), 400, 'SLOT_DATE_CHANGE_NOT_ALLOWED'],
            ['the slot does not exist', employee(99999, { startAt: iso(14) }), 404, 'SLOT_NOT_FOUND'],
            ['a table does not exist', employee(slotId, { tableIds: [1, 999] }), 404, 'TABLE_NOT_FOUND'],
            ['a closed slot', employee(closedSlotId, { startAt: iso(13), endAt: iso(14) }), 409, 'SLOT_CLOSED'],
            ['a slot already started', employee(startedSlotId, { tableIds: [1] }), 409, 'SLOT_ALREADY_STARTED'],
            ['overlaps another slot', employee(slotId, { startAt: iso(15), endAt: iso(17) }), 409, 'SLOT_OVERLAP'],
            ['tables too small for the reservations', employee(slotId, { tableIds: [4] }), 409, 'INSUFFICIENT_CAPACITY'],
        ]);

        expect(savedSlot(slotId)).toEqual(before);
        expect(db.prepare('SELECT slot_id AS slotId, status FROM reservations WHERE reservation_id = ?')
            .get(reservationId)).toEqual({ slotId, status: 'confirmed' });
    });

    it("keeps the waiting list and the valid offers when the time changes, and emails only confirmed and offered hikers", async () => {
        const slotId = createEmptySlot();
        const now = Date.now();
        const confirmed = addReservation(slotId, 'confirmed', new Date(now - 3000).toISOString(), 2, annaId);
        const offered = addReservation(slotId, 'offered', new Date(now - 2000).toISOString(), 2, brunoId);
        const expired = addReservation(slotId, 'offered', new Date(now - 1000).toISOString(), 2, null);
        expect((await modifySlot(cookies.employee, slotId, { tableIds: [3] })).status).toBe(200);

        // bruno's offer expires after the new start, the guest's offer has already expired
        addOffer(offered, new Date(now), inThreeDaysAt(20));
        addOffer(expired, new Date(now - 2 * 60 * 60 * 1000), new Date(now - 60 * 60 * 1000));
        // edward waits for 4 seats: the 2 seats freed by the expired offer are not enough
        const waiting = addReservation(slotId, 'waiting', new Date(now).toISOString(), 4, edwardId);

        const from = serverOutput.length;
        const startAt = inThreeDaysAt(14).toISOString();
        const endAt = inThreeDaysAt(15).toISOString();
        const res = await modifySlot(cookies.employee, slotId, { startAt, endAt });

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({
            startAt, endAt, totalSeats: 6, bookedSeats: 2, temporarilyReservedSeats: 2, remainingSeats: 2,
        });

        expect([statusOf(confirmed), statusOf(offered), statusOf(expired), statusOf(waiting)])
            .toEqual(['confirmed', 'offered', 'cancelled', 'waiting']);
        expect([allocatedSeats(confirmed), allocatedSeats(offered), allocatedSeats(expired), allocatedSeats(waiting)])
            .toEqual([2, 2, 0, 0]);
        expect(offerExpiry(offered)).toBe(startAt);

        const emails = await waitForEmails(from, TIME_CHANGED, 2);
        expect(emails.map((email) => email.to).sort()).toEqual([ANNA, BRUNO]);
        expect(emails.find((email) => email.to === ANNA).text).toContain('Your reservation remains confirmed.');
        expect(emails.find((email) => email.to === BRUNO).text).toContain('Your offer remains valid.');
    });

    it("lets the warden add tables: the waiting list gets an offer, the time stays the same and nobody gets a time change email", async () => {
        const slotId = createEmptySlot();
        const before = savedSlot(slotId);
        const confirmed = addReservation(slotId, 'confirmed', new Date().toISOString(), 2, annaId);
        expect((await modifySlot(cookies.employee, slotId, { tableIds: [4] })).status).toBe(200);
        const waiting = addReservation(slotId, 'waiting', new Date().toISOString(), 4, edwardId);

        const from = serverOutput.length;
        const res = await modifySlot(cookies.warden, slotId, { tableIds: [4, 1] });

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({
            startAt: before.start_at, endAt: before.end_at,
            totalSeats: 6, bookedSeats: 2, temporarilyReservedSeats: 4, remainingSeats: 0,
        });
        expect([statusOf(confirmed), statusOf(waiting)]).toEqual(['confirmed', 'offered']);
        expect(allocatedSeats(waiting)).toBe(4);
        expect(offerExpiry(waiting) <= before.start_at).toBe(true);

        const [offerEmail] = await waitForEmails(from, TABLE_AVAILABLE, 1);
        expect(offerEmail.to).toBe(EDWARD);
        expect(emailsSince(from, TIME_CHANGED)).toHaveLength(0);
    });

    it("changes only the end when only endAt is sent", async () => {
        const slotId = createEmptySlot();
        const before = savedSlot(slotId);
        const endAt = inThreeDaysAt(11).toISOString();

        const res = await modifySlot(cookies.employee, slotId, { endAt });

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ slotId, startAt: before.start_at, endAt, hasTables: false, totalSeats: 0 });
        expect(savedSlot(slotId)).toEqual({ ...before, end_at: endAt });
    });
});
