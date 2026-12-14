import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
const PORT = 3207;
const BASE_URL = `http://localhost:${PORT}`;

// Seed users (see db/init-db.js)
const JULIA = 'warden@mountainhut.test'; // warden
const CARL = 'employee@mountainhut.test'; // employee
const ANNA = 'anna@mountainhut.test'; // hiker
const BRUNO = 'bruno@mountainhut.test'; // hiker

const HOUR = 60 * 60 * 1000;
// Expected return time of the hikes of the tests: days ago, so that the seed hikes are never overdue at the checked times
const RETURN = Date.now() - 10 * 24 * HOUR;
/** Date `hours` hours after the expected return time. */
const after = (hours) => new Date(RETURN + hours * HOUR);

let tmpDir;
let db;
let server;
let seed;
let checkMissingHikes;
// what the backend prints: the emails are printed there because SMTP is not configured in the tests
let serverOutput = '';
const cookies = {};

function startServer(dbPath) {
    return new Promise((resolve, reject) => {
        const proc = spawn('node', ['index.js'], {
            cwd: BACKEND_DIR,
            env: { ...process.env, DB_PATH: dbPath, PORT: String(PORT), MISSING_HIKE_TIME_SCALE: '1' },
        });
        let started = false;
        proc.stdout.on('data', (chunk) => {
            serverOutput += chunk.toString();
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

async function getMissingHikes(cookie, url = '/api/hikes/missing') {
    const res = await fetch(`${BASE_URL}${url}`, {
        headers: cookie ? { Cookie: cookie } : {},
    });
    return { status: res.status, body: await res.json().catch(() => null) };
}

const getReturnedHikes = (cookie) => getMissingHikes(cookie, '/api/hikes/returned');

async function confirmArrival(cookie, hikeId) {
    const res = await fetch(`${BASE_URL}/api/hikes/${hikeId}/confirm-arrival`, { method: 'PUT', headers: { Cookie: cookie } });
    return res.status;
}

const userIdOf = (email) => db.prepare('SELECT user_id FROM users WHERE email = ?').get(email).user_id;

/** Inserts a hike directly in the database (the API does not accept departures in the past). */
function insertHike({ email = ANNA, arrival = after(0), status = 'scheduled' } = {}) {
    const { lastInsertRowid } = db
        .prepare(
            `INSERT INTO hikes (user_id, destination, route, scheduled_departure, expected_arrival, party_size, status)
             VALUES (?, 'Monte Viso', 'Via the Chiaretto lake', ?, ?, 2, ?)`,
        )
        .run(userIdOf(email), new Date(arrival.getTime() - 6 * HOUR).toISOString(), arrival.toISOString(), status);
    return Number(lastInsertRowid);
}

const alertsOf = (hikeId) =>
    db.prepare('SELECT alert_number, created_at, email_sent_at FROM hike_alerts WHERE hike_id = ? ORDER BY alert_number')
        .all(hikeId);

/** Runs the check at each of the given times, with a mocked sendEmail: returns the mock. */
// The email sender is injected (checkMissingHikes(now, { sendEmail })): the emails it receives are
// the outcome of the check, the only way to see them, so the tests assert on its calls on purpose.
async function runChecks(...times) {
    const sendEmail = vi.fn().mockResolvedValue();
    for (const now of times) {
        await checkMissingHikes(now, { sendEmail });
    }
    return sendEmail;
}

const subjects = (sendEmail) => sendEmail.mock.calls.map(([email]) => email.subject);

beforeAll(async () => {
    tmpDir = mkdtempSync(path.join(tmpdir(), 'mountain-hut-us24-'));
    const dbPath = path.join(tmpDir, 'test.sqlite');
    execFileSync('node', ['db/init-db.js'], { cwd: BACKEND_DIR, env: { ...process.env, DB_PATH: dbPath } });

    db = new DatabaseSync(dbPath);
    // waits for the writes of the backend instead of failing with "database is locked"
    db.exec('PRAGMA busy_timeout = 5000');
    seed = db.prepare('SELECT MAX(hike_id) AS hikeId FROM hikes').get();

    // The job and the DAOs open the database of DB_PATH when they are imported;
    // the rules use real hours, whatever MISSING_HIKE_TIME_SCALE backend/.env sets for demos
    vi.stubEnv('DB_PATH', dbPath);
    vi.stubEnv('MISSING_HIKE_TIME_SCALE', '1');
    ({ checkMissingHikes } = await import('../../../backend/services/missingHikeJob.js'));

    server = await startServer(dbPath);

    // logged in once for the whole file: every login hashes the password (scrypt), which is slow
    [cookies.carl, cookies.julia, cookies.anna, cookies.bruno] = await Promise.all([CARL, JULIA, ANNA, BRUNO].map(loginAs));
}, 20000);

afterEach(() => {
    db.prepare('DELETE FROM hike_alerts').run();
    db.prepare('DELETE FROM hikes WHERE hike_id > ?').run(seed.hikeId);
});

afterAll(async () => {
    vi.unstubAllEnvs();
    db?.close();
    if (server) {
        server.kill();
        await once(server, 'exit');
    }
    try {
        rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5 });
    } catch {
        // Windows: the DAO imported by the test still holds the sqlite file open
    }
});

const subject = (n, name = 'Anna Winden') => `[Mountain Hut] Missing Hiker Alert #${n} - ${name}`;

describe('check of the missing hikers', () => {
    it('alerts the warden from 2 hours after the expected return, once per hour, up to 5 alerts, only for scheduled hikes', async () => {
        const hikeId = insertHike();
        const returned = insertHike({ email: BRUNO, status: 'returned' });
        const cancelled = insertHike({ email: BRUNO, status: 'cancelled' });

        // one minute before the 2 hours nothing happens
        const early = await runChecks(new Date(after(2).getTime() - 60 * 1000));
        expect(alertsOf(hikeId)).toEqual([]);
        expect(early).not.toHaveBeenCalled();

        const first = await runChecks(after(2));
        expect(alertsOf(hikeId)).toEqual([
            { alert_number: 1, created_at: after(2).toISOString(), email_sent_at: after(2).toISOString() },
        ]);
        expect(first).toHaveBeenCalledTimes(1);
        expect(first).toHaveBeenCalledWith({
            to: JULIA,
            subject: subject(1),
            text: expect.stringContaining('Alert number: 1 of 5'),
        });

        // a check within the same hour sends nothing, and there are no alerts after the fifth
        const following = await runChecks(after(2.5), after(3), after(4), after(5), after(6), after(7), after(8));
        expect(alertsOf(hikeId).map((a) => a.alert_number)).toEqual([1, 2, 3, 4, 5]);
        expect(subjects(following)).toEqual([2, 3, 4, 5].map((n) => subject(n)));

        expect(alertsOf(returned)).toEqual([]);
        expect(alertsOf(cancelled)).toEqual([]);
    });

    it('sends an email that could not be sent at the next check, and after a pause only the alert of the current hour', async () => {
        const hikeId = insertHike();
        const failingSendEmail = vi.fn().mockRejectedValue(new Error('SMTP unavailable'));
        await checkMissingHikes(after(2), { sendEmail: failingSendEmail });

        expect(alertsOf(hikeId)).toEqual([
            { alert_number: 1, created_at: after(2).toISOString(), email_sent_at: null },
        ]);

        const retry = await runChecks(after(2.5));
        expect(alertsOf(hikeId)).toEqual([
            { alert_number: 1, created_at: after(2).toISOString(), email_sent_at: after(2.5).toISOString() },
        ]);
        expect(subjects(retry)).toEqual([subject(1)]);

        // the check could not run for hours: no alerts for the hours missed
        const afterPause = await runChecks(after(5.5));
        expect(alertsOf(hikeId).map((a) => a.alert_number)).toEqual([1, 4]);
        expect(subjects(afterPause)).toEqual([subject(4)]);
    });
});

describe('GET `/api/hikes/missing`', () => {
    it('is only for employees and wardens', async () => {
        const [anonymous, hiker] = await Promise.all([getMissingHikes(null), getMissingHikes(cookies.anna)]);

        expect(anonymous).toEqual({ status: 401, body: { error: 'UNAUTHORIZED' } });
        expect(hiker).toEqual({ status: 403, body: { error: 'FORBIDDEN' } });
    });

    it('returns the missing hikers with their last alert, the oldest return first, without who came back', async () => {
        const anna = insertHike({ email: ANNA });
        const bruno = insertHike({ email: BRUNO, arrival: after(-1) });
        insertHike({ email: ANNA, arrival: after(2) }); // not missing yet
        const cameBack = insertHike({ email: BRUNO, arrival: after(0.5) });
        await runChecks(after(2), after(3));
        // the hiker recorded the end of the hike after an alert
        expect(alertsOf(cameBack)).toHaveLength(1);
        db.prepare("UPDATE hikes SET status = 'returned' WHERE hike_id = ?").run(cameBack);

        const [asEmployee, asWarden] = await Promise.all([getMissingHikes(cookies.carl), getMissingHikes(cookies.julia)]);

        expect(asEmployee.status).toBe(200);
        expect(asEmployee.body).toMatchObject([
            { hikeId: bruno, alertNumber: 3, lastAlertAt: after(3).toISOString(), totalAlerts: 5, hiker: { name: 'Bruno Ryn' } },
            { hikeId: anna, alertNumber: 2, lastAlertAt: after(3).toISOString(), totalAlerts: 5, hiker: { name: 'Anna Winden' } },
        ]);
        expect(asEmployee.body).toHaveLength(2);
        expect(asWarden).toEqual(asEmployee);
    });
});

describe('return of a missing hiker', () => {
    const RETURNED_SUBJECT = 'Subject: [Mountain Hut] Hiker returned - ';

    it('is only for employees and wardens', async () => {
        const [anonymous, hiker] = await Promise.all([getReturnedHikes(null), getReturnedHikes(cookies.anna)]);

        expect(anonymous).toEqual({ status: 401, body: { error: 'UNAUTHORIZED' } });
        expect(hiker).toEqual({ status: 403, body: { error: 'FORBIDDEN' } });
    });

    it('emails the wardens and shows the return to the staff for 24 hours, only if the hiker was missing', async () => {
        const missing = insertHike();
        await runChecks(after(2));
        const notMissing = insertHike({ email: BRUNO });
        // returned 25 hours ago after an alert: no longer shown
        const oldReturn = insertHike({ status: 'returned' });
        db.prepare('UPDATE hikes SET returned_at = ? WHERE hike_id = ?').run(new Date(Date.now() - 25 * HOUR).toISOString(), oldReturn);
        db.prepare('INSERT INTO hike_alerts (hike_id, alert_number, created_at) VALUES (?, 1, ?)').run(oldReturn, after(2).toISOString());
        const outputBefore = serverOutput.length;

        // the hiker who was not missing confirms first: an email for him would be printed before Anna's
        expect(await confirmArrival(cookies.bruno, notMissing)).toBe(200);
        expect(await confirmArrival(cookies.anna, missing)).toBe(200);

        await vi.waitFor(() => expect(serverOutput.slice(outputBefore)).toContain(`${RETURNED_SUBJECT}Anna Winden`));
        // only the "hiker returned" emails: the job of the server may print other emails meanwhile
        const emails = serverOutput.slice(outputBefore).split('[mail] SMTP is not configured')
            .filter((email) => email.includes(RETURNED_SUBJECT));
        expect(emails).toHaveLength(1);
        expect(emails[0]).toContain(`To: ${JULIA}\n${RETURNED_SUBJECT}Anna Winden`);

        const [asEmployee, asWarden] = await Promise.all([getReturnedHikes(cookies.carl), getReturnedHikes(cookies.julia)]);
        expect(asEmployee).toMatchObject({ status: 200, body: [{ hikeId: missing, hiker: { name: 'Anna Winden' } }] });
        expect(asEmployee.body).toHaveLength(1);
        expect(Date.parse(asEmployee.body[0].returnedAt)).toBeGreaterThan(Date.now() - HOUR);
        expect(asWarden).toEqual(asEmployee);
    });
});
