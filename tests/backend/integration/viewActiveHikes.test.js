import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');

const EDWARD = 'edward@mountainhut.test';
const EMPLOYEE = 'employee@mountainhut.test';
const WARDEN = 'warden@mountainhut.test';

const PORT = 3214;
const BASE_URL = `http://localhost:${PORT}`;

const HOUR = 60 * 60 * 1000;

let tmpDir;
let db;
let server;
let lastSeedHikeId;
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
            if (chunk.toString().includes('backend running')) {
                started = true;
                resolve(proc);
            }
        });

        proc.once('exit', (code) => {
            if (!started) {
                reject(new Error(`backend exited with code ${code}`));
            }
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
        body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
}


beforeAll(async () => {
    tmpDir = mkdtempSync(path.join(tmpdir(), 'mountain-hut-us11-'));

    const dbPath = path.join(tmpDir, 'test.sqlite');

    execFileSync('node', ['db/init-db.js'], {
        cwd: BACKEND_DIR,
        env: { ...process.env, DB_PATH: dbPath },
    });

    db = new DatabaseSync(dbPath);
    db.exec('PRAGMA busy_timeout = 5000');

    lastSeedHikeId = db.prepare(`
        SELECT COALESCE(MAX(hike_id), 0) AS hikeId
        FROM hikes
    `).get().hikeId;

    server = await startServer(dbPath);

    // logged in once for the whole file: every login hashes the password (scrypt), which is slow
    [cookies.employee, cookies.edward, cookies.warden] = await Promise.all([EMPLOYEE, EDWARD, WARDEN].map(loginAs));
}, 20000);

afterEach(() => {

    db.prepare(`
    DELETE FROM hikes
    WHERE hike_id > ?
  `).run(lastSeedHikeId);
});

afterAll(async () => {
    db?.close();

    if (server && server.exitCode === null) {
        const exited = once(server, 'exit');
        server.kill();
        await exited;
    }

    if (tmpDir) {
        rmSync(tmpDir, {
            recursive: true,
            force: true,
            maxRetries: 5,
        });
    }
});

// A hike of Edward (user 5) leaving and arriving the given hours from now
function insertHike(destination, departureHours, arrivalHours, status = 'scheduled') {
    const at = (hours) => new Date(Date.now() + hours * HOUR).toISOString();
    return Number(db.prepare(`
        INSERT INTO hikes (user_id, destination, route, scheduled_departure, expected_arrival, party_size, status)
        VALUES (5, ?, 'Test route', ?, ?, 1, ?)
    `).run(destination, at(departureHours), at(arrivalHours), status).lastInsertRowid);
}

describe("GET /api/hikes/active", () => {
    it("returns to employees and wardens only the hikes already started and not over, by expected arrival, with the hiker and all details", async () => {
        const overdue = insertHike('Overdue', -5, -1);
        const onTheWay = insertHike('On the way', -1, 3);
        const notStarted = insertHike('Not started', 2, 6);
        const returned = insertHike('Returned', -5, -2, 'returned');
        const cancelled = insertHike('Cancelled', -5, -2, 'cancelled');

        const [anonymous, hiker, res, warden] = await Promise.all([
            request('GET', '/api/hikes/active'),
            request('GET', '/api/hikes/active', cookies.edward),
            request('GET', '/api/hikes/active', cookies.employee),
            request('GET', '/api/hikes/active', cookies.warden),
        ]);

        expect(anonymous).toEqual({ status: 401, body: { error: 'UNAUTHORIZED' } });
        expect(hiker).toEqual({ status: 403, body: { error: 'FORBIDDEN' } });
        expect(res.status).toBe(200);
        expect(warden).toEqual(res);

        const ids = res.body.map((hike) => hike.hikeId);
        expect(ids).toEqual(expect.arrayContaining([overdue, onTheWay, 4]));
        expect(ids).not.toContain(notStarted);
        expect(ids).not.toContain(returned);
        expect(ids).not.toContain(cancelled);
        const arrivals = res.body.map((hike) => Date.parse(hike.expectedArrival));
        expect(arrivals).toEqual([...arrivals].sort((a, b) => a - b));

        const byId = (id) => res.body.find((hike) => hike.hikeId === id);
        expect(byId(overdue).isOverdue).toBe(true);
        expect(byId(onTheWay)).toMatchObject({ destination: 'On the way', passages: [], members: [], isOverdue: false });
        const seedHiker = db.prepare(`
            SELECT
                u.user_id AS userId,
                u.name,
                u.email,
                u.phone,
                u.notes,
                u.emergency_contact AS emergencyContact
            FROM hikes h
            JOIN users u ON u.user_id = h.user_id
            WHERE h.hike_id = ?
        `).get(4);
        expect(byId(4)).toEqual({
            hikeId: 4,
            destination: 'Viso Mozzo',
            route: 'Ridge route, return through the Vallanta valley',
            passages: ['Vallanta pass'],
            scheduledDeparture: expect.any(String),
            expectedArrival: expect.any(String),
            partySize: 3,
            members: [
                { name: 'Matteo Ferri', phone: '+393334444444' },
                { name: 'Chiara Longo', phone: null },
            ],
            status: 'scheduled',
            createdAt: expect.any(String),
            isOverdue: expect.any(Boolean),
            hiker: seedHiker,
        });
    });

    it("returns an empty list when nobody is on a hike", async () => {
        // all the hikes are back for a moment: much faster than creating the database again
        const scheduled = db.prepare("SELECT hike_id FROM hikes WHERE status = 'scheduled'").all().map((row) => row.hike_id);
        db.exec("UPDATE hikes SET status = 'returned' WHERE status = 'scheduled'");
        try {
            expect(await request('GET', '/api/hikes/active', cookies.employee)).toEqual({ status: 200, body: [] });
        } finally {
            const restore = db.prepare("UPDATE hikes SET status = 'scheduled' WHERE hike_id = ?");
            for (const id of scheduled) restore.run(id);
        }
    });
});
