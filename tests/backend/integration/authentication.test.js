import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

// The real backend runs on a temporary copy of the demo database (backend/db/init-db.js):
// routes, passport, session, DAO and SQLite are all real, nothing is mocked.
const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
const PORT = 3201;
const BASE_URL = `http://localhost:${PORT}`;

// Demo user (password "password")
const ANNA = {
  user_id: 3,
  name: 'Anna Winden',
  email: 'anna@mountainhut.test',
  phone: '+393401234567',
  role: 'hiker',
  emergency_contact: 'Peter Winden (brother), +39 340 7654321',
  notes: 'Registered mountain guide',
};
const NEW_USER = {
  name: 'Mario Rossi',
  email: 'mario@example.com',
  phone: '3331234567',
  password: 'secret1',
};

let tmpDir;
let db;
let server;
let seedUserId;

function startServer(dbPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('node', ['index.js'], {
      cwd: BACKEND_DIR,
      env: { ...process.env, DB_PATH: dbPath, PORT: String(PORT) },
    });
    proc.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('backend running')) resolve(proc);
    });
    proc.on('exit', (code) => reject(new Error(`backend exited with code ${code}`)));
  });
}

async function request(method, url, { body, cookie } = {}) {
  const res = await fetch(`${BASE_URL}${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return {
    status: res.status,
    body: text ? JSON.parse(text) : undefined,
    cookie: res.headers.getSetCookie()[0]?.split(';')[0],
  };
}

const login = (email, password) => request('POST', '/api/sessions', { body: { email, password } });
const currentUser = (cookie) => request('GET', '/api/sessions/current', { cookie });

beforeAll(async () => {
  tmpDir = mkdtempSync(path.join(tmpdir(), 'mountain-hut-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  execFileSync('node', ['db/init-db.js'], {
    cwd: BACKEND_DIR,
    env: { ...process.env, DB_PATH: dbPath },
  });

  db = new DatabaseSync(dbPath);
  // waits for the writes of the backend instead of failing with "database is locked"
  db.exec('PRAGMA busy_timeout = 5000');
  seedUserId = db.prepare('SELECT MAX(user_id) AS id FROM users').get().id;

  server = await startServer(dbPath);
}, 20000);

// Every test starts from the demo data: remove the users registered by the previous test
afterEach(() => {
  db.prepare('DELETE FROM users WHERE user_id > ?').run(seedUserId);
});

afterAll(async () => {
  if (server && server.exitCode === null) {
    await new Promise((resolve) => {
      server.once('exit', resolve);
      server.kill();
    });
  }

  db?.close();

  if (tmpDir) {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

describe('POST /api/users', () => {
  const register = (body) => request('POST', '/api/users', { body });

  it('rejects missing fields, short passwords and already registered emails without saving anything', async () => {
    const usersBefore = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;

    const [missing, short, duplicate] = await Promise.all([
      register({ ...NEW_USER, phone: '   ' }),
      register({ ...NEW_USER, password: '12345' }),
      register({ ...NEW_USER, email: ANNA.email }),
    ]);

    expect(missing).toMatchObject({
      status: 400,
      body: { error: 'All mandatory fields (name, email, phone, password) are required.' },
    });
    expect(short).toMatchObject({
      status: 400,
      body: { error: 'The password must contain at least 6 characters.' },
    });
    expect(duplicate).toMatchObject({ status: 409, body: { error: 'Email already in use' } });
    expect(db.prepare('SELECT COUNT(*) AS n FROM users').get().n).toBe(usersBefore);
  });

  it('registers the user with only the password hash, starts a session and lets them log in again', async () => {
    const res = await register({
      ...NEW_USER,
      emergency_contact: '  Luigi Rossi, 3330000000  ',
      notes: '   ',
    });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      user_id: expect.any(Number),
      name: 'Mario Rossi',
      email: 'mario@example.com',
      phone: '3331234567',
      role: 'hiker',
      // the emergency contact is trimmed, blank notes become null
      emergency_contact: 'Luigi Rossi, 3330000000',
      notes: null,
    });
    const saved = db
      .prepare('SELECT password_hash, emergency_contact, notes FROM users WHERE email = ?')
      .get(NEW_USER.email);
    expect(saved).toMatchObject({ emergency_contact: 'Luigi Rossi, 3330000000', notes: null });
    expect(saved.password_hash).not.toBe(NEW_USER.password);

    const [current, relogin] = await Promise.all([
      currentUser(res.cookie),
      login(NEW_USER.email, NEW_USER.password),
    ]);
    expect(current.body).toEqual(res.body);
    expect(relogin.status).toBe(201);
    expect(relogin.body).toEqual({ ...res.body, passwordToChange: false });
  });
});

describe('/api/sessions', () => {
  it('rejects wrong credentials and requests without a session', async () => {
    const [wrongPassword, unknownEmail, current, logout] = await Promise.all([
      login(ANNA.email, 'wrong-password'),
      login('nobody@mountainhut.test', 'password'),
      currentUser(),
      request('DELETE', '/api/sessions/current'),
    ]);

    expect(wrongPassword).toMatchObject({
      status: 401,
      body: { error: 'Invalid email or password.' },
    });
    expect(unknownEmail).toMatchObject({
      status: 401,
      body: { error: 'Invalid email or password.' },
    });
    expect(current.status).toBe(401);
    expect(logout.status).toBe(401);
  });

  it('logs in every role, keeps the user in the session and invalidates it at logout', async () => {
    const res = await login(ANNA.email, 'password');

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ ...ANNA, passwordToChange: false });
    expect(await currentUser(res.cookie)).toMatchObject({ status: 200, body: res.body });

    expect((await request('DELETE', '/api/sessions/current', { cookie: res.cookie })).status).toBe(
      204,
    );
    expect((await currentUser(res.cookie)).status).toBe(401);

    // every role logs in the same way, with its own role in the session
    const staff = await Promise.all(
      ['employee@mountainhut.test', 'warden@mountainhut.test'].map((email) =>
        login(email, 'password'),
      ),
    );
    expect(staff.map(({ status, body }) => ({ status, role: body.role }))).toEqual([
      { status: 201, role: 'employee' },
      { status: 201, role: 'warden' },
    ]);
  });
});

describe('PUT /api/users/password', () => {
  // A registered user whose password must be changed, as after a reservation made by an employee
  async function userWhoMustChangePassword() {
    const registered = await request('POST', '/api/users', { body: NEW_USER });
    expect(registered.status).toBe(201);
    db.prepare('UPDATE users SET password_to_change = 1 WHERE email = ?').run(NEW_USER.email);

    const res = await login(NEW_USER.email, NEW_USER.password);
    expect(res.status).toBe(201);
    expect(res.body.passwordToChange).toBe(true);
    return res.cookie;
  }

  const changePassword = (cookie, newPassword) =>
    request('PUT', '/api/users/password', { cookie, body: { newPassword } });
  const savedUser = () =>
    db
      .prepare('SELECT password_hash, salt, password_to_change FROM users WHERE email = ?')
      .get(NEW_USER.email);

  it('blocks the other APIs until a valid new password is saved, then accepts only the new one', async () => {
    const cookie = await userWhoMustChangePassword();

    // every other API is blocked, but the frontend still needs to know who is logged in
    const [reservations, slots, current, other] = await Promise.all([
      request('GET', '/api/reservations', { cookie }),
      request('GET', '/api/slots?date=2030-01-01', { cookie }),
      currentUser(cookie),
      login(NEW_USER.email, NEW_USER.password),
    ]);
    expect(reservations).toMatchObject({
      status: 403,
      body: { error: 'PASSWORD_CHANGE_REQUIRED' },
    });
    expect(slots.status).toBe(403);
    expect(current).toMatchObject({ status: 200, body: { passwordToChange: true } });

    // logout is still allowed (on a second session of the same user, so this one stays open);
    // a password shorter than 6 characters is rejected and the old one is kept
    const before = savedUser();
    const [logout, tooShort] = await Promise.all([
      request('DELETE', '/api/sessions/current', { cookie: other.cookie }),
      changePassword(cookie, '12345'),
    ]);
    expect(logout.status).toBe(204);
    expect(tooShort).toMatchObject({
      status: 400,
      body: { error: 'The password must contain at least 6 characters.' },
    });
    expect({ ...savedUser() }).toEqual({ ...before });

    const res = await changePassword(cookie, 'new-secret');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ email: NEW_USER.email, passwordToChange: false });
    const after = savedUser();
    expect(after.password_to_change).toBe(0);
    expect(after.salt).not.toBe(before.salt);
    expect(after.password_hash).not.toBe(before.password_hash);

    // passport regenerates the session at login: the response carries the new cookie,
    // which the browser stores by itself, and the user is now unblocked
    expect(res.cookie).toBeDefined();
    const [unblocked, unblockedReservations, withOld, withNew] = await Promise.all([
      currentUser(res.cookie),
      request('GET', '/api/reservations', { cookie: res.cookie }),
      login(NEW_USER.email, NEW_USER.password),
      login(NEW_USER.email, 'new-secret'),
    ]);
    expect(unblocked.body.passwordToChange).toBe(false);
    expect(unblockedReservations.status).toBe(200);

    expect(withOld.status).toBe(401);
    expect(withNew).toMatchObject({ status: 201, body: { passwordToChange: false } });
  });

  it('requires a session, and lets a user who is not forced to change it change the password too', async () => {
    const [anonymous, registered] = await Promise.all([
      changePassword(undefined, 'new-secret'),
      request('POST', '/api/users', { body: NEW_USER }),
    ]);
    expect(anonymous.status).toBe(401);

    const res = await changePassword(registered.cookie, 'new-secret');

    expect(res.status).toBe(200);
    expect(savedUser().password_to_change).toBe(0);
    expect((await login(NEW_USER.email, 'new-secret')).status).toBe(201);
  });
});
