import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');

const PORT = 3215;
const BASE_URL = `http://localhost:${PORT}`;

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const TODAY = new Date();
TODAY.setHours(12, 0, 0, 0);

let tmpDir;
let db;
let server;
let lastSeedSlotId;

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

function localDate(timestamp) {
  const date = new Date(timestamp);

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

function localTime(timestamp) {
  const date = new Date(timestamp);

  return [
    String(date.getHours()).padStart(2, '0'),
    String(date.getMinutes()).padStart(2, '0'),
  ].join(':');
}

function insertSlot(daysFromNow, hour, menu = null) {
  const start = new Date(TODAY);
  start.setDate(start.getDate() + daysFromNow);
  start.setHours(hour, 0, 0, 0);

  const end = new Date(start.getTime() + 2 * HOUR);

  const startAt = start.toISOString();
  const endAt = end.toISOString();

  const result = db
    .prepare(
      `
    INSERT INTO slots (start_at, end_at, menu)
    VALUES (?, ?, ?)
  `,
    )
    .run(startAt, endAt, menu);

  return {
    slotId: Number(result.lastInsertRowid),
    date: localDate(startAt),
    startAt,
    endAt,
    startTime: localTime(startAt),
    endTime: localTime(endAt),
    menu,
  };
}

function assignTable(slotId, tableId = 1) {
  db.prepare(
    `
    INSERT INTO slot_tables (slot_id, table_id)
    VALUES (?, ?)
  `,
  ).run(slotId, tableId);
}

// query: the date, or the whole query string when it is an object
async function getMealsByDate(date) {
  const query =
    typeof date === 'object' ? new URLSearchParams(date) : `date=${encodeURIComponent(date)}`;
  const response = await fetch(`${BASE_URL}/api/slots/meals?${query}`);

  return {
    status: response.status,
    body: await response.json(),
  };
}

async function getMealBySlotId(slotId) {
  const response = await fetch(`${BASE_URL}/api/slots/${slotId}/menu`);

  return {
    status: response.status,
    body: await response.json(),
  };
}

function expectedMeal(slot) {
  return {
    slotId: slot.slotId,
    date: slot.date,
    startAt: slot.startAt,
    endAt: slot.endAt,
    startTime: slot.startTime,
    endTime: slot.endTime,
    menu: slot.menu,
  };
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

  lastSeedSlotId = db
    .prepare(
      `
    SELECT COALESCE(MAX(slot_id), 0) AS slotId
    FROM slots
  `,
    )
    .get().slotId;

  server = await startServer(dbPath);
}, 20000);

afterEach(() => {
  db.prepare(
    `
    DELETE FROM slot_tables
    WHERE slot_id > ?
  `,
  ).run(lastSeedSlotId);

  db.prepare(
    `
    DELETE FROM slots
    WHERE slot_id > ?
  `,
  ).run(lastSeedSlotId);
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

describe('GET /api/slots/meals', () => {
  it('returns to anyone the meals of the date that can be booked, once each, by starting time', async () => {
    const evening = insertSlot(30, 19, 'Dinner menu');
    const morning = insertSlot(30, 8, 'Breakfast menu');
    // no menu published yet
    const lunch = insertSlot(30, 12);
    const noTables = insertSlot(30, 15, 'Other menu');
    const otherDay = insertSlot(31, 12, 'Menu B');
    assignTable(evening.slotId);
    assignTable(morning.slotId);
    // more tables, still one meal
    assignTable(lunch.slotId, 1);
    assignTable(lunch.slotId, 2);
    assignTable(otherDay.slotId);

    const [ofDay, ofOtherDay, empty] = await Promise.all([
      getMealsByDate(lunch.date),
      getMealsByDate(otherDay.date),
      getMealsByDate(localDate(new Date(TODAY.getTime() + 365 * DAY).toISOString())),
    ]);

    expect(ofDay).toEqual({
      status: 200,
      body: [expectedMeal(morning), expectedMeal(lunch), expectedMeal(evening)],
    });
    expect(ofDay.body[1].menu).toBeNull();
    expect(ofDay.body.map((meal) => meal.slotId)).not.toContain(noTables.slotId);
    expect(ofOtherDay).toEqual({ status: 200, body: [expectedMeal(otherDay)] });
    expect(empty).toEqual({ status: 200, body: [] });
  });

  it('returns 400 INVALID_DATE for a missing or invalid date', async () => {
    const cases = [
      ['invalid text', 'not-a-date'],
      ['invalid month', '2026-13-01'],
      ['invalid day', '2026-02-30'],
      ['incorrect format', '18-11-2026'],
      ['empty date', ''],
      ['missing date', {}],
      [
        'the date given twice',
        [
          ['date', '2026-11-18'],
          ['date', '2026-11-19'],
        ],
      ],
    ];

    const results = await Promise.all(cases.map(([, date]) => getMealsByDate(date)));

    cases.forEach(([label], i) => {
      expect({ label, ...results[i] }).toEqual({
        label,
        status: 400,
        body: { error: 'INVALID_DATE' },
      });
    });
  });
});

describe('GET /api/slots/:slotId/menu', () => {
  it('returns to anyone the meal of a slot, also without tables or menu, keeping the Markdown formatting', async () => {
    const markdown = '**Dinner**\n- *Polenta*\n- Soup';
    const withMenu = insertSlot(30, 19, markdown);
    const withoutMenu = insertSlot(30, 12);
    assignTable(withoutMenu.slotId);

    const [withMenuRes, withoutMenuRes] = await Promise.all([
      getMealBySlotId(withMenu.slotId),
      getMealBySlotId(withoutMenu.slotId),
    ]);

    expect(withMenuRes).toEqual({ status: 200, body: expectedMeal(withMenu) });
    expect(withMenuRes.body.menu).toBe(markdown);
    expect(withoutMenuRes).toEqual({ status: 200, body: expectedMeal(withoutMenu) });
    expect(withoutMenuRes.body.menu).toBeNull();
  });

  it('returns 400 for an invalid slot id and 404 for a missing slot', async () => {
    const cases = [
      ['non-numeric ID', 'abc', 400, 'INVALID_INPUT'],
      ['zero ID', '0', 400, 'INVALID_INPUT'],
      ['negative ID', '-1', 400, 'INVALID_INPUT'],
      ['decimal ID', '1.5', 400, 'INVALID_INPUT'],
      ['scientific notation', '1e2', 400, 'INVALID_INPUT'],
      ['missing slot', 999999, 404, 'SLOT_NOT_FOUND'],
    ];

    const results = await Promise.all(cases.map(([, slotId]) => getMealBySlotId(slotId)));

    cases.forEach(([label, , status, error], i) => {
      expect({ label, ...results[i] }).toEqual({ label, status, body: { error } });
    });
  });
});
