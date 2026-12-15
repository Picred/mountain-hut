import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';

// The real backend runs on a temporary copy of the demo database (backend/db/init-db.js):
// routes, passport, session, DAO and SQLite are all real, nothing is mocked.
const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
const PORT = 3213;
const BASE_URL = `http://localhost:${PORT}`;

const EMPLOYEE = 'employee@mountainhut.test';
const WARDEN = 'warden@mountainhut.test';
const HIKER = 'anna@mountainhut.test';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MENU = '**Lunch**\n- Starter\n  - *Polenta* with fontina';

let tmpDir;
let db;
let server;
let lastSeedSlotId;
let today;
const cookies = {};

function startServer(dbPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('node', ['index.js'], {
      cwd: BACKEND_DIR,
      // real hours for the alerts job, whatever backend/.env sets for demos:
      // scaled, the job writes to the database every second while the tests run
      env: { ...process.env, DB_PATH: dbPath, PORT: String(PORT), MISSING_HIKE_TIME_SCALE: '1' },
    });
    proc.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('backend running')) resolve(proc);
    });
    proc.on('exit', (code) => reject(new Error(`backend exited with code ${code}`)));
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

// YYYY-MM-DD in the server's timezone, as used by the API
function localDate(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// a two-hour slot starting at the given time (ms)
function insertSlotAt(start, menu) {
  const startAt = new Date(start).toISOString();
  const endAt = new Date(start + 2 * HOUR_MS).toISOString();
  const { lastInsertRowid } = db
    .prepare('INSERT INTO slots (start_at, end_at, menu) VALUES (?, ?, ?)')
    .run(startAt, endAt, menu);
  return { slotId: Number(lastInsertRowid), startAt };
}

// a slot at noon UTC, daysFromNow days after today
const insertSlot = (daysFromNow, menu = null) =>
  insertSlotAt(today.getTime() + daysFromNow * DAY_MS, menu);

// a slot that started an hour ago and is not over yet
const insertStartedSlot = (menu) => insertSlotAt(Date.now() - HOUR_MS, menu);

const menuOf = (slotId) => db.prepare('SELECT menu FROM slots WHERE slot_id = ?').get(slotId).menu;

async function putMenu(cookie, slotId, body) {
  return fetch(`${BASE_URL}/api/slots/${slotId}/menu`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
    body: JSON.stringify(body),
  });
}

async function deleteMenu(cookie, slotId) {
  return fetch(`${BASE_URL}/api/slots/${slotId}/menu`, {
    method: 'DELETE',
    headers: cookie ? { Cookie: cookie } : {},
  });
}

async function getMenus(cookie) {
  return fetch(`${BASE_URL}/api/slots/menus`, { headers: cookie ? { Cookie: cookie } : {} });
}

beforeAll(async () => {
  tmpDir = mkdtempSync(path.join(tmpdir(), 'mountain-hut-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  execFileSync('node', ['db/init-db.js'], {
    cwd: BACKEND_DIR,
    env: { ...process.env, DB_PATH: dbPath },
  });

  db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 5000');
  lastSeedSlotId = db.prepare('SELECT MAX(slot_id) AS slotId FROM slots').get().slotId;
  today = new Date();
  today.setUTCHours(12, 0, 0, 0);

  server = await startServer(dbPath);

  // logged in once for the whole file: every login hashes the password (scrypt), which is slow
  [cookies.employee, cookies.hiker, cookies.warden] = await Promise.all(
    [EMPLOYEE, HIKER, WARDEN].map(loginAs),
  );
}, 20000);

// Every test starts from the demo data: remove the slots the previous test created
afterEach(() => {
  db.prepare('DELETE FROM slots WHERE slot_id > ?').run(lastSeedSlotId);
});

afterAll(async () => {
  db?.close();
  if (server) {
    server.kill();
    await once(server, 'exit');
  }
  rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5 });
});

const result = async (res) => ({
  status: res.status,
  body: res.status === 204 ? null : await res.json(),
});

describe('PUT and DELETE /api/slots/:slotId/menu', () => {
  it('sets, replaces and removes the menu of a slot, keeping its formatting without the spaces around it', async () => {
    const replaced = insertSlot(30, 'Old menu');
    const longest = insertSlot(31);
    const removed = insertSlot(32, MENU);
    const menu2000 = 'a'.repeat(2000);

    const [replaceRes, longestRes, removeRes] = await Promise.all([
      putMenu(cookies.employee, replaced.slotId, { menu: `  ${MENU}\n ` }).then(result),
      putMenu(cookies.employee, longest.slotId, { menu: ` ${menu2000} ` }).then(result),
      // the warden has the employee rights
      deleteMenu(cookies.warden, removed.slotId).then(result),
    ]);

    expect(replaceRes).toEqual({ status: 200, body: { slotId: replaced.slotId, menu: MENU } });
    expect(menuOf(replaced.slotId)).toBe(MENU);
    expect(longestRes.status).toBe(200);
    expect(menuOf(longest.slotId)).toBe(menu2000);
    expect(removeRes).toEqual({ status: 204, body: null });
    expect(menuOf(removed.slotId)).toBeNull();
  });

  it('lets only employees change the menu of an existing slot not yet started, changing nothing otherwise', async () => {
    const { slotId } = insertSlot(30, 'Old menu');
    const started = insertStartedSlot('Started menu');
    const put = (cookie, id, body) => () => putMenu(cookie, id, body);
    const del = (cookie, id) => () => deleteMenu(cookie, id);
    const cases = [
      ['PUT, no menu', put(cookies.employee, slotId, {}), 400, 'INVALID_INPUT'],
      [
        'PUT, a menu that is not a string',
        put(cookies.employee, slotId, { menu: 42 }),
        400,
        'INVALID_INPUT',
      ],
      ['PUT, an empty menu', put(cookies.employee, slotId, { menu: '' }), 400, 'INVALID_INPUT'],
      [
        'PUT, a menu of only spaces',
        put(cookies.employee, slotId, { menu: ' \n\t ' }),
        400,
        'INVALID_INPUT',
      ],
      [
        'PUT, a menu longer than 2000 characters',
        put(cookies.employee, slotId, { menu: 'a'.repeat(2001) }),
        400,
        'INVALID_INPUT',
      ],
      ...['abc', '0', '1e1'].map((id) => [
        `PUT, the slot id ${id}`,
        put(cookies.employee, id, { menu: MENU }),
        400,
        'INVALID_INPUT',
      ]),
      ...['abc', '0'].map((id) => [
        `DELETE, the slot id ${id}`,
        del(cookies.employee, id),
        400,
        'INVALID_INPUT',
      ]),
      [
        'PUT, the slot does not exist',
        put(cookies.employee, 999999, { menu: MENU }),
        404,
        'SLOT_NOT_FOUND',
      ],
      ['DELETE, the slot does not exist', del(cookies.employee, 999999), 404, 'SLOT_NOT_FOUND'],
      [
        'PUT, the slot has already started',
        put(cookies.employee, started.slotId, { menu: MENU }),
        400,
        'SLOT_IN_THE_PAST',
      ],
      [
        'DELETE, the slot has already started',
        del(cookies.employee, started.slotId),
        400,
        'SLOT_IN_THE_PAST',
      ],
      ['PUT, not logged in', put(null, slotId, { menu: MENU }), 401],
      ['DELETE, not logged in', del(null, slotId), 401],
      ['PUT, a hiker', put(cookies.hiker, slotId, { menu: MENU }), 403],
      ['DELETE, a hiker', del(cookies.hiker, slotId), 403],
    ];

    const results = await Promise.all(cases.map(([, run]) => run().then(result)));

    cases.forEach(([label, , status, error], i) => {
      expect({ label, status: results[i].status, error: results[i].body?.error }).toMatchObject({
        label,
        status,
        ...(error && { error }),
      });
    });
    expect(menuOf(slotId)).toBe('Old menu');
    expect(menuOf(started.slotId)).toBe('Started menu');
  });
});

describe('GET /api/slots/menus', () => {
  it('returns to employees and wardens only the 50 most recently used menus, each once, without the slots with no menu', async () => {
    // one transaction: much faster than 55 commits
    db.exec('BEGIN');
    for (let i = 1; i <= 51; i++) insertSlot(30 + i, `Menu ${i}`);
    insertSlot(82, 'Menu A');
    const reused = insertSlot(83, 'Menu B');
    const latest = insertSlot(84, 'Menu A');
    insertSlot(85);
    db.exec('COMMIT');

    const [anonymous, hiker, employee, warden] = await Promise.all([
      getMenus(null),
      getMenus(cookies.hiker),
      getMenus(cookies.employee),
      getMenus(cookies.warden),
    ]);
    const menus = await employee.json();

    expect([anonymous.status, hiker.status, employee.status, warden.status]).toEqual([
      401, 403, 200, 200,
    ]);
    expect(await warden.json()).toEqual(menus);
    expect(menus).toHaveLength(50);
    expect(menus.slice(0, 3)).toEqual([
      { menu: 'Menu A', lastUsedAt: latest.startAt },
      { menu: 'Menu B', lastUsedAt: reused.startAt },
      { menu: 'Menu 51', lastUsedAt: expect.any(String) },
    ]);
    expect(menus[49].menu).toBe('Menu 4');
    const texts = menus.map(({ menu }) => menu);
    expect(texts).not.toContain(null);
    expect(new Set(texts).size).toBe(texts.length);
  });
});

describe('menu of the slots in the capacity view and in the weekly copy', () => {
  it('shows the menu of each slot and copies it to another week only when asked', async () => {
    const withMenu = insertSlot(70, MENU);
    // the same day, so the same week whatever day the tests run
    const withoutMenu = insertSlotAt(Date.parse(withMenu.startAt) + 3 * HOUR_MS, null);
    // another week, copied without its menu
    const notCopied = insertSlot(84, MENU);
    const params = new URLSearchParams({
      from: localDate(withMenu.startAt),
      to: localDate(withoutMenu.startAt),
    });
    const copyWeek = (source, copyMenu) =>
      fetch(`${BASE_URL}/api/slots/copy-week`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.employee },
        body: JSON.stringify({
          fromDate: localDate(source.startAt),
          toDate: localDate(new Date(Date.parse(source.startAt) + 7 * DAY_MS)),
          copyMenu,
        }),
      }).then(result);

    const capacity = await fetch(`${BASE_URL}/api/slots/capacity?${params}`, {
      headers: { Cookie: cookies.employee },
    }).then(result);
    const [copied, withoutCopy] = await Promise.all([
      copyWeek(withMenu, true),
      copyWeek(notCopied, false),
    ]);

    expect(capacity.status).toBe(200);
    expect(capacity.body.map(({ slotId, menu }) => ({ slotId, menu }))).toEqual([
      { slotId: withMenu.slotId, menu: MENU },
      { slotId: withoutMenu.slotId, menu: null },
    ]);
    expect(copied.status).toBe(201);
    expect(copied.body.created.map(({ slotId }) => menuOf(slotId))).toEqual([MENU, null]);
    expect(withoutCopy.status).toBe(201);
    expect(withoutCopy.body.created.map(({ slotId }) => menuOf(slotId))).toEqual([null]);
  });
});
