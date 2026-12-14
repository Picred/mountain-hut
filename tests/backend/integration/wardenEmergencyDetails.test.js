import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
const PORT = 3216;
const BASE_URL = `http://localhost:${PORT}`;

const WARDEN = 'warden@mountainhut.test';
const EMPLOYEE = 'employee@mountainhut.test';
const HIKER = 'anna@mountainhut.test';

const HOUR = 60 * 60 * 1000;

let tmpDir;
let db;
let server;
let seedHikeId;
const cookies = {};

function startServer(dbPath) {
    return new Promise((resolve, reject) => {
        const proc = spawn('node', ['index.js'], {
            cwd: BACKEND_DIR,
            // real hours for the alerts job, whatever backend/.env sets for demos:
            // scaled, the job writes to the database every second while the tests run
            env: { ...process.env, DB_PATH: dbPath, PORT: String(PORT), MISSING_HIKE_TIME_SCALE: '1' },
        });

        let started = false;
        proc.stdout.on('data', (chunk) => {
            if (chunk.toString().includes('backend running')) {
                started = true;
                resolve(proc);
            }
        });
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

async function get(url, cookie) {
    const res = await fetch(`${BASE_URL}${url}`, {
        headers: cookie ? { Cookie: cookie } : {},
    });
    return { status: res.status, body: await res.json() };
}

function insertHike({ email = HIKER, expectedArrival, status = 'scheduled' }) {
    const arrival = expectedArrival ?? new Date(Date.now() - 2 * HOUR).toISOString();
    const departure = new Date(Date.parse(arrival) - 6 * HOUR).toISOString();
    const userId = db.prepare('SELECT user_id FROM users WHERE email = ?').get(email).user_id;
    const result = db.prepare(`
        INSERT INTO hikes (
            user_id, destination, route, scheduled_departure, expected_arrival, party_size, status
        ) VALUES (?, 'Test summit', 'North ridge and return via the lake', ?, ?, 3, ?)
    `).run(userId, departure, arrival, status);
    return Number(result.lastInsertRowid);
}

function insertDetails(hikeId) {
    db.prepare('INSERT INTO hike_passages (hike_id, position, name) VALUES (?, 1, ?)').run(
        hikeId,
        'Eagle pass'
    );
    db.prepare('INSERT INTO hike_passages (hike_id, position, name) VALUES (?, 2, ?)').run(
        hikeId,
        'Blue lake'
    );
    db.prepare(`
        INSERT INTO hike_members (hike_id, position, name, phone)
        VALUES (?, 1, 'Luca Verdi', '+393332222222')
    `).run(hikeId);
    db.prepare(`
        INSERT INTO hike_members (hike_id, position, name, phone)
        VALUES (?, 2, 'Sara Neri', NULL)
    `).run(hikeId);
    db.prepare(`
        INSERT INTO hike_alerts (hike_id, alert_number, created_at, email_sent_at)
        VALUES (?, 1, ?, ?), (?, 2, ?, NULL)
    `).run(
        hikeId,
        '2026-12-03T22:00:00.000Z',
        '2026-12-03T22:01:00.000Z',
        hikeId,
        '2026-12-03T23:00:00.000Z'
    );
}

beforeAll(async () => {
    tmpDir = mkdtempSync(path.join(tmpdir(), 'mountain-hut-us25-'));
    const dbPath = path.join(tmpDir, 'test.sqlite');
    execFileSync('node', ['db/init-db.js'], {
        cwd: BACKEND_DIR,
        env: { ...process.env, DB_PATH: dbPath },
    });

    db = new DatabaseSync(dbPath);
    db.exec('PRAGMA busy_timeout = 5000');
    seedHikeId = db.prepare('SELECT MAX(hike_id) AS hikeId FROM hikes').get().hikeId;
    server = await startServer(dbPath);

    // logged in once for the whole file: every login hashes the password (scrypt), which is slow
    [cookies.warden, cookies.employee, cookies.hiker] = await Promise.all([WARDEN, EMPLOYEE, HIKER].map(loginAs));
}, 20000);

afterEach(() => {
    for (const table of ['hike_alerts', 'hike_members', 'hike_passages']) {
        db.prepare(`DELETE FROM ${table} WHERE hike_id > ?`).run(seedHikeId);
    }
    db.prepare('DELETE FROM hikes WHERE hike_id > ?').run(seedHikeId);
});

afterAll(async () => {
    db?.close();
    if (server && server.exitCode === null) {
        const exited = once(server, 'exit');
        server.kill();
        await exited;
    }
    if (tmpDir) {
        rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5 });
    }
});

describe('warden emergency details API', () => {
    it('lists overdue scheduled hikes, excluding hikes late by less than 2 hours and completed hikes', async () => {
        const overdueId = insertHike({});
        // late, but not missing yet (MH-24: 2 hours after the expected return)
        const lateId = insertHike({ expectedArrival: new Date(Date.now() - HOUR).toISOString() });
        const returnedId = insertHike({ status: 'returned' });

        const res = await get('/api/hikes/overdue', cookies.warden);

        expect(res.status).toBe(200);
        const ids = res.body.map((hike) => hike.hikeId);
        expect(ids).toContain(overdueId);
        expect(ids).not.toContain(lateId);
        expect(ids).not.toContain(returnedId);
        expect(res.body.find((hike) => hike.hikeId === overdueId)).toMatchObject({
            destination: 'Test summit',
            partySize: 3,
            totalAlerts: 5,
            hiker: { name: 'Anna Winden', phone: '+393401234567' },
        });
    });

    it('returns route, party, emergency and alert details of an overdue hike only', async () => {
        const hikeId = insertHike({});
        insertDetails(hikeId);
        const noAlertsId = insertHike({});
        // late, but not missing yet (MH-24: 2 hours after the expected return)
        const lateId = insertHike({ expectedArrival: new Date(Date.now() - HOUR).toISOString() });
        const returnedId = insertHike({ status: 'returned' });

        const [res, noAlerts, ...errors] = await Promise.all([
            get(`/api/hikes/${hikeId}`, cookies.warden),
            get(`/api/hikes/${noAlertsId}`, cookies.warden),
            get('/api/hikes/abc', cookies.warden),
            get('/api/hikes/0', cookies.warden),
            get('/api/hikes/999999', cookies.warden),
            get(`/api/hikes/${lateId}`, cookies.warden),
            get(`/api/hikes/${returnedId}`, cookies.warden),
        ]);

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({
            hikeId,
            destination: 'Test summit',
            route: 'North ridge and return via the lake',
            passages: ['Eagle pass', 'Blue lake'],
            partySize: 3,
            members: [
                { name: 'Luca Verdi', phone: '+393332222222' },
                { name: 'Sara Neri', phone: null },
            ],
            status: 'scheduled',
            isOverdue: true,
            hiker: {
                name: 'Anna Winden',
                email: HIKER,
                phone: '+393401234567',
                notes: 'Registered mountain guide',
                emergencyContact: 'Peter Winden (brother), +39 340 7654321',
            },
            alertNumber: 2,
            lastAlertAt: '2026-12-03T23:00:00.000Z',
            alerts: [
                { alertNumber: 1, createdAt: '2026-12-03T22:00:00.000Z', emailSentAt: '2026-12-03T22:01:00.000Z' },
                { alertNumber: 2, createdAt: '2026-12-03T23:00:00.000Z', emailSentAt: null },
            ],
            totalAlerts: 5,
        });
        // overdue, but no alert sent yet
        expect(noAlerts.status).toBe(200);
        expect(noAlerts.body).toMatchObject({ hikeId: noAlertsId, passages: [], members: [], alertNumber: 0, alerts: [], totalAlerts: 5 });

        expect(errors).toEqual([
            { status: 400, body: { error: 'INVALID_INPUT' } },
            { status: 400, body: { error: 'INVALID_INPUT' } },
            { status: 404, body: { error: 'HIKE_NOT_FOUND' } },
            { status: 409, body: { error: 'HIKE_NOT_OVERDUE' } },
            { status: 409, body: { error: 'HIKE_NOT_OVERDUE' } },
        ]);
    });

    it('lets only the warden use its endpoints', async () => {
        const urls = ['/api/hikes/overdue', '/api/hikes/1'];

        const results = await Promise.all([null, cookies.employee, cookies.hiker]
            .flatMap((cookie) => urls.map((url) => get(url, cookie))));

        expect(results).toEqual([
            ...urls.map(() => ({ status: 401, body: { error: 'UNAUTHORIZED' } })),
            ...urls.map(() => ({ status: 403, body: { error: 'FORBIDDEN' } })),
            ...urls.map(() => ({ status: 403, body: { error: 'FORBIDDEN' } })),
        ]);
    });
});
