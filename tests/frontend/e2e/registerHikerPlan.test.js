import { test, expect } from '@playwright/test';

const API = 'http://localhost:3002';
const EMPLOYEE = { email: 'employee@mountainhut.test', password: 'password' };

// value of a datetime-local input, offsetDays from today at the given local hour
function datetimeLocal(offsetDays, hours) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const pad = (value) => String(value).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hours)}:00`;
}

const uniqueEmail = (name) => `${name}-${Date.now()}-${Math.floor(Math.random() * 1000)}@e2e.test`;

// page.request shares its cookies with the browser
async function login(page, user) {
  const res = await page.request.post(`${API}/api/sessions`, { data: user });
  expect(res.status()).toBe(201);
}

// The employee opens the page from the navbar
async function openRegistration(page) {
  await login(page, EMPLOYEE);
  await page.goto('/');
  await page.getByRole('button', { name: 'New hike' }).click();
  await expect(page.getByRole('heading', { name: 'Register a hiker’s plan' })).toBeVisible();
}

async function fillHike(page, destination) {
  await page.getByLabel('Destination', { exact: true }).fill(destination);
  await page.getByLabel('Route', { exact: true }).fill('Normal route');
  await page.getByLabel('Scheduled departure').fill(datetimeLocal(70, 8));
  await page.getByLabel('Expected arrival').fill(datetimeLocal(70, 17));
}

test.describe('Register a hiker’s plan (US28)', () => {
  test('employee registers the plan of an existing hiker, who then sees it in My hikes', async ({
    page,
  }) => {
    const hiker = {
      name: 'US28 Existing Hiker',
      email: uniqueEmail('us28-existing'),
      phone: '3331234567',
      password: 'password',
    };
    expect((await page.request.post(`${API}/api/users`, { data: hiker })).status()).toBe(201);

    await openRegistration(page);
    await page.getByLabel('Search by name, email or phone').fill(hiker.email);
    await page.getByRole('button', { name: new RegExp(hiker.email) }).click();
    await fillHike(page, 'Monte Viso US28');
    await page.getByRole('button', { name: 'Register hike for hiker' }).click();

    await expect(page.getByRole('heading', { name: 'Hike registered!' })).toBeVisible();

    await login(page, { email: hiker.email, password: hiker.password });
    await page.goto('/my-hikes');
    await expect(page.locator('article').filter({ hasText: 'Monte Viso US28' })).toBeVisible();
  });

  test('employee creates a new hiker account with the plan and gets its temporary password', async ({
    page,
  }) => {
    const email = uniqueEmail('us28-new');

    await openRegistration(page);
    await page.getByRole('tab', { name: 'New hiker' }).click();
    await page.getByLabel('Name', { exact: true }).fill('US28 New Hiker');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Phone', { exact: true }).fill('3337654321');
    await fillHike(page, 'Gran Paradiso US28');
    await page.getByRole('button', { name: 'Register hike for hiker' }).click();

    await expect(page.getByRole('heading', { name: 'Hike registered!' })).toBeVisible();
    const password = page.getByRole('status').filter({ hasText: 'Temporary password' });
    await expect(password).toContainText(email);
    await expect(password.locator('code')).not.toBeEmpty();
  });

  test('employee cannot register a plan without identifying the hiker', async ({ page }) => {
    await openRegistration(page);
    await fillHike(page, 'Monte Rosa US28');
    await page.getByRole('button', { name: 'Register hike for hiker' }).click();

    await expect(page.getByRole('alert')).toHaveText(
      'Select an existing hiker or enter the new hiker’s details.',
    );
  });
});
