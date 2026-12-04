import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
const PORT = 3115;
const BASE_URL = `http://localhost:${PORT}`;

// Seed users (see db/init-db.js)
const JULIA = 'warden@mountainhut.test';
const CARL = 'employee@mountainhut.test';
const ANNA = 'anna@mountainhut.test';
const BRUNO = 'bruno@mountainhut.test';

const OVERDUE_SEED_HIKE = 4;
const HOUR = 60 * 60 * 1000;

let tmpDir;
let db;
let server;
let createdHikeIds = [];

function startServer(dbPath) {
    return new Promise((resolve, reject) => {
        const proc = spawn('node', ['index.js'], {
            cwd: BACKEND_DIR,
            env: {
                ...process.env,
                DB_PATH: dbPath,
                PORT: String(PORT),
                MISSING_HIKE_TIME_SCALE: '1',
                MAIL_USER: '',
                MAIL_PASS: '',
            },
        });
        let started = false;
        proc.stdout.on('data', (chunk) => {
            if (chunk.toString().includes('backend running')) {
                started = true;
                resolve(proc);
            }
        });
        proc.once('error', reject);
        proc.once('exit', (code) => {
            if (!started) reject(new Error(`backend exited with code ${code}`));
        });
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

async function getOverdueHikes(cookie) {
    const res = await fetch(`${BASE_URL}/api/hikes/overdue`, {
        headers: cookie ? { Cookie: cookie } : {},
    });
    return { status: res.status, body: await res.json().catch(() => null) };
}

async function getOverdueHike(cookie, hikeId) {
    const res = await fetch(`${BASE_URL}/api/hikes/${hikeId}`, {
        headers: cookie ? { Cookie: cookie } : {},
    });
    return { status: res.status, body: await res.json().catch(() => null) };
}

/** ISO string (UTC) `hours` hours from now (negative: in the past). */
const fromNow = (hours) => new Date(Date.now() + hours * HOUR).toISOString();

const userIdOf = (email) => db.prepare('SELECT user_id FROM users WHERE email = ?').get(email).user_id;

/** Inserts a hike directly in the database (the API does not accept departures in the past). */
function insertHike({
    email = ANNA,
    departure = fromNow(-4),
    arrival = fromNow(-0.25),
    status = 'scheduled',
    partySize = 1,
    passages = [],
    members = [],
} = {}) {
    const { lastInsertRowid } = db
        .prepare(
            `INSERT INTO hikes (user_id, destination, route, scheduled_departure, expected_arrival, party_size, status)
             VALUES (?, 'Monte Viso', 'Via the Chiaretto lake', ?, ?, ?, ?)`,
        )
        .run(userIdOf(email), departure, arrival, partySize, status);

    const hikeId = Number(lastInsertRowid);
    createdHikeIds.push(hikeId);

    passages.forEach((name, i) =>
        db.prepare('INSERT INTO hike_passages (hike_id, position, name) VALUES (?, ?, ?)')
            .run(hikeId, i + 1, name),
    );

    members.forEach((member, i) =>
        db.prepare('INSERT INTO hike_members (hike_id, position, name, phone) VALUES (?, ?, ?, ?)')
            .run(hikeId, i + 1, member.name, member.phone ?? null),
    );

    return hikeId;
}

function insertAlert(hikeId, alertNumber, createdAt, emailSentAt = null) {
    db.prepare(
        `INSERT INTO hike_alerts (hike_id, alert_number, created_at, email_sent_at)
         VALUES (?, ?, ?, ?)`,
    ).run(hikeId, alertNumber, createdAt, emailSentAt);
}

beforeAll(async () => {
    tmpDir = mkdtempSync(path.join(tmpdir(), 'mountain-hut-'));
    const dbPath = path.join(tmpDir, 'test.sqlite');

    execFileSync('node', ['db/init-db.js'], {
        cwd: BACKEND_DIR,
        env: { ...process.env, DB_PATH: dbPath },
    });

    db = new DatabaseSync(dbPath, { timeout: 5000 });

    // Exclude the overdue seed hike to keep the test fixtures isolated.
    db.prepare("UPDATE hikes SET status = 'returned' WHERE hike_id = ?")
        .run(OVERDUE_SEED_HIKE);

    server = await startServer(dbPath);
}, 20000);

afterEach(() => {
    for (const hikeId of createdHikeIds) {
        db.prepare('DELETE FROM hike_alerts WHERE hike_id = ?').run(hikeId);
        db.prepare('DELETE FROM hike_members WHERE hike_id = ?').run(hikeId);
        db.prepare('DELETE FROM hike_passages WHERE hike_id = ?').run(hikeId);
        db.prepare('DELETE FROM hikes WHERE hike_id = ?').run(hikeId);
    }
    createdHikeIds = [];
});

afterAll(async () => {
    if (server) {
        server.kill();
        await once(server, 'exit');
    }
    db?.close();
    if (tmpDir) {
        rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5 });
    }
});

describe('GET `/api/hikes/overdue`', () => {
    // ---------- Success (200) ----------

    it('returns an overdue hike without alerts with its summary information', async () => {
        const cookie = await loginAs(JULIA);
        const departure = fromNow(-4);
        const arrival = fromNow(-0.25);

        const hikeId = insertHike({
            departure,
            arrival,
            partySize: 2,
        });

        const user = db.prepare('SELECT phone FROM users WHERE user_id = ?')
            .get(userIdOf(ANNA));

        const res = await getOverdueHikes(cookie);

        expect(res.status).toBe(200);
        expect(res.body).toEqual([
            {
                hikeId,
                destination: 'Monte Viso',
                scheduledDeparture: departure,
                expectedArrival: arrival,
                partySize: 2,
                hiker: {
                    userId: userIdOf(ANNA),
                    name: 'Anna Winden',
                    phone: user.phone,
                },
                alertNumber: 0,
                lastAlertAt: null,
                totalAlerts: 5,
            },
        ]);
    });

    it('returns only the latest alert information for an overdue hike with multiple alerts', async () => {
        const cookie = await loginAs(JULIA);
        const hikeId = insertHike();

        const firstAlertAt = fromNow(-0.2);
        const lastAlertAt = fromNow(-0.1);

        insertAlert(hikeId, 1, firstAlertAt, firstAlertAt);
        insertAlert(hikeId, 2, lastAlertAt, lastAlertAt);

        const res = await getOverdueHikes(cookie);

        expect(res.status).toBe(200);
        expect(res.body).toHaveLength(1);
        expect(res.body[0]).toMatchObject({
            hikeId,
            alertNumber: 2,
            lastAlertAt,
            totalAlerts: 5,
        });
    });

    it('orders overdue hikes by expected return time', async () => {
        const cookie = await loginAs(JULIA);

        const later = insertHike({
            email: ANNA,
            arrival: fromNow(-0.1),
        });

        const sooner = insertHike({
            email: BRUNO,
            arrival: fromNow(-0.5),
        });

        const res = await getOverdueHikes(cookie);

        expect(res.status).toBe(200);
        expect(res.body.map((h) => h.hikeId)).toEqual([sooner, later]);
    });

    it('does not return a hike whose expected return time has not passed', async () => {
        const cookie = await loginAs(JULIA);

        const overdue = insertHike();

        const notOverdue = insertHike({
            departure: fromNow(-1),
            arrival: fromNow(2),
        });

        const res = await getOverdueHikes(cookie);

        expect(res.status).toBe(200);
        expect(res.body.map((h) => h.hikeId)).toEqual([overdue]);
        expect(res.body.map((h) => h.hikeId)).not.toContain(notOverdue);
    });

    it.each(['returned', 'cancelled'])(
        'does not return an overdue hike that is %s',
        async (status) => {
            const cookie = await loginAs(JULIA);
            const overdue = insertHike();
            const excluded = insertHike({ status });

            const res = await getOverdueHikes(cookie);

            expect(res.status).toBe(200);
            expect(res.body.map((h) => h.hikeId)).toEqual([overdue]);
            expect(res.body.map((h) => h.hikeId)).not.toContain(excluded);
        },
    );

    it('returns an empty list when there are no overdue hikes', async () => {
        const cookie = await loginAs(JULIA);

        const res = await getOverdueHikes(cookie);

        expect(res.status).toBe(200);
        expect(res.body).toEqual([]);
    });

    // ---------- Unauthorized (401) ----------

    it('returns 401 when the user is not logged in', async () => {
        const res = await getOverdueHikes(null);

        expect(res.status).toBe(401);
        expect(res.body).toEqual({ error: 'UNAUTHORIZED' });
    });

    // ---------- Forbidden (403) ----------

    it.each([CARL, ANNA])(
        'returns 403 when the user is not a warden (%s)',
        async (email) => {
            const cookie = await loginAs(email);

            const res = await getOverdueHikes(cookie);

            expect(res.status).toBe(403);
            expect(res.body).toEqual({ error: 'FORBIDDEN' });
        },
    );
});

describe('GET `/api/hikes/:hikeId`', () => {
    // ---------- Success (200) ----------

    it('returns the complete route, party and emergency information of an overdue hike', async () => {
        const cookie = await loginAs(JULIA);
        const departure = fromNow(-4);
        const arrival = fromNow(-0.25);

        const passages = [
            'Viso Mozzo',
            'Chiaretto saddle',
            'Alpe Gias',
        ];

        const members = [
            { name: 'Luca Verdi', phone: '+393332222222' },
            { name: 'Sara Neri', phone: null },
        ];

        const hikeId = insertHike({
            departure,
            arrival,
            partySize: 3,
            passages,
            members,
        });

        const row = db.prepare('SELECT * FROM hikes WHERE hike_id = ?')
            .get(hikeId);

        const user = db.prepare('SELECT phone FROM users WHERE user_id = ?')
            .get(userIdOf(ANNA));

        const res = await getOverdueHike(cookie, hikeId);

        expect(res.status).toBe(200);
        expect(res.body).toEqual({
            hikeId,
            destination: 'Monte Viso',
            route: 'Via the Chiaretto lake',
            passages,
            scheduledDeparture: departure,
            expectedArrival: arrival,
            partySize: 3,
            members,
            status: 'scheduled',
            createdAt: row.created_at,
            isOverdue: true,
            hiker: {
                userId: userIdOf(ANNA),
                name: 'Anna Winden',
                email: ANNA,
                phone: user.phone,
                notes: 'Registered mountain guide',
                emergencyContact: 'Peter Winden (brother), +39 340 7654321',
            },
            alertNumber: 0,
            lastAlertAt: null,
            totalAlerts: 5,
            alerts: [],
        });
    });

    it('returns the alert history ordered by alert number and the latest alert information', async () => {
        const cookie = await loginAs(JULIA);
        const hikeId = insertHike();

        const firstAlertAt = fromNow(-0.2);
        const secondAlertAt = fromNow(-0.15);
        const thirdAlertAt = fromNow(-0.1);

        // Insert alerts out of order to verify the response ordering.
        insertAlert(hikeId, 3, thirdAlertAt, thirdAlertAt);
        insertAlert(hikeId, 1, firstAlertAt, firstAlertAt);
        insertAlert(hikeId, 2, secondAlertAt, secondAlertAt);

        const res = await getOverdueHike(cookie, hikeId);

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({
            hikeId,
            alertNumber: 3,
            lastAlertAt: thirdAlertAt,
            totalAlerts: 5,
            alerts: [
                {
                    alertNumber: 1,
                    createdAt: firstAlertAt,
                    emailSentAt: firstAlertAt,
                },
                {
                    alertNumber: 2,
                    createdAt: secondAlertAt,
                    emailSentAt: secondAlertAt,
                },
                {
                    alertNumber: 3,
                    createdAt: thirdAlertAt,
                    emailSentAt: thirdAlertAt,
                },
            ],
        });
    });

    it('returns empty passages, members and alerts for an overdue hike without them', async () => {
        const cookie = await loginAs(JULIA);
        const hikeId = insertHike();

        const res = await getOverdueHike(cookie, hikeId);

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({
            hikeId,
            partySize: 1,
            passages: [],
            members: [],
            alertNumber: 0,
            lastAlertAt: null,
            totalAlerts: 5,
            alerts: [],
        });
    });

    it('returns null notes and emergency contact when they are not provided', async () => {
        const cookie = await loginAs(JULIA);

        const hikeId = insertHike({
            email: 'edward@mountainhut.test',
        });

        const res = await getOverdueHike(cookie, hikeId);

        expect(res.status).toBe(200);
        expect(res.body.hiker).toMatchObject({
            name: 'Edward Coles',
            notes: null,
            emergencyContact: null,
        });
    });

    it('does not mix the members, passages or alerts of different hikes', async () => {
        const cookie = await loginAs(JULIA);

        const first = insertHike({
            email: ANNA,
            partySize: 2,
            passages: ['Viso Mozzo'],
            members: [{ name: 'Luca Verdi', phone: null }],
        });

        const second = insertHike({
            email: BRUNO,
            partySize: 2,
            passages: ['Vallanta pass'],
            members: [{ name: 'Sara Neri', phone: null }],
        });

        const alertAt = fromNow(-0.1);
        insertAlert(second, 1, alertAt, alertAt);

        const res = await getOverdueHike(cookie, first);

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({
            hikeId: first,
            passages: ['Viso Mozzo'],
            members: [{ name: 'Luca Verdi', phone: null }],
            alertNumber: 0,
            lastAlertAt: null,
            alerts: [],
        });
    });

    // ---------- Bad Request (400) ----------

    it.each(['abc', '0', '-1', '1.5'])(
        'returns 400 when the hike ID is invalid (%s)',
        async (hikeId) => {
            const cookie = await loginAs(JULIA);

            const res = await getOverdueHike(cookie, hikeId);

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ error: 'INVALID_INPUT' });
        },
    );

    // ---------- Unauthorized (401) ----------

    it('returns 401 when the user is not logged in', async () => {
        const hikeId = insertHike();

        const res = await getOverdueHike(null, hikeId);

        expect(res.status).toBe(401);
        expect(res.body).toEqual({ error: 'UNAUTHORIZED' });
    });

    // ---------- Forbidden (403) ----------

    it.each([CARL, ANNA])(
        'returns 403 when the user is not a warden (%s)',
        async (email) => {
            const cookie = await loginAs(email);
            const hikeId = insertHike();

            const res = await getOverdueHike(cookie, hikeId);

            expect(res.status).toBe(403);
            expect(res.body).toEqual({ error: 'FORBIDDEN' });
        },
    );

    // ---------- Not Found (404) ----------

    it('returns 404 when the hike does not exist', async () => {
        const cookie = await loginAs(JULIA);
        const { maxId } = db.prepare('SELECT MAX(hike_id) AS maxId FROM hikes').get();

        const res = await getOverdueHike(cookie, maxId + 1);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: 'HIKE_NOT_FOUND' });
    });

    // ---------- Conflict (409) ----------

    it('returns 409 when the expected return time has not passed', async () => {
        const cookie = await loginAs(JULIA);

        const hikeId = insertHike({
            departure: fromNow(-1),
            arrival: fromNow(2),
        });

        const res = await getOverdueHike(cookie, hikeId);

        expect(res.status).toBe(409);
        expect(res.body).toEqual({ error: 'HIKE_NOT_OVERDUE' });
    });

    it.each(['returned', 'cancelled'])(
        'returns 409 when an overdue hike is %s',
        async (status) => {
            const cookie = await loginAs(JULIA);
            const hikeId = insertHike({ status });

            const res = await getOverdueHike(cookie, hikeId);

            expect(res.status).toBe(409);
            expect(res.body).toEqual({ error: 'HIKE_NOT_OVERDUE' });
        },
    );
});