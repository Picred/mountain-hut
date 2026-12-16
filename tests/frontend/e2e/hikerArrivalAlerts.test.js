import { test, expect } from '@playwright/test';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BACKEND_DIR = fileURLToPath(new URL('../../../backend/', import.meta.url));
const FRONTEND_ORIGIN = 'http://localhost:5174';

let apiUrl;
let backendProcess;
let databaseDirectory;
let backendOutput = '';

const getAvailablePort = async () => {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
};

const waitForBackend = async () => {
  const deadline = Date.now() + 30000;
  let lastError;

  while (Date.now() < deadline) {
    if (backendProcess.exitCode !== null) {
      throw new Error(`Isolated backend exited before becoming ready.\n${backendOutput}`);
    }

    try {
      const response = await fetch(`${apiUrl}/api/sessions/current`);
      if (response.status === 401) return;
    } catch (error) {
      lastError = error;
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error(`Isolated backend did not become ready: ${lastError}\n${backendOutput}`);
};

test.describe('Hiker Alert: Expected Arrival Passed Notification', () => {
  test.setTimeout(60000);

  test.beforeAll(async () => {
    databaseDirectory = await mkdtemp(join(tmpdir(), 'mountain-hut-hiker-alert-'));
    const port = await getAvailablePort();
    apiUrl = `http://localhost:${port}`;

    const serverEnv = {
      ...process.env,
      DB_PATH: join(databaseDirectory, 'e2e.sqlite'),
      PORT: String(port),
      CORS_ORIGIN: FRONTEND_ORIGIN,
      MAIL_USER: '',
      SESSION_SECRET: 'test',
      MISSING_HIKE_TIME_SCALE: '3600',
    };

    const databaseSetup = spawnSync(process.execPath, ['db/init-db.js', '--reset'], {
      cwd: BACKEND_DIR,
      env: serverEnv,
      encoding: 'utf8',
    });
    if (databaseSetup.status !== 0) {
      throw new Error(`Could not initialize the isolated E2E database.\n${databaseSetup.stderr}`);
    }

    backendProcess = spawn(process.execPath, ['index.js'], {
      cwd: BACKEND_DIR,
      env: serverEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    backendProcess.stdout.on('data', (chunk) => {
      backendOutput = `${backendOutput}${chunk}`.slice(-4000);
    });
    backendProcess.stderr.on('data', (chunk) => {
      backendOutput = `${backendOutput}${chunk}`.slice(-4000);
    });

    await waitForBackend();
  });

  test.afterAll(async () => {
    if (backendProcess && backendProcess.exitCode === null) {
      const exited = once(backendProcess, 'exit');
      backendProcess.kill('SIGTERM');
      await exited;
    }
    if (databaseDirectory) {
      await rm(databaseDirectory, { recursive: true, force: true });
    }
  });

  test('hiker sees the late-arrival popup and confirms safe arrival', async ({ page }) => {
    const email = `testhiker${Date.now()}${Math.floor(Math.random() * 1000)}@mountainhut.test`;
    const password = 'password';

    const userResponse = await page.request.post(`${apiUrl}/api/users`, {
      data: { email, password, name: 'Test Hiker', phone: '3331234567' },
    });
    expect(userResponse.status()).toBe(201);

    const loginResponse = await page.request.post(`${apiUrl}/api/sessions`, {
      data: { email, password },
    });
    expect(loginResponse.status()).toBe(201);

    const scheduledDeparture = Date.now() + 5000;
    const hikeResponse = await page.request.post(`${apiUrl}/api/hikes`, {
      data: {
        destination: 'Monte Viso Test',
        route: 'Test route',
        scheduledDeparture: new Date(scheduledDeparture).toISOString(),
        expectedArrival: new Date(scheduledDeparture + 1000).toISOString(),
        partySize: 1,
      },
    });
    expect(hikeResponse.status()).toBe(201);

    await page.route('http://localhost:3002/api/**', (route) => {
      const url = new URL(route.request().url());
      url.port = new URL(apiUrl).port;
      return route.continue({ url: url.toString() });
    });

    await page.goto('/');

    const alert = page.getByRole('alertdialog');
    await expect(alert).toBeVisible({ timeout: 40000 });
    await expect(alert.getByText('Safe arrival not yet confirmed')).toBeVisible();
    await expect(alert.getByText('Monte Viso Test')).toBeVisible();
    await expect(alert.getByText(/late/)).toBeVisible();

    await alert.getByRole('button', { name: 'Confirm safe arrival' }).click();
    await expect(alert).not.toBeVisible();

    await page.goto('/my-hikes');
    await expect(page.locator('article').filter({ hasText: 'Monte Viso Test' })).toContainText(
      'returned',
    );
  });
});
