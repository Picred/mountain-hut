import request from 'supertest';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { beforeAll, describe, expect, it } from 'vitest';

const BACKEND_URL = 'http://localhost:3002';
const BACKEND_DIR = new URL('../../../backend', import.meta.url);

beforeAll(async () => {
  execFileSync('node', ['db/init-db.js', '--reset'], { cwd: BACKEND_DIR });
  await import('../../../backend/index.js');
});

const at = (offsetDays, hours) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  d.setHours(hours, 0, 0, 0);
  return d.toISOString();
};

async function loginAs(email) {
  const agent = request.agent(BACKEND_URL);
  await agent.post('/api/sessions').send({ email, password: 'password' });
  return agent;
}

async function createHike(agent, data = {}) {
  const res = await agent.post('/api/hikes').send({
    destination: 'Mount Viso Test Peak',
    route: 'South Ridge trail path',
    scheduledDeparture: at(15, 8),
    expectedArrival: at(15, 17),
    partySize: 2,
    passages: ['Pass A', 'Pass B'],
    ...data,
  });
  return res.body;
}

function getHikeStatusFromDb(hikeId) {
  const db = new DatabaseSync(process.env.DB_PATH);
  try {
    return db.prepare('SELECT status FROM hikes WHERE hike_id = ?').get(hikeId)?.status ?? null;
  } finally {
    db.close();
  }
}

describe('Confirm Safe Arrival & GET /api/hikes e2e', () => {
  it('enforces authentication (401) and hiker-only role (403)', async () => {
    const anonymous = request(BACKEND_URL);
    expect((await anonymous.get('/api/hikes')).status).toBe(401);
    expect((await anonymous.put('/api/hikes/1/confirm-arrival')).status).toBe(401);

    const employee = await loginAs('employee@mountainhut.test');
    expect((await employee.get('/api/hikes')).status).toBe(403);
    expect((await employee.put('/api/hikes/1/confirm-arrival')).status).toBe(403);
  });

  it('lists only the logged-in hiker hikes ordered chronologically with passages', async () => {
    const anna = await loginAs('anna@mountainhut.test');
    const bruno = await loginAs('bruno@mountainhut.test');

    const hikeAnna = await createHike(anna, {
      scheduledDeparture: at(20, 7),
      expectedArrival: at(20, 16),
    });
    const hikeBruno = await createHike(bruno, {
      scheduledDeparture: at(21, 6),
      expectedArrival: at(21, 14),
    });

    const resAnna = await anna.get('/api/hikes');
    expect(resAnna.status).toBe(200);
    expect(resAnna.body.map((h) => h.hikeId)).toContain(hikeAnna.hikeId);
    expect(resAnna.body.map((h) => h.hikeId)).not.toContain(hikeBruno.hikeId);

    const target = resAnna.body.find((h) => h.hikeId === hikeAnna.hikeId);
    expect(target.passages).toEqual(['Pass A', 'Pass B']);

    for (let i = 1; i < resAnna.body.length; i++) {
      expect(new Date(resAnna.body[i - 1].scheduledDeparture).getTime()).toBeLessThanOrEqual(
        new Date(resAnna.body[i].scheduledDeparture).getTime(),
      );
    }
  });

  it('cancels a hike declared completed before its departure and rejects re-confirmation (409)', async () => {
    const anna = await loginAs('anna@mountainhut.test');
    const hike = await createHike(anna, {
      scheduledDeparture: at(24, 7),
      expectedArrival: at(24, 15),
    });

    expect((await anna.put(`/api/hikes/${hike.hikeId}/confirm-arrival`)).status).toBe(200);
    expect(getHikeStatusFromDb(hike.hikeId)).toBe('cancelled');
    expect((await anna.put(`/api/hikes/${hike.hikeId}/confirm-arrival`)).status).toBe(409);
  });

  it('rejects invalid IDs (400) and hikes not found or belonging to another hiker (404)', async () => {
    const anna = await loginAs('anna@mountainhut.test');
    const bruno = await loginAs('bruno@mountainhut.test');
    const annaHike = await createHike(anna, {
      scheduledDeparture: at(26, 7),
      expectedArrival: at(26, 17),
    });

    expect((await anna.put('/api/hikes/abc/confirm-arrival')).status).toBe(400);
    expect((await anna.put('/api/hikes/999999/confirm-arrival')).status).toBe(404);
    expect((await bruno.put(`/api/hikes/${annaHike.hikeId}/confirm-arrival`)).status).toBe(404);
  });
});
