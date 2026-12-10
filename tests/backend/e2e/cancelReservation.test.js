import request from 'supertest';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { beforeAll, describe, expect, it } from 'vitest';

const BACKEND_URL = 'http://localhost:3002';

beforeAll(async () => {
  execFileSync('node', ['db/init-db.js', '--reset'], { cwd: new URL('../../../backend', import.meta.url) });
  await import('../../../backend/index.js');
});

async function loginAs(email) {
  const agent = request.agent(BACKEND_URL);
  const res = await agent.post('/api/sessions').send({ email, password: 'password' });
  expect(res.status).toBe(201);
  return agent;
}

describe('Cancel reservation e2e', () => {
  it('enforces authentication, ownership, and input validation', async () => {
    expect((await request(BACKEND_URL).delete('/api/reservations/1')).status).toBe(401);

    const anna = await loginAs('anna@mountainhut.test');
    expect((await anna.delete('/api/reservations/abc')).status).toBe(400);
    expect((await anna.delete('/api/reservations/99999')).status).toBe(404);

    const bruno = await loginAs('bruno@mountainhut.test');
    expect((await bruno.delete('/api/reservations/1')).status).toBe(403);
  });

  it('cancels owned reservation, releases seats, and rejects recancellation', async () => {
    const anna = await loginAs('anna@mountainhut.test');

    const cancelled = await anna.delete('/api/reservations/1');
    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toEqual({ reservationId: 1, status: 'cancelled' });

    const after = await anna.get('/api/slots/1/availability').query({ partySize: 6 });
    expect(after.body.tableAllocation).toEqual([{ tableId: 3, tableCode: 'T3', allocatedSeats: 6 }]);

    expect((await anna.delete('/api/reservations/1')).status).toBe(409);
  });

  it('allows warden (but not employee) to cancel hiker and guest reservations with reason', async () => {
    const employee = await loginAs('employee@mountainhut.test');
    expect((await employee.delete('/api/reservations/2')).status).toBe(403);

    const warden = await loginAs('warden@mountainhut.test');
    expect((await warden.delete('/api/reservations/2').send({ reason: 'Weather alert' })).status).toBe(200);
    expect((await warden.delete('/api/reservations/2')).status).toBe(409);
    expect((await warden.delete('/api/reservations/3')).status).toBe(200);
  });
});