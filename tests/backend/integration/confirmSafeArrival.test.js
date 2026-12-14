import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
const PORT = 3204;
const BASE_URL = `http://localhost:${PORT}`;

const ANNA = 'anna@mountainhut.test';
const BRUNO = 'bruno@mountainhut.test';
const CARL = 'employee@mountainhut.test';
const JULIA = 'warden@mountainhut.test';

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

async function request(method, url, cookie, body) {
    const res = await fetch(`${BASE_URL}${url}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
}

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const TODAY = new Date();
TODAY.setUTCHours(0, 0, 0, 0);

const at = (daysFromNow, hour) => new Date(TODAY.getTime() + daysFromNow * DAY + hour * HOUR).toISOString();

function createHikePayload(offsetDays = 30) {
    return {
        destination: 'Monte Viso Summit',
        route: 'Pian del Re to Refuge trail',
        scheduledDeparture: at(offsetDays, 8),
        expectedArrival: at(offsetDays, 16),
        partySize: 2,
        passages: ['Refuge Quintino Sella', 'High Pass'],
    };
}

beforeAll(async () => {
    tmpDir = mkdtempSync(path.join(tmpdir(), 'mountain-hut-'));
    const dbPath = path.join(tmpDir, 'test.sqlite');
    execFileSync('node', ['db/init-db.js'], { cwd: BACKEND_DIR, env: { ...process.env, DB_PATH: dbPath } });

    db = new DatabaseSync(dbPath);
    // waits for the writes of the backend instead of failing with "database is locked"
    db.exec('PRAGMA busy_timeout = 5000');
    seed = db.prepare('SELECT COALESCE(MAX(hike_id), 0) AS hikeId FROM hikes').get();

    server = await startServer(dbPath);

    // logged in once for the whole file: every login hashes the password (scrypt), which is slow
    [cookies.anna, cookies.bruno, cookies.carl, cookies.julia] = await Promise.all([ANNA, BRUNO, CARL, JULIA].map(loginAs));
}, 20000);

afterEach(() => {
    db.prepare('DELETE FROM hike_passages WHERE hike_id > ?').run(seed.hikeId);
    db.prepare('DELETE FROM hikes WHERE hike_id > ?').run(seed.hikeId);
});

afterAll(async () => {
    db?.close();
    if (server) {
        server.kill();
        await once(server, 'exit');
    }
    rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5 });
});

describe('Confirm Safe Arrival (Backend Integration)', () => {
    const createHike = (cookie, overrides) => request('POST', '/api/hikes', cookie, { ...createHikePayload(), ...overrides });
    const confirm = (cookie, hikeId) => request('PUT', `/api/hikes/${hikeId}/confirm-arrival`, cookie);
    const savedStatus = (hikeId) => db.prepare('SELECT status FROM hikes WHERE hike_id = ?').get(hikeId).status;

    it('rejects anonymous users, other roles, invalid and unknown hikes', async () => {
        const [anonymousList, anonymousConfirm, forbidden, invalid, unknown] = await Promise.all([
            request('GET', '/api/hikes'),
            confirm(null, 1),
            Promise.all([cookies.carl, cookies.julia].flatMap((cookie) => [
                request('GET', '/api/hikes', cookie),
                confirm(cookie, 1),
            ])),
            Promise.all(['0', '-3', 'abc', '2.5'].map((id) => confirm(cookies.anna, id))),
            confirm(cookies.anna, 999999),
        ]);

        expect(anonymousList.status).toBe(401);
        expect(anonymousConfirm.status).toBe(401);
        for (const res of forbidden) expect(res.status).toBe(403);
        for (const res of invalid) expect(res.status).toBe(400);
        expect(unknown).toMatchObject({ status: 404, body: { error: 'HIKE_NOT_FOUND' } });
    });

    it('lists only the hikes of the hiker, sorted by departure, with their ordered passages', async () => {
        const passages = ['Point 1', 'Point 2', 'Point 3'];
        // creations are transactions: the backend runs them one at a time
        const [later, earlier, ofBruno] = await Promise.all([
            createHike(cookies.anna, { ...createHikePayload(32), destination: 'Later Destination' }),
            createHike(cookies.anna, { ...createHikePayload(31), destination: 'Earlier Destination', passages }),
            createHike(cookies.bruno, createHikePayload(33)),
        ]);
        for (const res of [later, earlier, ofBruno]) expect(res.status).toBe(201);

        const res = await request('GET', '/api/hikes', cookies.anna);

        expect(res.status).toBe(200);
        const ids = res.body.map((h) => h.hikeId);
        expect(ids).not.toContain(ofBruno.body.hikeId);
        expect(ids.indexOf(earlier.body.hikeId)).toBeGreaterThanOrEqual(0);
        expect(ids.indexOf(earlier.body.hikeId)).toBeLessThan(ids.indexOf(later.body.hikeId));
        expect(res.body.find((h) => h.hikeId === earlier.body.hikeId).passages).toEqual(passages);
    });

    it('cancels a hike declared completed before its departure, only once and only for its hiker', async () => {
        const created = await createHike(cookies.anna, createHikePayload(36));
        expect(created.status).toBe(201);
        const { hikeId } = created.body;

        // another hiker does not even see it
        expect((await confirm(cookies.bruno, hikeId)).status).toBe(404);
        expect(savedStatus(hikeId)).toBe('scheduled');

        const res = await confirm(cookies.anna, hikeId);
        expect(res).toMatchObject({ status: 200, body: { hikeId, status: 'cancelled' } });
        expect(savedStatus(hikeId)).toBe('cancelled');

        const [list, again] = await Promise.all([request('GET', '/api/hikes', cookies.anna), confirm(cookies.anna, hikeId)]);
        expect(list.body.find((h) => h.hikeId === hikeId).status).toBe('cancelled');
        expect(again).toMatchObject({ status: 409, body: { error: 'HIKE_ALREADY_CONFIRMED' } });
    });

    it('marks a hike that has already started as safely returned', async () => {
        // a hike cannot be registered in the past: it is inserted already started
        const { lastInsertRowid } = db.prepare(`
            INSERT INTO hikes (user_id, destination, route, scheduled_departure, expected_arrival, party_size)
            VALUES ((SELECT user_id FROM users WHERE email = ?), 'Monte Viso', 'Via the Chiaretto lake', ?, ?, 1)
        `).run(ANNA, new Date(Date.now() - HOUR).toISOString(), new Date(Date.now() + HOUR).toISOString());
        const hikeId = Number(lastInsertRowid);

        const res = await confirm(cookies.anna, hikeId);

        expect(res).toMatchObject({ status: 200, body: { hikeId, status: 'returned' } });
        expect(savedStatus(hikeId)).toBe('returned');
    });
});
