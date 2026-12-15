import { execFileSync, spawn } from 'node:child_process';
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
const PORT = 3002;
const BASE_URL = `http://localhost:${PORT}`;
const ANNA = 'anna@mountainhut.test';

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
  members: [{ name: 'Marco', phone: '1112223334' }],
  partySize: 2,
  passages: ['Pian del Re'],
});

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

describe('Party Size and Party Details e2e', () => {
  it('defaults partySize to 1 and members to [] when omitted', async () => {
    const cookie = await loginAs(ANNA);
    const { partySize: _p, members: _m, ...payload } = validPayload();

    const res = await request('POST', '/api/hikes', cookie, payload);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ partySize: 1, members: [] });
  });

  it('creates and persists partial and full member lists with optional phone numbers', async () => {
    const cookie = await loginAs(ANNA);
    const payload = {
      ...validPayload(),
      partySize: 4,
      members: [
        { name: 'Marco', phone: '1112223334' },
        { name: 'Luca' }, // phone omitted -> null
      ],
    };

    const res = await request('POST', '/api/hikes', cookie, payload);
    expect(res.status).toBe(201);
    expect(res.body.members).toEqual([
      { name: 'Marco', phone: '1112223334' },
      { name: 'Luca', phone: null },
    ]);

    const stored = db
      .prepare('SELECT name, phone FROM hike_members WHERE hike_id = ? ORDER BY position')
      .all(res.body.hikeId);
    expect(stored).toEqual([
      { name: 'Marco', phone: '1112223334' },
      { name: 'Luca', phone: null },
    ]);
  });

  it.each([
    ['invalid partySize', { partySize: 0 }, 'INVALID_INPUT'],
    ['non-integer partySize', { partySize: 2.5 }, 'INVALID_INPUT'],
    ['members not an array', { members: 'aaa' }, 'INVALID_INPUT'],
    ['member with empty name', { members: [{ name: '' }] }, 'INVALID_INPUT'],
    ['member with invalid phone', { members: [{ name: 'Anna', phone: '' }] }, 'INVALID_INPUT'],
    [
      'members count > partySize - 1',
      { partySize: 2, members: [{ name: 'A' }, { name: 'B' }] },
      'PARTY_SIZE_MISMATCH',
    ],
    [
      'partySize omitted with members provided',
      (() => {
        const { partySize: _p, ...p } = validPayload();
        return p;
      })(),
      'PARTY_SIZE_MISMATCH',
    ],
  ])('returns 400 %s', async (_label, override, error) => {
    const cookie = await loginAs(ANNA);
    const base = override.destination ? override : { ...validPayload(), ...override };

    const res = await request('POST', '/api/hikes', cookie, base);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error });
  });
});
