import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

// The real backend runs on a temporary copy of the demo database (backend/db/init-db.js):
// routes, DAO and SQLite are all real. Without SMTP credentials the emails are printed
// on the backend output, where the tests read the reset link.
const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend');
const PORT = 3209;
const BASE_URL = `http://localhost:${PORT}`;

// Demo users (password "password")
const ANNA = { user_id: 3, email: 'anna@mountainhut.test' };
const BRUNO = { user_id: 4, email: 'bruno@mountainhut.test' };
const EMPLOYEE = 'employee@mountainhut.test';
const WARDEN = 'warden@mountainhut.test';
const RESET_LINK = /reset-password\?token=([A-Za-z0-9_-]+)/g;

let tmpDir;
let db;
let server;
let output = '';

function startServer(dbPath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('node', ['index.js'], {
      cwd: BACKEND_DIR,
      // MAIL_USER empty: emails are printed, never sent
      // real hours for the alerts job, whatever backend/.env sets for demos
      env: {
        ...process.env,
        DB_PATH: dbPath,
        PORT: String(PORT),
        MAIL_USER: '',
        MISSING_HIKE_TIME_SCALE: '1',
      },
    });
    proc.stdout.on('data', (chunk) => {
      output += chunk.toString();
      if (chunk.toString().includes('backend running')) resolve(proc);
    });
    proc.on('exit', (code) => reject(new Error(`backend exited with code ${code}`)));
  });
}

async function request(method, url, body) {
  const res = await fetch(`${BASE_URL}${url}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

const login = (email, password) => request('POST', '/api/sessions', { email, password });
const requestReset = (email) => request('POST', '/api/users/password-reset', { email });
const confirmReset = (token, newPassword) =>
  request('POST', '/api/users/password-reset/confirm', { token, newPassword });

// The email is printed asynchronously: wait until a new link appears in the output
const nextResetToken = (previousOutputLength) =>
  vi.waitFor(
    () => {
      const match = output
        .slice(previousOutputLength)
        .match(/reset-password\?token=([A-Za-z0-9_-]+)/);
      expect(match).not.toBeNull();
      return match[1];
    },
    { timeout: 1000, interval: 20 },
  );

async function resetLinkFor(email) {
  const before = output.length;
  const res = await requestReset(email);
  expect(res.status).toBe(204);
  return nextResetToken(before);
}

const tokenColumns = (userId) =>
  db
    .prepare('SELECT reset_token_hash, reset_token_expires_at FROM users WHERE user_id = ?')
    .get(userId);

beforeAll(async () => {
  tmpDir = mkdtempSync(path.join(tmpdir(), 'mountain-hut-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  execFileSync('node', ['db/init-db.js'], {
    cwd: BACKEND_DIR,
    env: { ...process.env, DB_PATH: dbPath },
  });

  db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 5000');
  server = await startServer(dbPath);
}, 20000);

// Every test starts from the demo password and without reset tokens
afterEach(() => {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync('password', salt, 32).toString('hex');
  db.prepare(
    `
    UPDATE users
    SET salt = ?, password_hash = ?, password_to_change = 0, reset_token_hash = NULL, reset_token_expires_at = NULL
  `,
  ).run(salt, hash);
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

const hashOf = (token) => crypto.createHash('sha256').update(token).digest('hex');

describe('Password recovery with a reset link', () => {
  it('rejects requests without an email, a token or a valid new password', async () => {
    const [noEmail, blankEmail, noToken, shortPassword, unknownToken] = await Promise.all([
      request('POST', '/api/users/password-reset', {}),
      requestReset('   '),
      confirmReset('', 'new-secret'),
      confirmReset('some-token', '12345'),
      confirmReset('some-token', 'new-secret'),
    ]);

    expect(noEmail).toEqual({ status: 400, body: { error: 'INVALID_INPUT' } });
    expect(blankEmail).toEqual({ status: 400, body: { error: 'INVALID_INPUT' } });
    expect(noToken).toEqual({ status: 400, body: { error: 'INVALID_INPUT' } });
    expect(shortPassword).toEqual({
      status: 400,
      body: { error: 'The password must contain at least 6 characters.' },
    });
    expect(unknownToken).toEqual({ status: 400, body: { error: 'INVALID_OR_EXPIRED_TOKEN' } });
  });

  it('emails a link only to registered hikers, saves only the hash of its token for 24 hours and keeps the current password', async () => {
    const before = output.length;

    // always the same answer, so it does not tell whether the email belongs to a hiker
    expect((await requestReset('nobody@example.com')).status).toBe(204);
    expect((await requestReset(EMPLOYEE)).status).toBe(204);
    expect((await requestReset(WARDEN)).status).toBe(204);
    // the email is trimmed
    const token = await resetLinkFor(`  ${ANNA.email} `);

    // the backend prints the emails in order: Anna's link is the only one
    expect([...output.slice(before).matchAll(RESET_LINK)].map((match) => match[1])).toEqual([
      token,
    ]);
    const saved = tokenColumns(ANNA.user_id);
    expect(saved.reset_token_hash).toBe(hashOf(token));
    const hoursLeft = (new Date(saved.reset_token_expires_at) - Date.now()) / 3600000;
    expect(hoursLeft).toBeGreaterThan(23.9);
    expect(hoursLeft).toBeLessThanOrEqual(24);
    expect((await login(ANNA.email, 'password')).status).toBe(201);
  });

  it('sets the new password only with the last link, once and before it expires', async () => {
    const annaToken = await resetLinkFor(ANNA.email);
    const replaced = await resetLinkFor(BRUNO.email);
    const expired = await resetLinkFor(BRUNO.email);
    db.prepare('UPDATE users SET reset_token_expires_at = ? WHERE user_id = ?').run(
      new Date(Date.now() - 1000).toISOString(),
      BRUNO.user_id,
    );

    expect((await confirmReset(annaToken, 'new-secret')).status).toBe(204);
    expect(tokenColumns(ANNA.user_id)).toEqual({
      reset_token_hash: null,
      reset_token_expires_at: null,
    });

    const [oldPassword, newPassword, usedAgain, replacedLink, expiredLink] = await Promise.all([
      login(ANNA.email, 'password'),
      login(ANNA.email, 'new-secret'),
      confirmReset(annaToken, 'other-secret'),
      confirmReset(replaced, 'new-secret'),
      confirmReset(expired, 'new-secret'),
    ]);

    expect(oldPassword.status).toBe(401);
    expect(newPassword.status).toBe(201);
    for (const res of [usedAgain, replacedLink, expiredLink]) {
      expect(res).toEqual({ status: 400, body: { error: 'INVALID_OR_EXPIRED_TOKEN' } });
    }
    expect((await login(BRUNO.email, 'password')).status).toBe(201);
  });
});
