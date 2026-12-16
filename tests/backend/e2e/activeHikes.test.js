import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
const PORT = 3106;
const BASE_URL = `http://localhost:${PORT}`;

const JULIA = 'warden@mountainhut.test';
const CARL = 'employee@mountainhut.test';
const ANNA = 'anna@mountainhut.test';
const BRUNO = 'bruno@mountainhut.test';
const OVERDUE_SEED_HIKE = 4;
const HOUR = 60 * 60 * 1000;

let tmpDir, db, server, seed;
const fromNow = (hours) => new Date(Date.now() + hours * HOUR).toISOString();
const userIdOf = (email) =>
  db.prepare('SELECT user_id FROM users WHERE email = ?').get(email).user_id;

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

async function getActiveHikes(cookie) {
  const res = await fetch(`${BASE_URL}/api/hikes/active`, {
    headers: cookie ? { Cookie: cookie } : {},
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

function insertHike({ email, departure, arrival, status = 'scheduled', passages = [] }) {
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO hikes (user_id, destination, route, scheduled_departure, expected_arrival, party_size, status)
     VALUES (?, 'Monte Viso', 'Via the Chiaretto lake', ?, ?, 2, ?)`,
    )
    .run(userIdOf(email), departure, arrival, status);
  const hikeId = Number(lastInsertRowid);
  passages.forEach((name, i) =>
    db
      .prepare('INSERT INTO hike_passages (hike_id, position, name) VALUES (?, ?, ?)')
      .run(hikeId, i + 1, name),
  );
  return hikeId;
}

beforeAll(async () => {
  tmpDir = mkdtempSync(path.join(tmpdir(), 'mountain-hut-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  execFileSync('node', ['db/init-db.js'], {
    cwd: BACKEND_DIR,
    env: { ...process.env, DB_PATH: dbPath },
  });
  db = new DatabaseSync(dbPath);
  seed = db.prepare('SELECT MAX(hike_id) AS hikeId FROM hikes').get();
  server = await startServer(dbPath);
}, 20000);

afterEach(() => {
  db.prepare('DELETE FROM hike_passages WHERE hike_id > ?').run(seed.hikeId);
  db.prepare('DELETE FROM hikes WHERE hike_id > ?').run(seed.hikeId);
  db.prepare("UPDATE hikes SET status = 'scheduled' WHERE hike_id = ?").run(OVERDUE_SEED_HIKE);
});

afterAll(async () => {
  db?.close();
  if (server) {
    server.kill();
    await once(server, 'exit');
  }
  rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5 });
});

describe('GET /api/hikes/active', () => {
  it('enforces staff-only permissions (401 unauthenticated, 403 hiker, 200 employee/warden)', async () => {
    expect((await getActiveHikes(null)).status).toBe(401);
    expect((await getActiveHikes(await loginAs(ANNA))).status).toBe(403);
    expect((await getActiveHikes(await loginAs(JULIA))).status).toBe(200);
  });

  it('returns started scheduled hikes ordered by expectedArrival, excluding future, returned, and cancelled hikes', async () => {
    const cookie = await loginAs(CARL);
    const later = insertHike({
      email: ANNA,
      departure: fromNow(-3),
      arrival: fromNow(5),
      passages: ['Pass A', 'Pass B'],
    });
    const sooner = insertHike({ email: BRUNO, departure: fromNow(-1), arrival: fromNow(1) });
    const future = insertHike({ email: ANNA, departure: fromNow(1), arrival: fromNow(5) });
    const returned = insertHike({
      email: ANNA,
      departure: fromNow(-1),
      arrival: fromNow(5),
      status: 'returned',
    });
    const cancelled = insertHike({
      email: ANNA,
      departure: fromNow(-1),
      arrival: fromNow(5),
      status: 'cancelled',
    });

    const res = await getActiveHikes(cookie);
    expect(res.status).toBe(200);
    expect(res.body.map((h) => h.hikeId)).toEqual([OVERDUE_SEED_HIKE, sooner, later]);
    expect(res.body.map((h) => h.hikeId)).not.toEqual(
      expect.arrayContaining([future, returned, cancelled]),
    );

    const annaHike = res.body.find((h) => h.hikeId === later);
    expect(annaHike).toMatchObject({
      passages: ['Pass A', 'Pass B'],
      isOverdue: false,
      hiker: { name: 'Anna Winden' },
    });
    expect(res.body.find((h) => h.hikeId === OVERDUE_SEED_HIKE).isOverdue).toBe(true);
  });

  it('returns an empty list when no hikes are active', async () => {
    const cookie = await loginAs(CARL);
    db.prepare("UPDATE hikes SET status = 'returned' WHERE hike_id = ?").run(OVERDUE_SEED_HIKE);

    const res = await getActiveHikes(cookie);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});
