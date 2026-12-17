import request from 'supertest';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { beforeAll, describe, expect, it } from 'vitest';

const BACKEND_URL = 'http://localhost:3002';
const BACKEND_DIR = new URL('../../../backend', import.meta.url);

const at = (days, hours) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hours, 0, 0, 0);
  return d.toISOString();
};

const payload = (day) => ({
  destination: 'Monte Viso',
  route: 'Via Pian del Re',
  scheduledDeparture: at(day, 8),
  expectedArrival: at(day, 17),
  partySize: 2,
  passages: ['Pian del Re', 'Colle'],
  members: [{ name: 'Marco', phone: '123456789' }],
});

async function login(email) {
  const agent = request.agent(BACKEND_URL);
  expect((await agent.post('/api/sessions').send({ email, password: 'password' })).status).toBe(
    201,
  );
  return agent;
}

beforeAll(async () => {
  execFileSync('node', ['db/init-db.js', '--reset'], { cwd: BACKEND_DIR });
  await import('../../../backend/index.js');
}, 20000);

describe('Hike management (E2E)', () => {
  it('loads ordered templates and allows a hiker to update their route, dates and party without losing other details', async () => {
    const anna = await login('anna@mountainhut.test');
    const bruno = await login('bruno@mountainhut.test');
    const templates = await anna.get('/api/hikes/templates');
    expect(templates.status).toBe(200);
    expect(templates.body.length).toBeGreaterThan(0);
    expect(templates.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          templateId: expect.any(Number),
          name: expect.any(String),
          passages: expect.any(Array),
        }),
      ]),
    );
    expect(templates.body.some((template) => template.passages.length > 0)).toBe(true);
    const names = templates.body.map((template) => template.name.toLowerCase());
    expect(names).toEqual([...names].sort());

    const created = await anna.post('/api/hikes').send(payload(60));
    expect(created.status).toBe(201);
    const { hikeId } = created.body;
    const path = `/api/hikes/${hikeId}`;

    expect((await bruno.patch(path).send({ route: 'Other route' })).status).toBe(404);
    const invalid = await anna.patch(path).send({ expectedArrival: 'invalid' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error).toBe('INVALID_DATE');
    const noChanges = await anna.patch(path).send({});
    expect(noChanges.status).toBe(400);
    expect(noChanges.body.error).toBe('INVALID_INPUT');

    const changed = await anna.patch(path).send({
      destination: '  Monte Rosa  ',
      route: '  New route  ',
      passages: ['  Pass A  ', 'Pass B'],
      scheduledDeparture: at(61, 8),
      expectedArrival: at(61, 18),
    });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({
      hikeId,
      destination: 'Monte Rosa',
      route: 'New route',
      passages: ['Pass A', 'Pass B'],
      scheduledDeparture: at(61, 8),
      expectedArrival: at(61, 18),
      partySize: 2,
      members: payload(60).members,
    });

    const tooMany = await anna
      .put(`${path}/party`)
      .send({ partySize: 1, members: [{ name: 'Marco' }] });
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error).toBe('PARTY_SIZE_MISMATCH');
    expect((await bruno.put(`${path}/party`).send({ partySize: 1 })).status).toBe(404);

    const party = await anna.put(`${path}/party`).send({
      partySize: 3,
      members: [{ name: '  Luca  ' }, { name: 'Sara', phone: ' 123456789 ' }],
    });
    expect(party.status).toBe(200);
    expect(party.body).toMatchObject({
      hikeId,
      partySize: 3,
      members: [
        { name: 'Luca', phone: null },
        { name: 'Sara', phone: '123456789' },
      ],
      route: 'New route',
      passages: ['Pass A', 'Pass B'],
    });
    const listed = await anna.get('/api/hikes');
    expect(listed.status).toBe(200);
    expect(listed.body.find((hike) => hike.hikeId === hikeId)).toEqual(party.body);
  });

  it('lets an employee register a hike for an existing hiker and rejects a duplicate email for a new hiker', async () => {
    const employee = await login('employee@mountainhut.test');
    const anna = await login('anna@mountainhut.test');
    const db = new DatabaseSync(process.env.DB_PATH);
    let annaId;
    try {
      annaId = db
        .prepare('SELECT user_id FROM users WHERE email = ?')
        .get('anna@mountainhut.test').user_id;
    } finally {
      db.close();
    }

    const created = await employee
      .post('/api/hikes')
      .send({ ...payload(62), hiker: { userId: annaId } });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ userId: annaId, status: 'scheduled' });
    expect(created.body.temporaryPassword).toBeUndefined();
    const duplicate = await employee.post('/api/hikes').send({
      ...payload(63),
      hiker: {
        name: 'Duplicate User',
        email: 'ANNA@mountainhut.test',
        phone: '123456789',
      },
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error).toBe('EMAIL_ALREADY_USED');

    const listed = await anna.get('/api/hikes');
    expect(listed.status).toBe(200);
    expect(listed.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ hikeId: created.body.hikeId, ...payload(62) }),
      ]),
    );
    expect(listed.body.some((hike) => hike.scheduledDeparture === at(63, 8))).toBe(false);
  });

  it('restricts emergency data to the warden and removes a missing hike from active notices after safe arrival', async () => {
    const anna = await login('anna@mountainhut.test');
    const employee = await login('employee@mountainhut.test');
    const warden = await login('warden@mountainhut.test');
    const now = Date.now();
    const fromNow = (hours) => new Date(now + hours * 3600000).toISOString();
    const db = new DatabaseSync(process.env.DB_PATH);
    let hikeId;
    try {
      db.exec('PRAGMA busy_timeout = 5000');
      const annaId = db
        .prepare('SELECT user_id FROM users WHERE email = ?')
        .get('anna@mountainhut.test').user_id;
      hikeId = Number(
        db
          .prepare(
            `INSERT INTO hikes (user_id, destination, route, scheduled_departure, expected_arrival, party_size)
        VALUES (?, 'Coverage Peak', 'Coverage trail', ?, ?, 2)`,
          )
          .run(annaId, fromNow(-6), fromNow(-3)).lastInsertRowid,
      );
      db.prepare(
        'INSERT INTO hike_members (hike_id, position, name, phone) VALUES (?, 1, ?, ?)',
      ).run(hikeId, 'Test companion', '123456789');
      db.prepare(
        'INSERT INTO hike_alerts (hike_id, alert_number, created_at, email_sent_at) VALUES (?, ?, ?, ?)',
      ).run(hikeId, 1, fromNow(-1), fromNow(-1));
    } finally {
      db.close();
    }

    const getHike = async (agent, path) => {
      const res = await agent.get(path);
      expect(res.status).toBe(200);
      return res.body.find((hike) => hike.hikeId === hikeId);
    };
    expect(await getHike(employee, '/api/hikes/active')).toMatchObject({
      isOverdue: true,
      hasEmergencyDetails: false,
    });
    expect(await getHike(warden, '/api/hikes/active')).toMatchObject({
      isOverdue: true,
      hasEmergencyDetails: true,
      members: [{ name: 'Test companion', phone: '123456789' }],
      alerts: expect.arrayContaining([expect.objectContaining({ alertNumber: 1 })]),
    });
    expect(await getHike(employee, '/api/hikes/missing')).toMatchObject({
      hikeId,
      alertNumber: expect.any(Number),
    });
    expect(await getHike(anna, '/api/hikes/late')).toMatchObject({ hikeId });

    const confirmed = await anna.put(`/api/hikes/${hikeId}/confirm-arrival`);
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.status).toBe('returned');
    expect(await getHike(employee, '/api/hikes/active')).toBeUndefined();
    expect(await getHike(employee, '/api/hikes/missing')).toBeUndefined();
    expect(await getHike(anna, '/api/hikes/late')).toBeUndefined();
    expect(await getHike(employee, '/api/hikes/returned')).toMatchObject({
      hikeId,
      status: 'returned',
    });
  });
});
