import { test, expect } from '@playwright/test';

const API = 'http://localhost:3002';
const EMPLOYEE = { email: 'employee@mountainhut.test', password: 'password' };
const HIKER = { email: 'anna@mountainhut.test', password: 'password' };

async function loginUser(page, { email, password }) {
  await page.goto('/login');
  await page.getByPlaceholder('mario@example.com').fill(email);
  await page.getByPlaceholder('••••••••').fill(password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page).toHaveURL('/');
}

function localDateKey(offsetDays) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function at(offsetDays, hour) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
}

async function selectDate(page, key) {
  const dateButton = page.locator(`button[aria-label^="${key}"]`);
  while (!(await dateButton.isVisible())) {
    await page.getByRole('button', { name: 'Next month' }).click();
  }
  await dateButton.click();
}

test.describe('Modify slot (Frontend E2E)', () => {
  test('employee changes a slot time while keeping existing reservation details', async ({
    page,
    request,
  }) => {
    const day = 110;

    const employeeLogin = await request.post(`${API}/api/sessions`, { data: EMPLOYEE });
    expect(employeeLogin.status()).toBe(201);

    const slotResponse = await request.post(`${API}/api/slots`, {
      data: { startAt: at(day, 12), endAt: at(day, 13) },
    });
    expect(slotResponse.status()).toBe(201);
    const slot = await slotResponse.json();

    const tablesResponse = await request.post(`${API}/api/slots/${slot.slotId}/tables`, {
      data: { tableIds: [1, 2] },
    });
    expect(tablesResponse.status()).toBe(201);

    const hikerLogin = await request.post(`${API}/api/sessions`, { data: HIKER });
    expect(hikerLogin.status()).toBe(201);

    const reservationResponse = await request.post(`${API}/api/reservations`, {
      data: {
        slotId: slot.slotId,
        partySize: 2,
        requirements: [{ peopleCount: 1, description: 'Gluten-free', isAllergy: true }],
      },
    });
    expect(reservationResponse.status()).toBe(201);
    const reservation = await reservationResponse.json();

    await loginUser(page, EMPLOYEE);
    await page.goto('/capacity');
    await selectDate(page, localDateKey(day));

    const originalSlot = page.locator('article').filter({ hasText: '12:00 – 13:00' });
    await originalSlot.getByRole('button', { name: 'Modify slot' }).click();
    await originalSlot.getByLabel('Start Time').fill('14:00');
    await originalSlot.getByLabel('End Time').fill('15:00');
    await originalSlot.getByRole('button', { name: 'Save Changes' }).click();

    const modifiedSlot = page.locator('article').filter({ hasText: '14:00 – 15:00' });
    await expect(modifiedSlot).toBeVisible();

    await loginUser(page, HIKER);
    await page.goto('/my-reservations');

    const reservationCard = page.locator('article').filter({
      hasText: new RegExp(`Reservation #${reservation.reservationId}(?!\\d)`),
    });
    await expect(reservationCard).toContainText('confirmed');
    await expect(reservationCard).toContainText('2 guests');
    await expect(reservationCard).toContainText('14:00');
    await expect(reservationCard).toContainText('Gluten-free');
    await expect(reservationCard).toContainText('(allergy)');
  });
});
