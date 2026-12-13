import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
const PORT = 3115;
const BASE_URL = `http://localhost:${PORT}`;

const JULIA = 'warden@mountainhut.test';
const CARL = 'employee@mountainhut.test';
const ANNA = 'anna@mountainhut.test';
const BRUNO = 'bruno@mountainhut.test';
const OVERDUE_SEED_HIKE = 4;
const HOUR = 60 * 60 * 1000;

let tmpDir, db, server;
let createdHikeIds = [];

const fromNow = (hours) => new Date(Date.now() + hours * HOUR).toISOString();
const userIdOf = (email) => db.prepare('SELECT user_id FROM users WHERE email = ?').get(email).user_id;

function startServer(dbPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('node', ['index.js'], {
      cwd: BACKEND_DIR,
      env: { ...process.env, DB_PATH: dbPath, PORT: String(PORT), MISSING_HIKE_TIME_SCALE: '1', MAIL_USER: '', MAIL_PASS: '' },
    });
    let started = false;
    proc.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('backend running')) { started = true; resolve(proc); }
    });
    proc.once('exit', (code) => { if (!started) reject(new Error(`backend exited with code ${code}`)); });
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

const getJson = async (url, cookie) => {
  const res = await fetch(`${BASE_URL}${url}`, { headers: cookie ? { Cookie: cookie } : {} });
  return { status: res.status, body: await res.json().catch(() => null) };
};

function insertHike({ email = ANNA, departure = fromNow(-4), arrival = fromNow(-3), status = 'scheduled', partySize = 1, passages = [], members = [] } = {}) {
  const { lastInsertRowid } = db.prepare(
    `INSERT INTO hikes (user_id, destination, route, scheduled_departure, expected_arrival, party_size, status)
     VALUES (?, 'Monte Viso', 'Via the Chiaretto lake', ?, ?, ?, ?)`,
  ).run(userIdOf(email), departure, arrival, partySize, status);
  const hikeId = Number(lastInsertRowid);
  createdHikeIds.push(hikeId);
  passages.forEach((n, i) => db.prepare('INSERT INTO hike_passages (hike_id, position, name) VALUES (?, ?, ?)').run(hikeId, i + 1, n));
  members.forEach((m, i) => db.prepare('INSERT INTO hike_members (hike_id, position, name, phone) VALUES (?, ?, ?, ?)').run(hikeId, i + 1, m.name, m.phone ?? null));
  return hikeId;
}

function insertAlert(hikeId, alertNumber, createdAt, emailSentAt = null) {
  db.prepare('INSERT INTO hike_alerts (hike_id, alert_number, created_at, email_sent_at) VALUES (?, ?, ?, ?)').run(hikeId, alertNumber, createdAt, emailSentAt);
}

beforeAll(async () => {
  tmpDir = mkdtempSync(path.join(tmpdir(), 'mountain-hut-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  execFileSync('node', ['db/init-db.js'], { cwd: BACKEND_DIR, env: { ...process.env, DB_PATH: dbPath } });
  db = new DatabaseSync(dbPath, { timeout: 5000 });
  db.exec('PRAGMA busy_timeout = 5000');
  db.prepare("UPDATE hikes SET status = 'returned' WHERE hike_id = ?").run(OVERDUE_SEED_HIKE);
  server = await startServer(dbPath);
}, 20000);

afterEach(() => {
  for (const hikeId of createdHikeIds) {
    db.prepare('DELETE FROM hike_alerts WHERE hike_id = ?').run(hikeId);
    db.prepare('DELETE FROM hike_members WHERE hike_id = ?').run(hikeId);
    db.prepare('DELETE FROM hike_passages WHERE hike_id = ?').run(hikeId);
    db.prepare('DELETE FROM hikes WHERE hike_id = ?').run(hikeId);
  }
  createdHikeIds = [];
});

afterAll(async () => {
  if (server) { server.kill(); await once(server, 'exit'); }
  db?.close();
  if (tmpDir) rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5 });
});

describe('Overdue hikes e2e (warden only)', () => {
  it('enforces warden-only access (401 unauthenticated, 403 employee/hiker) on list and detail endpoints', async () => {
    const hikeId = insertHike();
    expect((await getJson('/api/hikes/overdue', null)).status).toBe(401);
    expect((await getJson(`/api/hikes/${hikeId}`, null)).status).toBe(401);

    for (const email of [CARL, ANNA]) {
      const cookie = await loginAs(email);
      expect((await getJson('/api/hikes/overdue', cookie)).status).toBe(403);
      expect((await getJson(`/api/hikes/${hikeId}`, cookie)).status).toBe(403);
    }
  });

  it('lists overdue scheduled hikes ordered by expectedArrival with latest alert info, excluding non-overdue/returned/cancelled', async () => {
    const cookie = await loginAs(JULIA);
    const later = insertHike({ email: ANNA, arrival: fromNow(-2.1) });
    const sooner = insertHike({ email: BRUNO, arrival: fromNow(-2.5) });
    insertAlert(later, 1, fromNow(-0.2), fromNow(-0.2));
    insertAlert(later, 2, fromNow(-0.05), fromNow(-0.05));

    insertHike({ arrival: fromNow(-1) }); // late, but not missing yet (MH-24: 2 hours)
    insertHike({ status: 'returned' });
    insertHike({ status: 'cancelled' });

    const res = await getJson('/api/hikes/overdue', cookie);
    expect(res.status).toBe(200);
    expect(res.body.map((h) => h.hikeId)).toEqual([sooner, later]);
    expect(res.body[1]).toMatchObject({ hikeId: later, alertNumber: 2, totalAlerts: 5 });
  });

  it('returns full details and ordered alert history for an overdue hike', async () => {
    const cookie = await loginAs(JULIA);
    const hikeId = insertHike({
      partySize: 3,
      passages: ['Viso Mozzo', 'Chiaretto saddle'],
      members: [{ name: 'Luca Verdi', phone: '+393332222222' }, { name: 'Sara Neri', phone: null }],
    });

    const t1 = fromNow(-0.2), t2 = fromNow(-0.1);
    insertAlert(hikeId, 2, t2, t2);
    insertAlert(hikeId, 1, t1, t1);

    const res = await getJson(`/api/hikes/${hikeId}`, cookie);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      hikeId,
      isOverdue: true,
      passages: ['Viso Mozzo', 'Chiaretto saddle'],
      members: [{ name: 'Luca Verdi', phone: '+393332222222' }, { name: 'Sara Neri', phone: null }],
      hiker: { name: 'Anna Winden', emergencyContact: 'Peter Winden (brother), +39 340 7654321' },
      alertNumber: 2,
      alerts: [
        { alertNumber: 1, createdAt: t1, emailSentAt: t1 },
        { alertNumber: 2, createdAt: t2, emailSentAt: t2 },
      ],
    });
  });

  it('handles 400 invalid ID, 404 not found, and 409 when hike is not overdue/scheduled', async () => {
    const cookie = await loginAs(JULIA);
    expect((await getJson('/api/hikes/abc', cookie)).status).toBe(400);
    expect((await getJson('/api/hikes/999999', cookie)).status).toBe(404);

    const lateHike = insertHike({ arrival: fromNow(-1) });
    const returnedHike = insertHike({ status: 'returned' });
    expect((await getJson(`/api/hikes/${lateHike}`, cookie)).body.error).toBe('HIKE_NOT_OVERDUE');
    expect((await getJson(`/api/hikes/${returnedHike}`, cookie)).body.error).toBe('HIKE_NOT_OVERDUE');
  });
});