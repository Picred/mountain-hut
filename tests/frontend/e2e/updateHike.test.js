import { test, expect } from '@playwright/test';

const API = 'http://localhost:3002';

const pad = (value) => String(value).padStart(2, '0');

function toDatetimeLocal(date) {
  return (
    [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-') +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

async function createHikerAndScheduledHike(page) {
  const email = `hiker-us27-${Date.now()}-${Math.floor(Math.random() * 1000)}@mountainhut.test`;
  const hiker = {
    name: 'US27 Hiker',
    email,
    phone: '3331234567',
    password: 'password',
  };

  const userRes = await page.request.post(`${API}/api/users`, { data: hiker });
  expect(userRes.status()).toBe(201);

  await page.goto('/login');
  await page.getByPlaceholder('mario@example.com').fill(hiker.email);
  await page.getByPlaceholder('••••••••').fill(hiker.password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page).toHaveURL('/');

  const departure = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const arrival = new Date(Date.now() + 5 * 60 * 60 * 1000);

  const hikeRes = await page.request.post(`${API}/api/hikes`, {
    data: {
      destination: 'Rifugio Quintino Sella',
      route: 'Sentiero V10',
      scheduledDeparture: departure.toISOString(),
      expectedArrival: arrival.toISOString(),
      partySize: 1,
    },
  });
  expect(hikeRes.status()).toBe(201);
  const hike = await hikeRes.json();

  return { hiker, hike, departure, arrival };
}

test.describe('Update registered hike route and expected return time', () => {
  test('hiker updates route and expected arrival time and sees changes persisted', async ({
    page,
  }) => {
    const { arrival } = await createHikerAndScheduledHike(page);
    const newArrival = new Date(arrival.getTime() + 2 * 60 * 60 * 1000);
    await page.goto('/my-hikes');
    const hikeCard = page.locator('article').filter({ hasText: 'Rifugio Quintino Sella' });
    await expect(hikeCard).toBeVisible();

    await hikeCard.getByRole('button', { name: 'Edit hike' }).click();
    await hikeCard.getByLabel('Route').fill('Sentiero V12 via Passo');
    await hikeCard.getByLabel('Expected arrival').fill(toDatetimeLocal(newArrival));
    await hikeCard.getByRole('button', { name: 'Save changes' }).click();

    await expect(hikeCard.getByText('Sentiero V12 via Passo')).toBeVisible();
    await page.reload();
    await expect(hikeCard.getByText('Sentiero V12 via Passo')).toBeVisible();
  });

  test('hiker sees validation error when saving without changes', async ({ page }) => {
    await createHikerAndScheduledHike(page);
    await page.goto('/my-hikes');
    const hikeCard = page.locator('article').filter({ hasText: 'Rifugio Quintino Sella' });
    await expect(hikeCard).toBeVisible();

    await hikeCard.getByRole('button', { name: 'Edit hike' }).click();
    await hikeCard.getByRole('button', { name: 'Save changes' }).click();

    await expect(hikeCard.getByText('Make at least one change before saving.')).toBeVisible();
  });
});
