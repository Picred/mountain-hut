import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
const PORT = 3105;
const BASE_URL = `http://localhost:${PORT}`;

const JULIA = 'warden@mountainhut.test';
const CARL = 'employee@mountainhut.test';
const ANNA = 'anna@mountainhut.test';
const BRUNO = 'bruno@mountainhut.test';
const CATERINA = 's336160@studenti.polito.it';

let tmpDir, db, server, seed;

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const TODAY = new Date();
TODAY.setUTCHours(0, 0, 0, 0);
const at = (daysFromNow, hour) =>
  new Date(TODAY.getTime() + daysFromNow * DAY + hour * HOUR).toISOString();

const validPayload = () => ({
  destination: 'Monte Viso',
  route: 'Pian del Re - Colle delle Traversette - Monte Viso',
  scheduledDeparture: at(30, 8),
  expectedArrival: at(30, 17),
  partySize: 3,
  passages: ['Pian del Re', 'Colle delle Traversette', 'Rifugio Quintino Sella'],
});

const userIdOf = (email) =>
  db.prepare('SELECT user_id FROM users WHERE email = ?').get(email).user_id;
const countHikes = () => db.prepare('SELECT COUNT(*) AS n FROM hikes').get().n;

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

beforeAll(async () => {
  tmpDir = mkdtempSync(path.join(tmpdir(), 'mountain-hut-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  execFileSync('node', ['db/init-db.js'], {
    cwd: BACKEND_DIR,
    env: { ...process.env, DB_PATH: dbPath },
  });
  db = new DatabaseSync(dbPath);
  seed = db.prepare('SELECT COALESCE(MAX(hike_id), 0) AS hikeId FROM hikes').get();
  server = await startServer(dbPath);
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

describe('POST /api/hikes', () => {
  it('creates and persists a hike with ordered passages, normalizing dates and ignoring spoofed fields', async () => {
    const cookie = await loginAs(ANNA);
    const day = at(30, 0).slice(0, 10);
    const payload = {
      ...validPayload(),
      scheduledDeparture: `${day}T10:00:00+02:00`,
      expectedArrival: `${day}T19:00:00+02:00`,
      passages: ['Zeta', 'Alfa', 'Zeta'],
      userId: userIdOf(BRUNO),
      status: 'returned',
    };

    const res = await request('POST', '/api/hikes', cookie, payload);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      hikeId: expect.any(Number),
      userId: userIdOf(ANNA),
      scheduledDeparture: at(30, 8),
      expectedArrival: at(30, 17),
      passages: ['Zeta', 'Alfa', 'Zeta'],
      members: [],
      status: 'scheduled',
    });

    const stored = db
      .prepare('SELECT name FROM hike_passages WHERE hike_id = ? ORDER BY position')
      .all(res.body.hikeId);
    expect(stored.map((p) => p.name)).toEqual(['Zeta', 'Alfa', 'Zeta']);
  });

  it('defaults passages to [] when omitted', async () => {
    const cookie = await loginAs(ANNA);
    const { passages: _omitted, ...payload } = validPayload();
    const res = await request('POST', '/api/hikes', cookie, payload);

    expect(res.status).toBe(201);
    expect(res.body.passages).toEqual([]);
  });

  it.each([
    [
      'missing required field',
      (() => {
        const p = validPayload();
        delete p.destination;
        return p;
      })(),
      'INVALID_INPUT',
    ],
    ['empty destination', { ...validPayload(), destination: '' }, 'INVALID_INPUT'],
    ['invalid passages', { ...validPayload(), passages: ['ok', ''] }, 'INVALID_INPUT'],
    [
      'invalid date format',
      { ...validPayload(), scheduledDeparture: '2030-02-30T08:00:00Z' },
      'INVALID_DATE',
    ],
    [
      'date without timezone',
      { ...validPayload(), expectedArrival: `${at(30, 0).slice(0, 10)}T17:00:00` },
      'INVALID_DATE',
    ],
    [
      'departure in the past',
      { ...validPayload(), scheduledDeparture: at(-1, 8), expectedArrival: at(30, 17) },
      'DEPARTURE_IN_THE_PAST',
    ],
    [
      'arrival <= departure',
      { ...validPayload(), scheduledDeparture: at(30, 17), expectedArrival: at(30, 8) },
      'INVALID_TIME_RANGE',
    ],
  ])('returns 400 %s without persisting anything', async (_label, body, error) => {
    const cookie = await loginAs(ANNA);
    const hikesBefore = countHikes();

    const res = await request('POST', '/api/hikes', cookie, body);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error });
    expect(countHikes()).toBe(hikesBefore);
  });

  it('enforces authentication (401) and requires hiker details for staff (400)', async () => {
    const invalidBody = { ...validPayload(), partySize: -1 };
    expect((await request('POST', '/api/hikes', null, invalidBody)).status).toBe(401);

    for (const staffEmail of [CARL, JULIA]) {
      const cookie = await loginAs(staffEmail);
      const res = await request('POST', '/api/hikes', cookie, validPayload());
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'INVALID_INPUT' });
    }
  });

  it('enforces time conflicts per hiker (409) while allowing adjacent intervals, other hikers, and non-scheduled hikes', async () => {
    const cookieAnna = await loginAs(ANNA);
    const cookieBruno = await loginAs(BRUNO);
    const cookieCaterina = await loginAs(CATERINA);

    const first = await request('POST', '/api/hikes', cookieAnna, validPayload()); // day 30, 08-17
    expect(first.status).toBe(201);

    // Partial overlap & seed hike overlap -> 409
    expect(
      (
        await request('POST', '/api/hikes', cookieAnna, {
          ...validPayload(),
          scheduledDeparture: at(30, 12),
          expectedArrival: at(30, 20),
        })
      ).status,
    ).toBe(409);

    expect(
      (
        await request('POST', '/api/hikes', cookieAnna, {
          ...validPayload(),
          scheduledDeparture: at(1, 10),
          expectedArrival: at(1, 12),
        })
      ).status,
    ).toBe(409);

    // Adjacent interval & different hiker -> 201
    expect(
      (
        await request('POST', '/api/hikes', cookieAnna, {
          ...validPayload(),
          scheduledDeparture: at(30, 17),
          expectedArrival: at(30, 20),
        })
      ).status,
    ).toBe(201);

    expect((await request('POST', '/api/hikes', cookieBruno, validPayload())).status).toBe(201);

    // Cancelled seed hike (Caterina day 3, 08-14) does not block -> 201
    expect(
      (
        await request('POST', '/api/hikes', cookieCaterina, {
          ...validPayload(),
          scheduledDeparture: at(3, 9),
          expectedArrival: at(3, 12),
        })
      ).status,
    ).toBe(201);
  });
});

describe('GET /api/hikes/templates', () => {
  it('requires authentication (401) and allows hikers and staff to access templates (200)', async () => {
    expect((await request('GET', '/api/hikes/templates', null)).status).toBe(401);

    for (const email of [ANNA, CARL, JULIA]) {
      const cookie = await loginAs(email);
      const res = await request('GET', '/api/hikes/templates', cookie);
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
    }
  });

  it('returns predefined hike templates ordered by name with ordered passages (including empty passages)', async () => {
    const cookie = await loginAs(ANNA);

    // Inseriamo un template senza passaggi per verificare il fallback `passages: []`
    const { lastInsertRowid } = db
      .prepare('INSERT INTO hike_templates (name, destination, route) VALUES (?, ?, ?)')
      .run('AAA Easy Walk', 'Valley Floor', 'Flat loop trail');
    const emptyTemplateId = Number(lastInsertRowid);

    try {
      const res = await request('GET', '/api/hikes/templates', cookie);
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThanOrEqual(1);

      // Verifica ordinamento alfabetico case-insensitive
      for (let i = 1; i < res.body.length; i += 1) {
        expect(
          res.body[i - 1].name.localeCompare(res.body[i].name, undefined, { sensitivity: 'base' }),
        ).toBeLessThanOrEqual(0);
      }

      const emptyTemplate = res.body.find((t) => t.templateId === emptyTemplateId);
      expect(emptyTemplate).toEqual({
        templateId: emptyTemplateId,
        name: 'AAA Easy Walk',
        destination: 'Valley Floor',
        route: 'Flat loop trail',
        passages: [],
      });

      // Verifica che un template con passaggi possa essere usato per creare una hike
      const withPassages = res.body.find((t) => t.passages.length > 0);
      if (withPassages) {
        const createRes = await request('POST', '/api/hikes', cookie, {
          destination: withPassages.destination,
          route: withPassages.route,
          passages: withPassages.passages,
          scheduledDeparture: at(40, 8),
          expectedArrival: at(40, 16),
          partySize: 2,
        });
        expect(createRes.status).toBe(201);
        expect(createRes.body.passages).toEqual(withPassages.passages);
      }
    } finally {
      db.prepare('DELETE FROM hike_templates WHERE template_id = ?').run(emptyTemplateId);
    }
  });
});
