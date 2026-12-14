import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
const PORT = 3205;
const BASE_URL = `http://localhost:${PORT}`;

const ANNA = 'anna@mountainhut.test';
const BRUNO = 'bruno@mountainhut.test';
const JULIA = 'warden@mountainhut.test';
const CARL = 'employee@mountainhut.test';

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

// Midnight UTC of today, computed once, so that all dates in a test run
// refer to the same day even if the run crosses midnight.
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const TODAY = new Date();
TODAY.setUTCHours(0, 0, 0, 0);
const NEXT_YEAR = TODAY.getUTCFullYear() + 1;

/** ISO string (UTC) for `daysFromNow` days and `hour` hours after today's 00:00 UTC. */
const at = (daysFromNow, hour) => new Date(TODAY.getTime() + daysFromNow * DAY + hour * HOUR).toISOString();

/** Fresh valid payload on each call, so tests never share or mutate state. */
const validPayload = (day = 30) => ({
    destination: 'Monte Viso',
    route: 'Pian del Re - Colle delle Traversette - Monte Viso',
    scheduledDeparture: at(day, 8),
    expectedArrival: at(day, 17),
    members: [{ name: "Marco", phone: "1112223334" }],
    partySize: 2,
    passages: ['Pian del Re', 'Colle delle Traversette', 'Rifugio Quintino Sella'],
});

const userIdOf = (email) => db.prepare('SELECT user_id FROM users WHERE email = ?').get(email).user_id;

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
    db.prepare('DELETE FROM hike_members WHERE hike_id > ?').run(seed.hikeId);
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

const createHike = (cookie, payload) => request('POST', '/api/hikes', cookie, payload);

// A payload without the given fields
const without = (payload, ...fields) => Object.fromEntries(Object.entries(payload).filter(([key]) => !fields.includes(key)));

describe('POST `/api/hikes`', () => {
    it('rejects anonymous users (before validating the body), other roles and invalid bodies', async () => {
        const day = at(30, 0).slice(0, 10);
        const invalid = [
            ['destination is a number', { destination: 1 }, 'INVALID_INPUT'],
            ['destination is empty', { destination: '' }, 'INVALID_INPUT'],
            ['route is a number', { route: 1 }, 'INVALID_INPUT'],
            ['route is empty', { route: '' }, 'INVALID_INPUT'],
            ['scheduledDeparture is a number', { scheduledDeparture: 1 }, 'INVALID_INPUT'],
            ['scheduledDeparture is empty', { scheduledDeparture: '' }, 'INVALID_INPUT'],
            ['expectedArrival is a number', { expectedArrival: 1 }, 'INVALID_INPUT'],
            ['expectedArrival is empty', { expectedArrival: '' }, 'INVALID_INPUT'],
            ['partySize is negative', { partySize: -1 }, 'INVALID_INPUT'],
            ['partySize is zero', { partySize: 0 }, 'INVALID_INPUT'],
            ['partySize is not an integer', { partySize: 2.5 }, 'INVALID_INPUT'],
            ['partySize is a string', { partySize: 'aaa' }, 'INVALID_INPUT'],
            ['partySize is a numeric string', { partySize: '2' }, 'INVALID_INPUT'],
            ['passages is a number', { passages: 1 }, 'INVALID_INPUT'],
            ['passages is a string', { passages: 'aaa' }, 'INVALID_INPUT'],
            ['passages is null', { passages: null }, 'INVALID_INPUT'],
            ['passages contains an empty string', { passages: ['ok', ''] }, 'INVALID_INPUT'],
            ['passages contains a number', { passages: [1] }, 'INVALID_INPUT'],
            ['members are strings', { members: ['Anna', 'Marco'] }, 'INVALID_INPUT'],
            ['members is a string', { members: 'aaa' }, 'INVALID_INPUT'],
            ['members is a number', { members: 1 }, 'INVALID_INPUT'],
            ['members is null', { members: null }, 'INVALID_INPUT'],
            ['members is an object', { members: {} }, 'INVALID_INPUT'],
            ["a member's phone is empty", { members: [{ name: 'Anna', phone: '' }] }, 'INVALID_INPUT'],
            ["a member's phone is a number", { members: [{ name: 'Anna', phone: 1 }] }, 'INVALID_INPUT'],
            ["a member's name is missing", { members: [{ phone: '111222333' }] }, 'INVALID_INPUT'],
            ["a member's name is empty", { members: [{ name: '', phone: '111222333' }] }, 'INVALID_INPUT'],
            ["a member's name is a number", { members: [{ name: 2, phone: '11122222' }] }, 'INVALID_INPUT'],
            ['scheduledDeparture is not a date', { scheduledDeparture: 'aaa' }, 'INVALID_DATE'],
            ['expectedArrival is not a date', { expectedArrival: 'aaa' }, 'INVALID_DATE'],
            ['scheduledDeparture has no timezone', { scheduledDeparture: `${day}T08:00:00` }, 'INVALID_DATE'],
            ['expectedArrival has no timezone', { expectedArrival: `${day}T17:00:00` }, 'INVALID_DATE'],
            ['scheduledDeparture is date only', { scheduledDeparture: day }, 'INVALID_DATE'],
            ['expectedArrival is date only', { expectedArrival: day }, 'INVALID_DATE'],
            ['scheduledDeparture is a day that does not exist', { scheduledDeparture: `${NEXT_YEAR}-02-30T17:00:00Z` }, 'INVALID_DATE'],
            ['expectedArrival is a day that does not exist', { expectedArrival: `${NEXT_YEAR}-02-30T17:00:00Z` }, 'INVALID_DATE'],
            ['scheduledDeparture has an hour that does not exist', { scheduledDeparture: `${day}T24:00:00Z` }, 'INVALID_DATE'],
            ['scheduledDeparture has a timezone that does not exist', { scheduledDeparture: `${day}T08:00:00+15:00` }, 'INVALID_DATE'],
            ['arrival before departure', { scheduledDeparture: at(30, 17), expectedArrival: at(30, 8) }, 'INVALID_TIME_RANGE'],
            ['arrival equal to departure', { scheduledDeparture: at(30, 8), expectedArrival: at(30, 8) }, 'INVALID_TIME_RANGE'],
            ['departure is in the past', { scheduledDeparture: at(-30, 8), expectedArrival: at(-30, 17) }, 'DEPARTURE_IN_THE_PAST'],
            ['more members than the rest of the party', { members: [{ name: 'Anna' }, { name: 'Marco' }, { name: 'Giovanni' }] }, 'PARTY_SIZE_MISMATCH'],
            ['members without partySize (default 1)', { partySize: undefined, members: [{ name: 'Marco', phone: '1112223334' }] }, 'PARTY_SIZE_MISMATCH'],
        ];
        const missing = ['destination', 'route', 'scheduledDeparture', 'expectedArrival'];
        const hikesBefore = db.prepare('SELECT COUNT(*) AS n FROM hikes').get().n;

        // none of them reaches the database, so they can all run together
        const [anonymous, anonymousInvalid, employee, warden, notAnObject, ...results] = await Promise.all([
            createHike(null, validPayload()),
            createHike(null, { ...validPayload(), partySize: -1 }),
            createHike(cookies.carl, validPayload()),
            createHike(cookies.julia, validPayload()),
            createHike(cookies.anna, [validPayload()]),
            ...invalid.map(([, override]) => createHike(cookies.anna, { ...validPayload(), ...override })),
            ...missing.map((field) => createHike(cookies.anna, without(validPayload(), field))),
        ]);

        expect(anonymous).toMatchObject({ status: 401, body: { error: 'UNAUTHORIZED' } });
        expect(anonymousInvalid).toMatchObject({ status: 401, body: { error: 'UNAUTHORIZED' } });
        expect(employee).toMatchObject({ status: 403, body: { error: 'FORBIDDEN' } });
        expect(warden).toMatchObject({ status: 403, body: { error: 'FORBIDDEN' } });
        expect(notAnObject).toMatchObject({ status: 400, body: { error: 'INVALID_INPUT' } });
        const expected = [...invalid.map(([label, , error]) => [label, error]), ...missing.map((field) => [`${field} is missing`, 'INVALID_INPUT'])];
        expected.forEach(([label, error], i) => {
            expect({ label, ...results[i] }).toEqual({ label, status: 400, body: { error } });
        });
        expect(db.prepare('SELECT COUNT(*) AS n FROM hikes').get().n).toBe(hikesBefore);
    });

    it('creates hikes with any valid combination of party, passages and dates, and saves them', async () => {
        // every hike on its own day, so they do not overlap
        const cases = [
            ['with members', validPayload(40), {}],
            ['without members', without(validPayload(41), 'members'), { members: [] }],
            ['with a member whose phone is null', { ...validPayload(42), members: [{ name: 'Anna', phone: null }] }, {}],
            ['with a member without phone', { ...validPayload(43), members: [{ name: 'Anna' }] }, { members: [{ name: 'Anna', phone: null }] }],
            ['without party data (the hiker alone)', without(validPayload(44), 'members', 'partySize'), { members: [], partySize: 1 }],
            ['with fewer members than the rest of the party', { ...validPayload(45), partySize: 3 }, {}],
            ['with no passages', { ...validPayload(46), passages: [] }, {}],
            ['without passages', without(validPayload(47), 'passages'), { passages: [] }],
            ['with dates in another timezone, saved in UTC', {
                ...validPayload(48),
                scheduledDeparture: `${at(48, 0).slice(0, 10)}T10:00:00+02:00`,
                expectedArrival: `${at(48, 0).slice(0, 10)}T19:00:00+02:00`,
            }, { scheduledDeparture: at(48, 8), expectedArrival: at(48, 17) }],
            ['with text to trim, passages in their order', {
                ...validPayload(49),
                destination: '  Monte Viso ',
                route: ' Pian del Re  ',
                passages: [' Zeta', 'Alfa ', 'Mela'],
                members: [{ name: ' Marco ', phone: ' 1112223334 ' }],
            }, {
                destination: 'Monte Viso',
                route: 'Pian del Re',
                passages: ['Zeta', 'Alfa', 'Mela'],
                members: [{ name: 'Marco', phone: '1112223334' }],
            }],
        ];

        // creations are transactions: the backend runs them one at a time
        const results = await Promise.all(cases.map(([, payload]) => createHike(cookies.anna, payload)));

        cases.forEach(([label, payload, override], i) => {
            expect({ label, ...results[i] }).toEqual({
                label,
                status: 201,
                body: { hikeId: expect.any(Number), userId: userIdOf(ANNA), ...payload, ...override, status: 'scheduled' },
            });
        });

        const { hikeId } = results[0].body;
        const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE hike_id = ?`).get(hikeId).n;
        expect(db.prepare('SELECT status FROM hikes WHERE hike_id = ?').get(hikeId).status).toBe('scheduled');
        expect(count('hike_passages')).toBe(validPayload().passages.length);
        expect(count('hike_members')).toBe(validPayload().members.length);
    });

    it('rejects a hike overlapping another scheduled hike of the same hiker', async () => {
        const first = await createHike(cookies.anna, validPayload());
        expect(first.status).toBe(201);

        const intervals = [
            ['same interval', 8, 17, 409],
            ['partial overlap', 12, 20, 409],
            ['contained', 10, 12, 409],
            ['containing', 6, 20, 409],
            ['adjacent after', 17, 20, 201],
            ['adjacent before', 4, 8, 201],
        ];
        // the two accepted ones do not overlap each other, so the order does not matter
        const [ofBruno, ...results] = await Promise.all([
            createHike(cookies.bruno, validPayload()),
            ...intervals.map(([, from, to]) => createHike(cookies.anna, {
                ...validPayload(), scheduledDeparture: at(30, from), expectedArrival: at(30, to),
            })),
        ]);

        expect(ofBruno.status).toBe(201);
        intervals.forEach(([label, from, to, status], i) => {
            expect({ label, status: results[i].status }).toEqual({ label, status });
            if (status === 409) expect(results[i].body).toEqual({ error: 'HIKE_TIME_CONFLICT' });
        });

        // returned and cancelled hikes do not count
        let previous = first.body.hikeId;
        for (const status of ['returned', 'cancelled']) {
            db.prepare('UPDATE hikes SET status = ? WHERE hike_id = ?').run(status, previous);
            const again = await createHike(cookies.anna, validPayload());
            expect(again.status).toBe(201);
            previous = again.body.hikeId;
        }
    });
});

describe('PUT `/api/hikes/:hikeId/party`', () => {
    const updateParty = (cookie, hikeId, party) => request('PUT', `/api/hikes/${hikeId}/party`, cookie, party);
    const partyOf = (hikeId) => ({
        partySize: db.prepare('SELECT party_size AS n FROM hikes WHERE hike_id = ?').get(hikeId).n,
        members: db.prepare('SELECT name, phone FROM hike_members WHERE hike_id = ? ORDER BY position').all(hikeId),
    });

    it('changes the party until the hike starts, with the rules of the registration', async () => {
        const { body: { hikeId } } = await createHike(cookies.anna, validPayload());

        const changed = await updateParty(cookies.anna, hikeId, {
            partySize: 3,
            members: [{ name: ' Giulia ', phone: ' 3334445556 ' }, { name: 'Luca' }],
        });
        const members = [{ name: 'Giulia', phone: '3334445556' }, { name: 'Luca', phone: null }];
        expect(changed).toMatchObject({ status: 200, body: { hikeId, partySize: 3, members, passages: validPayload().passages } });
        expect(partyOf(hikeId)).toEqual({ partySize: 3, members });

        // without party data: the hiker alone, as in the registration
        const alone = await updateParty(cookies.anna, hikeId, {});
        expect(alone).toMatchObject({ status: 200, body: { partySize: 1, members: [] } });
        expect(partyOf(hikeId)).toEqual({ partySize: 1, members: [] });
    });

    it('rejects anonymous users, other roles, invalid requests, hikes of others, started and cancelled hikes, without changes', async () => {
        const { body: { hikeId } } = await createHike(cookies.anna, validPayload());
        const party = partyOf(hikeId);
        // hikes that cannot be registered through the API: already started and cancelled
        const insert = db.prepare(`
            INSERT INTO hikes (user_id, destination, route, scheduled_departure, expected_arrival, party_size, status)
            VALUES (?, 'Monte Viso', 'Via the Chiaretto lake', ?, ?, 1, ?)
        `);
        const [started, cancelled] = [['scheduled', -1], ['cancelled', 50]].map(([status, hours]) =>
            Number(insert.run(userIdOf(ANNA), new Date(Date.now() + hours * HOUR).toISOString(), at(70, 0), status).lastInsertRowid));

        const cases = [
            ['anonymous', null, hikeId, {}, 401, 'UNAUTHORIZED'],
            ['employee', cookies.carl, hikeId, {}, 403, 'FORBIDDEN'],
            ['warden', cookies.julia, hikeId, {}, 403, 'FORBIDDEN'],
            ['hikeId is not a number', cookies.anna, 'abc', {}, 400, 'INVALID_INPUT'],
            ['body is not an object', cookies.anna, hikeId, [], 400, 'INVALID_INPUT'],
            ['partySize is zero', cookies.anna, hikeId, { partySize: 0 }, 400, 'INVALID_INPUT'],
            ["a member's name is empty", cookies.anna, hikeId, { partySize: 2, members: [{ name: '' }] }, 400, 'INVALID_INPUT'],
            ['more members than the rest of the party', cookies.anna, hikeId, { partySize: 2, members: [{ name: 'A' }, { name: 'B' }] }, 400, 'PARTY_SIZE_MISMATCH'],
            ['hike of another hiker', cookies.bruno, hikeId, {}, 404, 'HIKE_NOT_FOUND'],
            ['hike already started', cookies.anna, started, {}, 409, 'HIKE_ALREADY_STARTED'],
            ['hike cancelled', cookies.anna, cancelled, {}, 409, 'HIKE_ALREADY_CONFIRMED'],
        ];

        // all refused before any change, so they can run together
        const results = await Promise.all(cases.map(([, cookie, id, body]) => updateParty(cookie, id, body)));

        cases.forEach(([label, , , , status, error], i) => {
            expect({ label, ...results[i] }).toEqual({ label, status, body: { error } });
        });
        expect(partyOf(hikeId)).toEqual(party);
    });
});
