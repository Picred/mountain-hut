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

function getLocalDateKey(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function at(offsetDays, hours) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  d.setHours(hours, 0, 0, 0);
  return d.toISOString();
}

async function selectDate(page, key) {
  const dateButton = page.locator(`button[aria-label^="${key}"]`);
  while (!(await dateButton.isVisible())) {
    await page.getByRole('button', { name: 'Next month' }).click();
  }
  await dateButton.click();
}

test.describe('Monitor Occupancy in Capacity Management (Frontend E2E)', () => {
  test('employee views slot occupancy summary and expands table details', async ({ page }) => {
    const day = 45;
    const dateKeyStr = getLocalDateKey(day);

    const employeeSession = await page.request.post(`${API}/api/sessions`, {
      data: { email: EMPLOYEE.email, password: EMPLOYEE.password },
    });
    expect(employeeSession.status()).toBe(201);

    const slotStart = at(day, 12);
    const slotEnd = at(day, 13);

    const createdSlotRes = await page.request.post(`${API}/api/slots`, {
      data: { startAt: slotStart, endAt: slotEnd },
    });
    expect(createdSlotRes.status()).toBe(201);
    const createdSlot = await createdSlotRes.json();

    const assignTablesRes = await page.request.post(
      `${API}/api/slots/${createdSlot.slotId}/tables`,
      {
        data: { tableIds: [1, 4] },
      },
    );
    expect(assignTablesRes.status()).toBe(201);

    const hikerSession = await page.request.post(`${API}/api/sessions`, {
      data: { email: HIKER.email, password: HIKER.password },
    });
    expect(hikerSession.status()).toBe(201);

    const bookingRes = await page.request.post(`${API}/api/reservations`, {
      data: { slotId: createdSlot.slotId, partySize: 4 },
    });
    expect(bookingRes.status()).toBe(201);

    await loginUser(page, EMPLOYEE);
    await page.goto('/capacity');

    await selectDate(page, dateKeyStr);

    const slotCard = page.locator('article').filter({ hasText: '12:00 – 13:00' });
    await expect(slotCard).toBeVisible();

    // Verify the occupancy summary.
    await expect(slotCard).toContainText('4 booked');
    await expect(slotCard).toContainText('0 held');
    await expect(slotCard).toContainText('2 available');

    // Expand the assigned tables.
    const detailsButton = slotCard.getByRole('button', { name: 'View Tables' });
    await expect(detailsButton).toBeVisible();
    await detailsButton.click();

    await expect(slotCard.getByRole('heading', { name: 'Assigned Tables' })).toBeVisible();
    await expect(slotCard.getByText('T1', { exact: true })).toBeVisible();
    await expect(slotCard.getByText('T4', { exact: true })).toBeVisible();

    // Collapse the assigned tables.
    const hideDetailsButton = slotCard.getByRole('button', { name: 'Close', exact: true });
    await expect(hideDetailsButton).toBeVisible();
    await hideDetailsButton.click();

    await expect(slotCard.getByRole('heading', { name: 'Assigned Tables' })).not.toBeVisible();
  });

  test('employee navigates from capacity management to seating and reservations for a configured slot', async ({
    page,
  }) => {
    const day = 46;
    const dateKeyStr = getLocalDateKey(day);

    const employeeSession = await page.request.post(`${API}/api/sessions`, {
      data: { email: EMPLOYEE.email, password: EMPLOYEE.password },
    });
    expect(employeeSession.status()).toBe(201);

    const slotStart = at(day, 19);
    const slotEnd = at(day, 20);

    const createdSlotRes = await page.request.post(`${API}/api/slots`, {
      data: { startAt: slotStart, endAt: slotEnd },
    });
    expect(createdSlotRes.status()).toBe(201);
    const createdSlot = await createdSlotRes.json();

    const assignTablesRes = await page.request.post(
      `${API}/api/slots/${createdSlot.slotId}/tables`,
      {
        data: { tableIds: [2] },
      },
    );
    expect(assignTablesRes.status()).toBe(201);

    await loginUser(page, EMPLOYEE);
    await page.goto('/capacity');

    await selectDate(page, dateKeyStr);

    const capacityCard = page.locator('article').filter({ hasText: '19:00 – 20:00' });
    await expect(capacityCard).toBeVisible();

    const viewReservationsButton = capacityCard.getByRole('button', {
      name: 'View Reservations',
    });
    await expect(viewReservationsButton).toBeVisible();
    await viewReservationsButton.click();

    // Verify navigation to Seating & Reservations.
    await expect(page).toHaveURL(/\/employee\/seating-reservations/);

    // The date and slot must already be selected.
    await expect(page.getByLabel('Service date', { exact: true })).toHaveValue(dateKeyStr);
    await expect(page.getByLabel('Time slot', { exact: true })).toHaveValue(
      String(createdSlot.slotId),
    );
  });
});
