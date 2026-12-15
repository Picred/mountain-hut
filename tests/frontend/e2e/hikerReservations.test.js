import { test, expect } from '@playwright/test';

const API = 'http://localhost:3002';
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

test.describe('Hiker My Reservations & Public Info Pages (Frontend E2E)', () => {
  test('homepage navigates to Location and Services pages', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Welcome to Mountain Hut' })).toBeVisible();

    await page.getByRole('link', { name: /Our location/i }).click();
    await expect(page).toHaveURL('/location');
    await expect(page.getByRole('heading', { name: 'Our location' })).toBeVisible();

    await page.getByRole('link', { name: 'Back to home' }).click();
    await page.getByRole('link', { name: /Our services/i }).click();
    await expect(page).toHaveURL('/services');
    await expect(page.getByRole('heading', { name: 'Our services' })).toBeVisible();
  });

  test('hiker views reservations, edits party size/requirements, and cancels a reservation', async ({ page }) => {
    // Crea via API uno slot tra 10 giorni (> 48h, quindi modificabile) e una prenotazione per Anna
    await page.request.post(`${API}/api/sessions`, {
      data: { email: 'employee@mountainhut.test', password: 'password' },
    });
    const day = 120;
    const slotRes = await page.request.post(`${API}/api/slots`, {
      data: { startAt: at(day, 12), endAt: at(day, 13) },
    });
    expect(slotRes.ok()).toBeTruthy();
    const slot = await slotRes.json();
    await page.request.post(`${API}/api/slots/${slot.slotId}/tables`, { data: { tableIds: [1, 2] } });

    await page.request.post(`${API}/api/sessions`, {
      data: { email: HIKER.email, password: HIKER.password },
    });
    const bookRes = await page.request.post(`${API}/api/reservations`, {
      data: { slotId: slot.slotId, partySize: 2 },
    });
    expect(bookRes.ok()).toBeTruthy();
    const booking = await bookRes.json();

    // Accede alla UI come Anna e apre /my-reservations
    await loginUser(page, HIKER);
    await page.goto('/my-reservations');
    await expect(page.getByRole('heading', { name: 'My reservations' })).toBeVisible();

    const card = page.locator('article').filter({
      hasText: new RegExp(`Reservation #${booking.reservationId}(?!\\d)`)
    });
    await expect(card).toBeVisible();
    await expect(card).toContainText('2 guests');

    // 1. Modifica prenotazione: porta partySize a 3 e aggiunge un requisito allergia
    await card.getByRole('button', { name: 'Change reservation' }).click();
    const editDialog = page.getByRole('dialog', { name: 'Change your booking' });

    await editDialog.getByLabel('Party size').fill('3');
    await editDialog.getByLabel('Description').fill('Peanut allergy');
    await editDialog.getByLabel('New requirement is allergy').check();
    await editDialog.getByRole('button', { name: '+ Add requirement' }).click();
    await editDialog.getByRole('button', { name: 'Save changes' }).click();

    await expect(page.getByRole('status')).toContainText('Your reservation was updated.');
    await expect(card).toContainText('3 guests');
    await expect(card).toContainText('Peanut allergy');
    await expect(card).toContainText('(allergy)');

    // 2. Cancella la prenotazione
    await card.getByRole('button', { name: 'Cancel booking' }).click();
    const cancelDialog = page.getByRole('dialog', { name: 'Cancel reservation?' });
    await cancelDialog.getByRole('button', { name: 'Yes, cancel booking' }).click();

    await expect(page.getByRole('status')).toContainText(`Reservation #${booking.reservationId} has been cancelled successfully.`);
    await expect(card).toContainText('cancelled');
    await expect(card.getByRole('button', { name: 'Change reservation' })).not.toBeVisible();
  });

  test('hiker cannot edit a reservation starting in less than 48 hours', async ({ page }) => {
    await loginUser(page, HIKER);
    await page.goto('/my-reservations');

    // Anna's seed reservation #1 starts tomorrow, less than 48 hours from now.
    const tomorrowCard = page.locator('article').filter({
      hasText: /Reservation #1(?!\d)/
    });

    await expect(tomorrowCard).toBeVisible();

    await expect(tomorrowCard.getByRole('button', {
      name: 'Change reservation'
    })).not.toBeVisible();

    await expect(tomorrowCard).toContainText(
      'Changes are no longer allowed less than 48 hours before the booked date.'
    );
  });
});