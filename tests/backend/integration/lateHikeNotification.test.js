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

const EMPLOYEE = 'employee@mountainhut.test';
const WARDEN = 'warden@mountainhut.test';
const ANNA = 'anna@mountainhut.test';
const BRUNO = 'bruno@mountainhut.test';

let tmpDir;
let db;
let server;
let serverOutput = '';
let seedHikeId;
const cookies = {};

function startServer(dbPath) {
    return new Promise((resolve, reject) => {
        const proc = spawn('node', ['index.js'], {
            cwd: BACKEND_DIR,
            env: {
                ...process.env,
                DB_PATH: dbPath,
                PORT: String(PORT),
                SESSION_SECRET: 'test',
                MAIL_USER: '',
                // The 30-minute notification threshold becomes 500 ms in this isolated test server.
                MISSING_HIKE_TIME_SCALE: '3600',
            },
            stdio: ['ignore', 'pipe', 'pipe'],
        });

        let started = false;
        proc.stdout.on('data', (chunk) => {
            serverOutput += chunk.toString();
            if (!started && serverOutput.includes('backend running')) {
                started = true;
                resolve(proc);
            }
        });
        proc.stderr.on('data', (chunk) => {
            serverOutput += chunk.toString();
        });
        proc.once('exit', (code) => {
            if (!started) reject(new Error(`Backend exited with code ${code}\n${serverOutput}`));
        });
        proc.once('error', reject);
    });
}

async function loginAs(email) {
    const response = await fetch(`${BASE_URL}/api/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'password' }),
    });
    expect(response.status).toBe(201);
    return response.headers.getSetCookie()[0].split(';')[0];
}

async function getLateHikes(cookie) {
    const response = await fetch(`${BASE_URL}/api/hikes/late`, {
        headers: cookie ? { Cookie: cookie } : {},
    });
    return {
        status: response.status,
        body: await response.json().catch(() => null),
    };
}

const userIdOf = (email) =>
    db.prepare('SELECT user_id FROM users WHERE email = ?').get(email).user_id;

function insertHike({ email, destination, expectedArrival, status = 'scheduled' }) {
    const arrival = expectedArrival ?? new Date(Date.now() - 10_000).toISOString();
    const departure = new Date(Date.parse(arrival) - 6 * 60 * 60 * 1000).toISOString();
    const result = db.prepare(`
        INSERT INTO hikes (
            user_id, destination, route, scheduled_departure, expected_arrival, party_size, status
        )
        VALUES (?, ?, 'Test route', ?, ?, 1, ?)
    `).run(userIdOf(email), destination, departure, arrival, status);
    return Number(result.lastInsertRowid);
}

const emailWasSent = (destination, email) => vi.waitFor(() => {
    expect(serverOutput).toContain(`To: ${email}`);
    expect(serverOutput).toContain(`Subject: Mountain Hut - Late return from your hike to ${destination}`);
}, { timeout: 10_000, interval: 50 });

beforeAll(async () => {
    tmpDir = mkdtempSync(path.join(tmpdir(), 'mountain-hut-us26-'));
    const dbPath = path.join(tmpDir, 'test.sqlite');
    execFileSync('node', ['db/init-db.js'], {
        cwd: BACKEND_DIR,
        env: { ...process.env, DB_PATH: dbPath },
    });

    db = new DatabaseSync(dbPath);
    db.exec('PRAGMA busy_timeout = 5000');
    seedHikeId = db.prepare('SELECT COALESCE(MAX(hike_id), 0) AS id FROM hikes').get().id;

    server = await startServer(dbPath);
    [cookies.employee, cookies.warden, cookies.anna, cookies.bruno] = await Promise.all(
        [EMPLOYEE, WARDEN, ANNA, BRUNO].map(loginAs),
    );
}, 20_000);

afterEach(() => {
    db.prepare('DELETE FROM hikes WHERE hike_id > ?').run(seedHikeId);
});

afterAll(async () => {
    if (server && server.exitCode === null) {
        const exited = once(server, 'exit');
        server.kill('SIGTERM');
        await exited;
    }

    db?.close();
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5 });
});

describe('GET /api/hikes/late and late-hiker notification', () => {
    it('shows only the hiker’s late scheduled hikes, emails them, and removes the notice after safe arrival', async () => {
        const destination = `US26 late hike ${Date.now()}`;
        const lateHikeId = insertHike({ email: ANNA, destination });
        const notLateHikeId = insertHike({
            email: ANNA,
            destination: `${destination} not late`,
            expectedArrival: new Date(Date.now() + 60_000).toISOString(),
        });
        const returnedHikeId = insertHike({
            email: ANNA,
            destination: `${destination} returned`,
            status: 'returned',
        });
        const otherHikerLateHikeId = insertHike({
            email: BRUNO,
            destination: `${destination} other hiker`,
        });

        const [anonymous, employee, warden, lateHikes] = await Promise.all([
            getLateHikes(null),
            getLateHikes(cookies.employee),
            getLateHikes(cookies.warden),
            getLateHikes(cookies.anna),
        ]);

        expect(anonymous).toEqual({ status: 401, body: { error: 'UNAUTHORIZED' } });
        expect(employee).toEqual({ status: 403, body: { error: 'FORBIDDEN' } });
        expect(warden).toEqual({ status: 403, body: { error: 'FORBIDDEN' } });
        expect(lateHikes.status).toBe(200);
        expect(lateHikes.body).toHaveLength(1);
        expect(lateHikes.body[0]).toMatchObject({
            hikeId: lateHikeId,
            destination,
            status: 'scheduled',
        });
        expect(lateHikes.body.map(({ hikeId }) => hikeId)).not.toContain(notLateHikeId);
        expect(lateHikes.body.map(({ hikeId }) => hikeId)).not.toContain(returnedHikeId);
        expect(lateHikes.body.map(({ hikeId }) => hikeId)).not.toContain(otherHikerLateHikeId);

        await emailWasSent(destination, ANNA);
        await vi.waitFor(() => {
            expect(db.prepare('SELECT late_email_sent_at FROM hikes WHERE hike_id = ?')
                .get(lateHikeId).late_email_sent_at).toBeTruthy();
        }, { timeout: 10_000, interval: 50 });

        const confirmed = await fetch(`${BASE_URL}/api/hikes/${lateHikeId}/confirm-arrival`, {
            method: 'PUT',
            headers: { Cookie: cookies.anna },
        });
        expect(confirmed.status).toBe(200);
        expect(await confirmed.json()).toMatchObject({ hikeId: lateHikeId, status: 'returned' });

        const afterConfirmation = await getLateHikes(cookies.anna);
        expect(afterConfirmation).toEqual({ status: 200, body: [] });
    });
});
