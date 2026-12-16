import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');

const ANNA = 'anna@mountainhut.test';
const BRUNO = 'bruno@mountainhut.test';
const JULIA = 'warden@mountainhut.test';
const EDWARD = 'edward@mountainhut.test';
const CARL = 'employee@mountainhut.test';

let tmpDir;
let db;
let server;
let seed;
let baseUrl;
const cookies = {};

// a free port, so that this file does not clash with the other test files running in parallel
const getFreePort = () =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

// `mail` sets the SMTP variables. Empty by default: the emails are printed in the log of the backend
// (and never sent, even if a .env file with real credentials exists). The log is in `proc.output`.
function startServer(dbPath, port, mail = { MAIL_USER: '', MAIL_PASS: '' }) {
  return new Promise((resolve, reject) => {
    const proc = spawn('node', ['index.js'], {
      cwd: BACKEND_DIR,
      env: { ...process.env, ...mail, DB_PATH: dbPath, PORT: String(port) },
    });
    proc.output = '';
    let started = false;
    proc.stdout.on('data', (chunk) => {
      proc.output += chunk.toString();
      if (chunk.toString().includes('backend running')) {
        started = true;
        resolve(proc);
      }
    });
    proc.stderr.on('data', (chunk) => {
      proc.output += chunk.toString();
    });
    proc.once('exit', (code) => {
      if (!started) reject(new Error(`backend exited with code ${code}`));
    });
  });
}

async function loginAs(email, base = baseUrl) {
  const res = await fetch(`${base}/api/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'password' }),
  });
  expect(res.status).toBe(201);
  return res.headers.getSetCookie()[0].split(';')[0];
}

async function request(method, url, cookie, body, base = baseUrl) {
  const res = await fetch(`${base}${url}`, {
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
const NEXT_YEAR = TODAY.getUTCFullYear() + 1;

/** ISO string (UTC) for `daysFromNow` days and `hour` hours after today's 00:00 UTC. */
const at = (daysFromNow, hour) =>
  new Date(TODAY.getTime() + daysFromNow * DAY + hour * HOUR).toISOString();

/** ISO string (UTC) for `hours` hours from now. */
const fromNow = (hours) => new Date(Date.now() + hours * HOUR).toISOString();

const userIdOf = (email) =>
  db.prepare('SELECT user_id FROM users WHERE email = ?').get(email).user_id;

// The hikes are saved directly in the database: creating them is tested with POST /api/hikes,
// and the API cannot register hikes that have already started.
const insertHike = ({
  email = ANNA,
  departure = at(30, 8),
  arrival = at(30, 17),
  status = 'scheduled',
  passages = ['Pian del Re', 'Colle delle Traversette'],
  lateEmailSentAt = null,
} = {}) => {
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO hikes
         (user_id, destination, route, scheduled_departure, expected_arrival, party_size, status, late_email_sent_at)
       VALUES (?, 'Monte Viso', 'Via the Chiaretto lake', ?, ?, 1, ?, ?)`,
    )
    .run(userIdOf(email), departure, arrival, status, lateEmailSentAt);
  const hikeId = Number(lastInsertRowid);
  passages.forEach((name, index) =>
    db
      .prepare('INSERT INTO hike_passages (hike_id, position, name) VALUES (?, ?, ?)')
      .run(hikeId, index + 1, name),
  );
  return hikeId;
};

const insertAlert = (hikeId, alertNumber = 1) =>
  db
    .prepare(
      'INSERT INTO hike_alerts (hike_id, alert_number, created_at, email_sent_at) VALUES (?, ?, ?, ?)',
    )
    .run(hikeId, alertNumber, fromNow(-1), fromNow(-1));

const hikeOf = (hikeId) => {
  const row = db
    .prepare(
      `SELECT destination, route, scheduled_departure AS scheduledDeparture,
              expected_arrival AS expectedArrival, status, late_email_sent_at AS lateEmailSentAt
       FROM hikes WHERE hike_id = ?`,
    )
    .get(hikeId);
  const passages = db
    .prepare('SELECT name FROM hike_passages WHERE hike_id = ? ORDER BY position')
    .all(hikeId)
    .map((passage) => passage.name);
  return { ...row, passages };
};

const alertCount = (hikeId, alertNumber) =>
  db
    .prepare(
      `SELECT COUNT(*) AS n FROM hike_alerts
       WHERE hike_id = ? AND (? IS NULL OR alert_number = ?)`,
    )
    .get(hikeId, alertNumber ?? null, alertNumber ?? null).n;

// Everything the endpoint could change, to check that a refused request changes nothing
const snapshot = () => ({
  hikes: db.prepare('SELECT * FROM hikes ORDER BY hike_id').all(),
  passages: db.prepare('SELECT * FROM hike_passages ORDER BY hike_id, position').all(),
  alerts: db.prepare('SELECT * FROM hike_alerts ORDER BY hike_id, alert_number').all(),
});

const patchHike = (cookie, hikeId, body) => request('PATCH', `/api/hikes/${hikeId}`, cookie, body);

const idsOf = (list) => list.body.map((hike) => hike.hikeId);

beforeAll(async () => {
  tmpDir = mkdtempSync(path.join(tmpdir(), 'mountain-hut-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  execFileSync('node', ['db/init-db.js'], {
    cwd: BACKEND_DIR,
    env: { ...process.env, DB_PATH: dbPath },
  });

  db = new DatabaseSync(dbPath);
  // waits for the writes of the backend instead of failing with "database is locked"
  db.exec('PRAGMA busy_timeout = 5000');
  seed = db.prepare('SELECT COALESCE(MAX(hike_id), 0) AS hikeId FROM hikes').get();

  const port = await getFreePort();
  baseUrl = `http://localhost:${port}`;
  server = await startServer(dbPath, port);

  // logged in once for the whole file: every login hashes the password (scrypt), which is slow
  [cookies.anna, cookies.bruno, cookies.edward, cookies.carl, cookies.julia] = await Promise.all(
    [ANNA, BRUNO, EDWARD, CARL, JULIA].map((email) => loginAs(email)),
  );
}, 20000);

afterEach(() => {
  db.prepare('DELETE FROM hike_alerts WHERE hike_id > ?').run(seed.hikeId);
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

describe('PATCH `/api/hikes/:hikeId`', () => {
  it('rejects anonymous users (before validating the body) and other roles, without changes', async () => {
    const hikeId = insertHike();
    const before = snapshot();

    const [anonymous, anonymousInvalid, employee, warden] = await Promise.all([
      patchHike(null, hikeId, { route: 'Normal route' }),
      patchHike(null, hikeId, {}),
      patchHike(cookies.carl, hikeId, { route: 'Normal route' }),
      patchHike(cookies.julia, hikeId, { route: 'Normal route' }),
    ]);

    expect(anonymous).toMatchObject({ status: 401, body: { error: 'UNAUTHORIZED' } });
    expect(anonymousInvalid).toMatchObject({ status: 401, body: { error: 'UNAUTHORIZED' } });
    expect(employee).toMatchObject({ status: 403, body: { error: 'FORBIDDEN' } });
    expect(warden).toMatchObject({ status: 403, body: { error: 'FORBIDDEN' } });
    expect(snapshot()).toEqual(before);
  });

  it('rejects invalid bodies and ids, without changes', async () => {
    const hikeId = insertHike();
    const before = snapshot();
    const day = at(30, 0).slice(0, 10);
    const invalid = [
      ['body is empty', {}, 'INVALID_INPUT'],
      ['only null fields', { destination: null, route: null, passages: null }, 'INVALID_INPUT'],
      ['only fields that are not changeable', { partySize: 3 }, 'INVALID_INPUT'],
      ['destination is a number', { destination: 1 }, 'INVALID_INPUT'],
      ['destination is empty', { destination: '' }, 'INVALID_INPUT'],
      ['destination is blank', { destination: '   ' }, 'INVALID_INPUT'],
      ['route is a number', { route: 1 }, 'INVALID_INPUT'],
      ['route is empty', { route: '' }, 'INVALID_INPUT'],
      ['passages is a number', { passages: 1 }, 'INVALID_INPUT'],
      ['passages is a string', { passages: 'aaa' }, 'INVALID_INPUT'],
      ['passages contains an empty string', { passages: ['ok', ''] }, 'INVALID_INPUT'],
      ['passages contains a number', { passages: [1] }, 'INVALID_INPUT'],
      ['scheduledDeparture is a number', { scheduledDeparture: 1 }, 'INVALID_INPUT'],
      ['scheduledDeparture is empty', { scheduledDeparture: '' }, 'INVALID_INPUT'],
      ['expectedArrival is a number', { expectedArrival: 1 }, 'INVALID_INPUT'],
      ['expectedArrival is empty', { expectedArrival: '' }, 'INVALID_INPUT'],
      ['scheduledDeparture is not a date', { scheduledDeparture: 'aaa' }, 'INVALID_DATE'],
      ['expectedArrival is not a date', { expectedArrival: 'aaa' }, 'INVALID_DATE'],
      [
        'scheduledDeparture has no timezone',
        { scheduledDeparture: `${day}T08:00:00` },
        'INVALID_DATE',
      ],
      ['expectedArrival has no timezone', { expectedArrival: `${day}T17:00:00` }, 'INVALID_DATE'],
      ['expectedArrival is date only', { expectedArrival: day }, 'INVALID_DATE'],
      [
        'expectedArrival is a day that does not exist',
        { expectedArrival: `${NEXT_YEAR}-02-30T17:00:00Z` },
        'INVALID_DATE',
      ],
      [
        'arrival before departure',
        { scheduledDeparture: at(30, 17), expectedArrival: at(30, 8) },
        'INVALID_TIME_RANGE',
      ],
      [
        'arrival equal to departure',
        { scheduledDeparture: at(30, 8), expectedArrival: at(30, 8) },
        'INVALID_TIME_RANGE',
      ],
      ['arrival in the past', { expectedArrival: at(-30, 17) }, 'ARRIVAL_IN_THE_PAST'],
    ];

    // none of them changes the database, so they can all run together
    const [notAnObject, ...results] = await Promise.all([
      patchHike(cookies.anna, hikeId, [{ route: 'Normal route' }]),
      ...invalid.map(([, body]) => patchHike(cookies.anna, hikeId, body)),
    ]);
    const badIds = await Promise.all(
      ['abc', '0'].map((id) => patchHike(cookies.anna, id, { route: 'Normal route' })),
    );

    expect(notAnObject).toMatchObject({ status: 400, body: { error: 'INVALID_INPUT' } });
    invalid.forEach(([label, , error], i) => {
      expect({ label, ...results[i] }).toEqual({ label, status: 400, body: { error } });
    });
    badIds.forEach((result) =>
      expect(result).toEqual({ status: 400, body: { error: 'INVALID_INPUT' } }),
    );
    expect(snapshot()).toEqual(before);
  });

  it('rejects hikes that do not exist, belong to another hiker or are already completed, without changes', async () => {
    const ofBruno = insertHike({ email: BRUNO });
    const returned = insertHike({ status: 'returned', departure: at(20, 8), arrival: at(20, 17) });
    const cancelled = insertHike({
      status: 'cancelled',
      departure: at(21, 8),
      arrival: at(21, 17),
    });
    const before = snapshot();
    const body = { route: 'Normal route' };

    const [missing, notYours, ofReturned, ofCancelled, invalidFirst] = await Promise.all([
      patchHike(cookies.anna, 999999, body),
      patchHike(cookies.anna, ofBruno, body),
      patchHike(cookies.anna, returned, body),
      patchHike(cookies.anna, cancelled, body),
      // the body is validated before looking for the hike
      patchHike(cookies.anna, 999999, {}),
    ]);

    expect(missing).toEqual({ status: 404, body: { error: 'HIKE_NOT_FOUND' } });
    expect(notYours).toEqual({ status: 404, body: { error: 'HIKE_NOT_FOUND' } });
    expect(ofReturned).toEqual({ status: 409, body: { error: 'HIKE_ALREADY_CONFIRMED' } });
    expect(ofCancelled).toEqual({ status: 409, body: { error: 'HIKE_ALREADY_CONFIRMED' } });
    expect(invalidFirst).toEqual({ status: 400, body: { error: 'INVALID_INPUT' } });
    expect(snapshot()).toEqual(before);
  });

  it('rejects the times that do not fit the hike, its start or the other hikes of the hiker, without changes', async () => {
    const future = insertHike({ departure: at(30, 8), arrival: at(30, 17) });
    const started = insertHike({
      departure: fromNow(-2),
      arrival: fromNow(5),
    });
    // another scheduled hike, and the hikes to move onto it
    insertHike({ departure: at(31, 8), arrival: at(31, 17) });
    const toMove = insertHike({ departure: at(32, 8), arrival: at(32, 17) });
    const early = insertHike({ departure: at(33, 8), arrival: at(33, 12) });
    const late = insertHike({ departure: at(33, 14), arrival: at(33, 17) });
    const before = snapshot();

    const overlaps = [
      ['same interval', 8, 17],
      ['partial overlap', 12, 20],
      ['contained', 10, 12],
      ['containing', 6, 20],
    ];
    const cases = [
      [
        'departure in the past',
        future,
        { scheduledDeparture: at(-30, 8) },
        400,
        'DEPARTURE_IN_THE_PAST',
      ],
      [
        'arrival before the saved departure',
        future,
        { expectedArrival: at(30, 6) },
        400,
        'INVALID_TIME_RANGE',
      ],
      [
        'arrival equal to the saved departure',
        future,
        { expectedArrival: at(30, 8) },
        400,
        'INVALID_TIME_RANGE',
      ],
      [
        'departure after the saved arrival',
        future,
        { scheduledDeparture: at(30, 18) },
        400,
        'INVALID_TIME_RANGE',
      ],
      [
        'departure changed after the hike has started (future time)',
        started,
        { scheduledDeparture: fromNow(3) },
        409,
        'HIKE_ALREADY_STARTED',
      ],
      [
        'departure changed after the hike has started (past time)',
        started,
        { scheduledDeparture: fromNow(-1) },
        409,
        'HIKE_ALREADY_STARTED',
      ],
      [
        'arrival in the past, also after the hike has started',
        started,
        { expectedArrival: fromNow(-1) },
        400,
        'ARRIVAL_IN_THE_PAST',
      ],
      ...overlaps.map(([label, from, to]) => [
        `${label} with another scheduled hike`,
        toMove,
        { scheduledDeparture: at(31, from), expectedArrival: at(31, to) },
        409,
        'HIKE_TIME_CONFLICT',
      ]),
      [
        'arrival moved onto another hike',
        early,
        { expectedArrival: at(33, 15) },
        409,
        'HIKE_TIME_CONFLICT',
      ],
      [
        'departure moved onto another hike',
        late,
        { scheduledDeparture: at(33, 11) },
        409,
        'HIKE_TIME_CONFLICT',
      ],
    ];

    // all refused, so the order does not matter
    const results = await Promise.all(
      cases.map(([, hikeId, body]) => patchHike(cookies.anna, hikeId, body)),
    );

    cases.forEach(([label, , , status, error], i) => {
      expect({ label, ...results[i] }).toEqual({ label, status, body: { error } });
    });
    expect(snapshot()).toEqual(before);
  });

  it('changes only the fields given, returns the updated hike and saves it', async () => {
    const day = (n) => at(n, 0).slice(0, 10);
    // every hike on its own day, so they do not overlap
    const cases = [
      ['the route', 40, { route: ' Normal route ' }, { route: 'Normal route' }],
      [
        'destination, route and passages, trimmed and in their order',
        41,
        { destination: ' Monte Rosa', route: 'Ridge ', passages: [' Zeta', 'Alfa ', 'Mela'] },
        { destination: 'Monte Rosa', route: 'Ridge', passages: ['Zeta', 'Alfa', 'Mela'] },
      ],
      ['no passages', 42, { passages: [] }, { passages: [] }],
      [
        'null fields, that are left as they are',
        43,
        {
          route: 'Ridge',
          destination: null,
          passages: null,
          scheduledDeparture: null,
          expectedArrival: null,
        },
        { route: 'Ridge' },
      ],
      ['the arrival only', 44, { expectedArrival: at(44, 19) }, { expectedArrival: at(44, 19) }],
      [
        'the departure only',
        45,
        { scheduledDeparture: at(45, 6) },
        { scheduledDeparture: at(45, 6) },
      ],
      [
        'both times in another timezone, saved in UTC',
        46,
        {
          scheduledDeparture: `${day(46)}T10:00:00+02:00`,
          expectedArrival: `${day(46)}T21:00:00+02:00`,
        },
        { scheduledDeparture: at(46, 8), expectedArrival: at(46, 19) },
      ],
    ];
    const hikes = cases.map(([, n]) => insertHike({ departure: at(n, 8), arrival: at(n, 17) }));

    // updates are transactions: the backend runs them one at a time
    const results = await Promise.all(
      cases.map(([, , body], i) => patchHike(cookies.anna, hikes[i], body)),
    );
    const list = await request('GET', '/api/hikes', cookies.anna);

    cases.forEach(([label, n, , override], i) => {
      const expected = {
        destination: 'Monte Viso',
        route: 'Via the Chiaretto lake',
        scheduledDeparture: at(n, 8),
        expectedArrival: at(n, 17),
        passages: ['Pian del Re', 'Colle delle Traversette'],
        ...override,
      };
      expect({ label, ...results[i] }).toMatchObject({
        label,
        status: 200,
        body: { hikeId: hikes[i], status: 'scheduled', ...expected },
      });
      expect({ label, ...hikeOf(hikes[i]) }).toMatchObject({ label, ...expected });
      // the same hike is returned by the list of the hiker
      expect(list.body.find((hike) => hike.hikeId === hikes[i])).toMatchObject(expected);
    });
  });

  it('accepts times that touch other hikes without overlapping them', async () => {
    // [label, hikes that are not changed, the hike that is changed, the change]
    const cases = [
      [
        'adjacent to another scheduled hike',
        [{ departure: at(60, 8), arrival: at(60, 17) }],
        { departure: at(60, 19), arrival: at(60, 22) },
        { scheduledDeparture: at(60, 17) },
      ],
      [
        'over returned and cancelled hikes',
        [
          { status: 'returned', departure: at(61, 8), arrival: at(61, 17) },
          { status: 'cancelled', departure: at(61, 9), arrival: at(61, 18) },
        ],
        { departure: at(61, 20), arrival: at(61, 22) },
        { scheduledDeparture: at(61, 7), expectedArrival: at(61, 19) },
      ],
      [
        'over a hike of another hiker',
        [{ email: BRUNO, departure: at(62, 8), arrival: at(62, 17) }],
        { departure: at(62, 19), arrival: at(62, 22) },
        { scheduledDeparture: at(62, 10) },
      ],
      [
        'over its own previous times',
        [],
        { departure: at(63, 8), arrival: at(63, 17) },
        { scheduledDeparture: at(63, 9), expectedArrival: at(63, 18) },
      ],
    ];
    const hikes = cases.map(([, others, own]) => {
      others.forEach((other) => insertHike(other));
      return insertHike(own);
    });

    const results = await Promise.all(
      cases.map(([, , , change], i) => patchHike(cookies.anna, hikes[i], change)),
    );

    cases.forEach(([label, , own, change], i) => {
      const expected = {
        scheduledDeparture: change.scheduledDeparture ?? own.departure,
        expectedArrival: change.expectedArrival ?? own.arrival,
      };
      expect({ label, ...results[i] }).toMatchObject({ label, status: 200, body: expected });
      expect({ label, ...hikeOf(hikes[i]) }).toMatchObject({ label, ...expected });
    });
  });

  // Bruno's hikes: the times are relative to now, and the hike of Anna in the demo data starts tomorrow
  it('changes a hike that has already started, except its departure', async () => {
    const departure = fromNow(-2);
    const started = insertHike({ email: BRUNO, departure, arrival: fromNow(5) });
    // overdue: its expected arrival has passed
    const overdueDeparture = fromNow(-10);
    const overdueArrival = fromNow(-3);
    const overdue = insertHike({
      email: BRUNO,
      departure: overdueDeparture,
      arrival: overdueArrival,
    });
    const newArrival = fromNow(8);

    const results = [
      // the departure it already has can be sent again
      await patchHike(cookies.bruno, started, {
        route: 'Normal route',
        scheduledDeparture: departure,
        expectedArrival: newArrival,
      }),
      // the past arrival is left as it is when only other fields change
      await patchHike(cookies.bruno, overdue, { route: 'Normal route', passages: ['Col'] }),
    ];

    expect(results[0]).toMatchObject({
      status: 200,
      body: { route: 'Normal route', scheduledDeparture: departure, expectedArrival: newArrival },
    });
    expect(hikeOf(started)).toMatchObject({
      route: 'Normal route',
      scheduledDeparture: departure,
      expectedArrival: newArrival,
    });
    expect(results[1]).toMatchObject({
      status: 200,
      body: {
        route: 'Normal route',
        passages: ['Col'],
        scheduledDeparture: overdueDeparture,
        expectedArrival: overdueArrival,
      },
    });
    expect(hikeOf(overdue)).toMatchObject({
      route: 'Normal route',
      passages: ['Col'],
      expectedArrival: overdueArrival,
    });
  });

  it('with a new return time, an overdue hiker is no longer late nor missing and the notices restart', async () => {
    const hikeId = insertHike({
      email: BRUNO,
      departure: fromNow(-10),
      arrival: fromNow(-3),
      lateEmailSentAt: fromNow(-2),
    });
    insertAlert(hikeId, 1);
    insertAlert(hikeId, 2);

    const [missingBefore, lateBefore] = await Promise.all([
      request('GET', '/api/hikes/missing', cookies.carl),
      request('GET', '/api/hikes/late', cookies.bruno),
    ]);
    expect(idsOf(missingBefore)).toContain(hikeId);
    expect(idsOf(lateBefore)).toContain(hikeId);

    const newArrival = fromNow(4);
    const changed = await patchHike(cookies.bruno, hikeId, { expectedArrival: newArrival });
    expect(changed).toMatchObject({ status: 200, body: { hikeId, expectedArrival: newArrival } });

    // the alerts are removed and the late email can be sent again
    expect(alertCount(hikeId)).toBe(0);
    expect(hikeOf(hikeId).lateEmailSentAt).toBeNull();

    // the hike leaves the lists at once
    const [missingAfter, lateAfter] = await Promise.all([
      request('GET', '/api/hikes/missing', cookies.carl),
      request('GET', '/api/hikes/late', cookies.bruno),
    ]);
    expect(idsOf(missingAfter)).not.toContain(hikeId);
    expect(idsOf(lateAfter)).not.toContain(hikeId);
  });

  it('without a new return time, the notices of an overdue hiker are not touched', async () => {
    const lateEmailSentAt = fromNow(-2);
    const hikeId = insertHike({
      email: BRUNO,
      departure: fromNow(-10),
      arrival: fromNow(-3),
      lateEmailSentAt,
    });
    insertAlert(hikeId, 1);

    const changed = await patchHike(cookies.bruno, hikeId, {
      destination: 'Monte Rosa',
      route: 'Normal route',
      passages: ['Col'],
    });
    expect(changed.status).toBe(200);

    expect(alertCount(hikeId, 1)).toBe(1);
    expect(hikeOf(hikeId).lateEmailSentAt).toBe(lateEmailSentAt);

    const [missing, late] = await Promise.all([
      request('GET', '/api/hikes/missing', cookies.carl),
      request('GET', '/api/hikes/late', cookies.bruno),
    ]);
    expect(idsOf(missing)).toContain(hikeId);
    expect(idsOf(late)).toContain(hikeId);
  });

  describe('email to the wardens', () => {
    // an overdue hike (late, and missing if it has an alert), with the times relative to now
    const insertOverdueHike = (email, { alert = false } = {}) => {
      const hikeId = insertHike({ email, departure: fromNow(-10), arrival: fromNow(-3) });
      if (alert) insertAlert(hikeId, 1);
      return hikeId;
    };

    it('is sent only when a hiker considered missing gives a new return time', async () => {
      // not missing: late, but no alert yet
      const notMissing = insertOverdueHike(ANNA);
      // missing, but the return time does not change
      const sameTime = insertOverdueHike(EDWARD, { alert: true });
      const missing = insertOverdueHike(BRUNO, { alert: true });
      const newArrival = fromNow(4);

      const results = [
        await patchHike(cookies.anna, notMissing, { expectedArrival: newArrival }),
        await patchHike(cookies.edward, sameTime, { route: 'Normal route' }),
        // the route is unique: the log of the backend is shared with the other tests
        await patchHike(cookies.bruno, missing, {
          route: 'Email test route',
          passages: ['Col'],
          expectedArrival: newArrival,
        }),
      ];
      results.forEach((result) => expect(result.status).toBe(200));

      // the emails are sent after the response: wait for the one that must arrive
      await vi.waitFor(() => expect(server.output).toContain('Route: Email test route'), {
        timeout: 5000,
      });

      // it is for the wardens and it has the new plans
      expect(server.output).toMatch(
        /To: warden@mountainhut\.test\s+Subject: [^\n]*Hiker plans updated - Bruno Ryn[\s\S]*?Route: Email test route\s[\s\S]*?Passage points: Col/,
      );
      // none for the others: they were sent before, if they were sent
      expect(server.output).not.toMatch(/Hiker plans updated - (Anna Winden|Edward Coles)/);
    });

    it('does not prevent the change if it cannot be sent', async () => {
      // a second backend on the same database, with an SMTP server that does not exist
      const port = await getFreePort();
      const unreachable = await startServer(path.join(tmpDir, 'test.sqlite'), port, {
        MAIL_USER: 'user',
        MAIL_PASS: 'pass',
        MAIL_HOST: '127.0.0.1',
        MAIL_PORT: '1',
      });

      try {
        const cookie = await loginAs(BRUNO, `http://localhost:${port}`);
        const hikeId = insertOverdueHike(BRUNO, { alert: true });
        const newArrival = fromNow(4);

        const changed = await request(
          'PATCH',
          `/api/hikes/${hikeId}`,
          cookie,
          { expectedArrival: newArrival },
          `http://localhost:${port}`,
        );

        expect(changed).toMatchObject({
          status: 200,
          body: { hikeId, expectedArrival: newArrival },
        });
        expect(hikeOf(hikeId).expectedArrival).toBe(newArrival);
        expect(alertCount(hikeId)).toBe(0);
        // the email was tried, and the failure only logged
        await vi.waitFor(
          () =>
            expect(unreachable.output).toMatch(
              new RegExp(`plans updated email of hike ${hikeId} not sent`),
            ),
          { timeout: 5000 },
        );
      } finally {
        unreachable.kill();
        await once(unreachable, 'exit');
      }
    });
  });
});
