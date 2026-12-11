import { test, expect } from '@playwright/test';

const API = 'http://localhost:3002';

const HIKER = { email: 'anna@mountainhut.test', password: 'password' };
const EMPLOYEE = { email: 'employee@mountainhut.test', password: 'password' };
const WARDEN = { email: 'warden@mountainhut.test', password: 'password' };

async function loginUser(page, { email, password }) {
  await page.goto('/login');
  await page.getByPlaceholder('mario@example.com').fill(email);
  await page.getByPlaceholder('••••••••').fill(password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

function futureLocalInput(daysOffset, hours, minutes = 0) {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  d.setHours(hours, minutes, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

test.describe('Hikes Flows (Frontend E2E)', () => {
  test('public excursions page is accessible without login', async ({ page }) => {
    await page.goto('/excursions');
    await expect(page.getByRole('heading', { name: 'Breathtaking Views' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Lago Nero' })).toBeVisible();
  });

  test('hiker registers a hike (with template, party members, passages) and sees it in My Hikes', async ({ page }) => {
    await loginUser(page, HIKER);
    await page.goto('/hike-registration');

    await expect(page.getByRole('heading', { name: 'Register a hike' })).toBeVisible();

    // Seleziona un template se disponibile (altrimenti compila manualmente)
    const templateSelect = page.getByLabel('Hike');
    const optionsCount = await templateSelect.locator('option').count();
    if (optionsCount > 1) {
      await templateSelect.selectOption({ index: 1 });
    }

    const destination = `Monte Viso E2E ${Date.now()}`;
    await page.getByRole('textbox', { name: 'Destination' }).fill(destination);
    await page.getByRole('textbox', { name: 'Route' }).fill('Pian del Re - Colle delle Traversette');
    await page.getByLabel('Scheduled departure').fill(futureLocalInput(40, 8));
    await page.getByLabel('Expected arrival').fill(futureLocalInput(40, 17));

    // Aumenta party size a 2 e aggiunge un membro
    await page.getByLabel(/Party size/).fill('2');
    await page.getByRole('button', { name: '+ Add member' }).click();
    await page.getByPlaceholder('Full name').fill('Marco Bianchi');
    await page.getByPlaceholder('Phone number').fill('3339876543');

    // Aggiunge un punto di passaggio    
    await page.getByRole('button', { name: '+ Add passage' }).click();
    await page.getByPlaceholder(/Passage \d+/).last().fill('Rifugio Quintino Sella');

    await page.getByRole('button', { name: 'Register hike' }).click();

    // Verifica schermata di conferma
    await expect(page.getByRole('heading', { name: 'Hike registered!' })).toBeVisible();
    await expect(page.getByText(destination)).toBeVisible();
    await expect(page.getByText('Marco Bianchi')).toBeVisible();

    // Verifica presenza in /my-hikes
    await page.goto('/my-hikes');
    await expect(page.getByRole('heading', { name: 'My hikes' })).toBeVisible();
    const hikeCard = page.locator('article').filter({ hasText: destination });
    await expect(hikeCard).toBeVisible();
    await expect(hikeCard).toContainText('scheduled');
  });

  test('hiker confirms safe arrival for an active hike in My Hikes', async ({ page }) => {
    // Crea via API una hike che parte tra 2 secondi
    const uniqueUser = {
      name: 'Safe Hiker',
      email: `safe.${Date.now()}@example.com`,
      phone: '3331112233',
      password: 'password123',
    };
    await page.request.post(`${API}/api/users`, { data: uniqueUser });
    await page.request.post(`${API}/api/sessions`, {
      data: { email: uniqueUser.email, password: uniqueUser.password },
    });

    const startAt = new Date(Date.now() + 2000).toISOString();
    const endAt = new Date(Date.now() + 2 * 3600000).toISOString();
    const created = await (await page.request.post(`${API}/api/hikes`, {
      data: {
        destination: 'Punta Rossa Safe Return',
        route: 'South ridge',
        scheduledDeparture: startAt,
        expectedArrival: endAt,
        partySize: 1,
      },
    })).json();

    // Aspetta che la partenza sia passata così il bottone "Confirm safe arrival" è attivo
    await page.waitForTimeout(2500);

    await loginUser(page, uniqueUser);
    await page.goto('/my-hikes');

    const card = page.locator('article').filter({ hasText: `Hike #${created.hikeId}` });
    await expect(card).toBeVisible();

    await card.getByRole('button', { name: 'Confirm safe arrival' }).click();

    await expect(page.getByRole('status')).toContainText(`Hike #${created.hikeId} has been marked as safely returned.`);
    await expect(card).toContainText('returned');
    await expect(card.getByRole('button', { name: 'Confirm safe arrival' })).not.toBeVisible();
  });

  test('employee views active hikes and expands hike details', async ({ page }) => {
    await loginUser(page, EMPLOYEE);
    await page.goto('/employee/hikes');

    await expect(page.getByRole('heading', { name: 'Active Hikes' })).toBeVisible();

    // La seed hike #4 (Edward Coles, Viso Mozzo) è attiva e overdue nel DB demo
    const card = page.locator('article').filter({ hasText: 'Edward Coles' }).first();
    await expect(card).toBeVisible();
    await expect(card).toContainText('Viso Mozzo');
    await expect(card).toContainText('Overdue');

    await card.getByRole('button', { name: 'View details' }).click();
    await expect(card.getByRole('heading', { name: 'Route' })).toBeVisible();
    await expect(card.getByRole('heading', { name: 'Hiker information' })).toBeVisible();
    await expect(card.getByText('edward@mountainhut.test')).toBeVisible();

    await card.getByRole('button', { name: 'Hide details' }).click();
    await expect(card.getByRole('heading', { name: 'Route' })).not.toBeVisible();
  });

  test('warden views overdue hikes and expands emergency details', async ({ page }) => {
    await loginUser(page, WARDEN);
    await page.goto('/warden/emergency-details');

    await expect(page.getByRole('heading', { name: 'Emergency details' })).toBeVisible();

    const card = page.locator('article').filter({ hasText: 'Edward Coles' }).first();
    await expect(card).toBeVisible();

    await card.getByRole('button', { name: 'View emergency details' }).click();

    await expect(card.getByRole('heading', { name: 'Route information' })).toBeVisible();
    await expect(card.getByRole('heading', { name: 'Party information' })).toBeVisible();
    await expect(card.getByRole('heading', { name: 'Emergency information' })).toBeVisible();
    await expect(card.getByRole('heading', { name: 'Alert history' })).toBeVisible();

    await card.getByRole('button', { name: 'Hide details' }).click();
    await expect(card.getByRole('heading', { name: 'Emergency information' })).not.toBeVisible();
  });
});