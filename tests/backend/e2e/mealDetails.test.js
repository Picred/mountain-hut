import request from 'supertest';
import { execFileSync } from 'node:child_process';
import { describe, it, expect, beforeAll } from 'vitest';
import { DatabaseSync } from 'node:sqlite';

const BACKEND_URL = 'http://localhost:3002';
const BACKEND_DIR = new URL('../../../backend', import.meta.url);

// Demo tables
const T1 = 1; // 4 seats
const T2 = 2; // 4 seats
const T3 = 3; // 6 seats

// Demo menus
const DEMO_LUNCH_MENU = `**Lunch menu**
- Starter
  - Mountain cold cuts
- First course
  - *Polenta concia* with fontina and butter
- Dessert
  - Apple strudel`;

const DEMO_DINNER_MENU = `**Dinner menu**
- First course
  - Barley soup with speck
- Main course
  - *Braised beef* with polenta
  - Alpine pasture cheeses
- Dessert
  - Hazelnut cake (*gluten free*)`;

function localDate(dayOffset = 1) {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function at(dayOffset, hours, minutes = 0) {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hours, minutes, 0, 0);
  return d.toISOString();
}

function localDateFromIso(iso) {
  const d = new Date(iso);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

async function loginAs(email, password = 'password') {
  const agent = request.agent(BACKEND_URL);
  const res = await agent.post('/api/sessions').send({ email, password });
  expect(res.status).toBe(201);
  return agent;
}

const loginEmployee = () => loginAs('employee@mountainhut.test');
const loginHiker = () => loginAs('anna@mountainhut.test');

async function waitForServer(url = BACKEND_URL, timeout = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      await fetch(url);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
}

beforeAll(async () => {
  execFileSync('node', ['db/init-db.js', '--reset'], { cwd: BACKEND_DIR });
  try {
    await import('../../../backend/index.js');
  } catch {
    // Backend may already be running if started by another test file
  }
  await waitForServer();
});

describe('GET /api/slots/meals?date=YYYY-MM-DD', () => {
    it('allows unauthenticated users and hikers to view meal times and menus for a given date', async () => {
      const anonymous = request(BACKEND_URL);
      const hiker = await loginHiker();

      const db = new DatabaseSync(process.env.DB_PATH);
      const slot1 = db.prepare('SELECT start_at FROM slots WHERE slot_id = 1').get();
      db.close();
      const day1 = localDateFromIso(slot1.start_at);

      const res = await anonymous.get(`/api/slots/meals?date=${day1}`);
      expect(res.status).toBe(200);
      expect(res.body.filter((s) => [1, 2, 3].includes(s.slotId)).map((s) => s.slotId)).toEqual([1, 2, 3]);
      expect(res.body.find((s) => s.slotId === 1)).toMatchObject({
        slotId: 1,
        date: day1,
        startAt: expect.any(String),
        endAt: expect.any(String),
        startTime: expect.stringMatching(/^\d{2}:\d{2}$/),
        endTime: expect.stringMatching(/^\d{2}:\d{2}$/),
        menu: DEMO_LUNCH_MENU,
      });
      expect(res.body.find((s) => s.slotId === 2).menu).toBe(DEMO_DINNER_MENU);

      const hikerRes = await hiker.get(`/api/slots/meals?date=${day1}`);
      expect(hikerRes.status).toBe(200);
      expect(hikerRes.body.length).toBeGreaterThanOrEqual(3);
    });

    it('returns slots ordered chronologically by startAt and includes slots with null menu', async () => {
      const anonymous = request(BACKEND_URL);
      const db = new DatabaseSync(process.env.DB_PATH);
      const slot6 = db.prepare('SELECT start_at FROM slots WHERE slot_id = 6').get();
      db.close();
      const day8 = localDateFromIso(slot6.start_at);

      const res = await anonymous.get(`/api/slots/meals?date=${day8}`);
      expect(res.status).toBe(200);
      expect(res.body.filter((s) => [6, 7, 8].includes(s.slotId)).map((s) => s.slotId)).toEqual([6, 7, 8]);

      for (let i = 1; i < res.body.length; i += 1) {
        expect(new Date(res.body[i].startAt).getTime())
          .toBeGreaterThan(new Date(res.body[i - 1].startAt).getTime());
      }

      for (const meal of res.body.filter((s) => [6, 7, 8].includes(s.slotId))) {
        expect(meal.date).toBe(day8);
        expect(meal.menu).toBeNull();
      }
    });

    it('excludes slots that have no tables assigned', async () => {
      const anonymous = request(BACKEND_URL);
      const db = new DatabaseSync(process.env.DB_PATH);
      const slot4 = db.prepare('SELECT start_at FROM slots WHERE slot_id = 4').get();
      db.close();
      const day2 = localDateFromIso(slot4.start_at);

      const res = await anonymous.get(`/api/slots/meals?date=${day2}`);
      expect(res.status).toBe(200);
      expect(res.body.map((s) => s.slotId)).toEqual([4]);
      expect(res.body[0].menu).toBe(DEMO_DINNER_MENU);
    });
  })

  