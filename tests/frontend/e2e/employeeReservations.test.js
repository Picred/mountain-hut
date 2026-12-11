import { test, expect } from '@playwright/test';

const API = 'http://localhost:3002';
const EMPLOYEE = { email: 'employee@mountainhut.test', password: 'password' };
const WARDEN = { email: 'warden@mountainhut.test', password: 'password' };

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

async function selectCalendarDate(page, key) {
  const dateButton = page.locator(`button[aria-label^="${key}"]`);
  while (!(await dateButton.isVisible())) {
    await page.getByRole('button', { name: 'Next month' }).click();
  }
  await dateButton.click();
}

test.describe('Meals, Menu & Staff Reservation Management (Frontend E2E)', () => {
  test('public Meals page displays daily meal slots, menus, and links to /reservations', async ({ page }) => {
    await page.goto('/meals');
    await expect(page.getByRole('heading', { name: 'Meals and menus' })).toBeVisible();

    // Domani (+1) ha 3 slot demo con menu configurati (Polenta concia, Braised beef, ecc.)
    await selectCalendarDate(page, getLocalDateKey(1));

    await expect(page.getByText(/Polenta concia/i).first()).toBeVisible();
    await expect(page.getByText(/Braised beef/i).first()).toBeVisible();

    await page.getByRole('link', { name: 'Reserve a table' }).click();
    await expect(page).toHaveURL('/reservations');
  });

  test('employee defines and updates a slot menu in Capacity Management', async ({ page }) => {
    await loginUser(page, EMPLOYEE);

    const day = 55;
    const slot = await (await page.request.post(`${API}/api/slots`, {
      data: { startAt: at(day, 12), endAt: at(day, 13) },
    })).json();
    await page.request.post(`${API}/api/slots/${slot.slotId}/tables`, { data: { tableIds: [1] } });

    await page.goto('/capacity');
    await selectCalendarDate(page, getLocalDateKey(day));

    const card = page.locator('article').filter({ hasText: '12:00 – 13:00' });
    await expect(card).toContainText('No menu defined');

    await card.getByRole('button', { name: 'Define Menu' }).click();
    await card.locator('textarea').fill('**Special Polenta**\n- Fontina & butter');
    await card.getByRole('button', { name: 'Save Menu' }).click();

    await expect(card).toContainText('Menu configured');
    await card.getByRole('button', { name: 'Close' }).click();
    await expect(card.getByRole('button', { name: 'Edit Menu' })).toBeVisible();
  });

  test('employee creates a walk-in reservation on /employee/reservations', async ({ page }) => {
    await loginUser(page, EMPLOYEE);

    const day = 56;
    const slot = await (await page.request.post(`${API}/api/slots`, {
      data: { startAt: at(day, 12), endAt: at(day, 13) },
    })).json();
    await page.request.post(`${API}/api/slots/${slot.slotId}/tables`, { data: { tableIds: [1, 2] } });

    await page.goto('/employee/reservations');
    await expect(page.getByRole('heading', { name: 'New reservation for a hiker' })).toBeVisible();

    await page.getByRole('tab', { name: 'Quick entry' }).click();
    await page.locator('#quick-hiker-name').fill('Walk-In Guest E2E');
    await page.locator('#quick-hiker-phone').fill('3330001122');

    await selectCalendarDate(page, getLocalDateKey(day));
    await page.getByRole('button', { name: /12:00\s*[–-]\s*13:00/ }).first().click();

    await page.getByRole('button', { name: 'Check availability' }).click();
    await expect(page.getByText(/Table available/i)).toBeVisible();

    await page.getByRole('button', { name: 'Reserve', exact: true }).click();
    await expect(page.getByText('The reservation has been created.')).toBeVisible();
  });
  
  test('employee edits a reservation and rearranges seating on /employee/seating-reservations', async ({ page }) => {
    await loginUser(page, EMPLOYEE);

    const day = 57;
    const dateKey = getLocalDateKey(day);
    const slot = await (await page.request.post(`${API}/api/slots`, {
      data: { startAt: at(day, 12), endAt: at(day, 13) },
    })).json();
    // T1 (4 posti) e T2 (4 posti)
    await page.request.post(`${API}/api/slots/${slot.slotId}/tables`, { data: { tableIds: [1, 2] } });

    // Crea due prenotazioni walk-in sullo stesso slot
    const resA = await (await page.request.post(`${API}/api/reservations`, {
      data: { slotId: slot.slotId, partySize: 2, hiker: { name: 'Party Alpha' } },
    })).json();
    const resB = await (await page.request.post(`${API}/api/reservations`, {
      data: { slotId: slot.slotId, partySize: 2, hiker: { name: 'Party Beta' } },
    })).json();

    await page.goto('/employee/seating-reservations');
    await expect(page.getByRole('heading', { name: 'Manage seating & reservations' })).toBeVisible();

    await page.getByLabel('Service date').fill(dateKey);
    await page.getByLabel('Time slot').selectOption(String(slot.slotId));

    // 1. Modifica Party Alpha (aggiunge requisito dietetico)
    const alphaCard = page.locator('li').filter({ hasText: 'Party Alpha' });
    await expect(alphaCard).toBeVisible();
    await alphaCard.getByRole('button', { name: 'Edit' }).click();

    const editDialog = page.getByRole('dialog', { name: /Edit Party Alpha's reservation/i });
    await editDialog.getByPlaceholder('e.g. vegetarian, gluten-free').fill('Celiac');
    await editDialog.getByLabel('This is an allergy').check();
    await editDialog.getByRole('button', { name: 'Add', exact: true }).click();
    await editDialog.getByRole('button', { name: 'Save reservation' }).click();

    await expect(page.getByRole('dialog', { name: 'Changes saved' })).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(alphaCard).toContainText('Allergy');

    // 2. Riarrangia i posti spostando Party Beta su T2
    await page.getByRole('button', { name: 'Rearrange seating' }).click();
    const seatingDialog = page.getByRole('dialog', { name: 'Rearrange seating' });
    await seatingDialog.getByLabel('Party Beta guests at T1').fill('0');
    await seatingDialog.getByLabel('Party Beta guests at T2').fill('2');
    await seatingDialog.getByRole('button', { name: 'Save seating' }).click();

    await expect(page.getByRole('dialog', { name: 'Changes saved' })).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(alphaCard).toContainText('T1');
    await expect(page.locator('li').filter({ hasText: 'Party Beta' })).toContainText('T2');

    // 3. Il Warden può cancellare una prenotazione dal floor
    await loginUser(page, WARDEN);
    await page.goto('/employee/seating-reservations');
    await page.getByLabel('Service date').fill(dateKey);
    await page.getByLabel('Time slot').selectOption(String(slot.slotId));


    const betaCard = page.locator('li').filter({ hasText: 'Party Beta' });
    await betaCard.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm cancellation' }).click();
    await expect(betaCard).not.toBeVisible();
  });

  test('employee deletes a menu and copies a weekly schedule in Capacity Management', async ({ page }) => {
    await loginUser(page, EMPLOYEE);

    // Prepara uno slot tra 70 giorni (settimana sorgente) con tavoli e menu
    const sourceDay = 70;
    const targetDay = 77; // settimana successiva (+7 giorni)
    const slot = await (await page.request.post(`${API}/api/slots`, {
      data: { startAt: at(sourceDay, 12), endAt: at(sourceDay, 13) },
    })).json();
    await page.request.post(`${API}/api/slots/${slot.slotId}/tables`, { data: { tableIds: [1] } });
    await page.request.put(`${API}/api/slots/${slot.slotId}/menu`, {
      data: { menu: '**Weekly Polenta**\n- Fontina' },
    });

    await page.goto('/capacity');

    // 1. Copia la settimana sorgente sulla settimana successiva
    await page.getByRole('button', { name: 'Copy Weekly Schedule' }).click();
    const copyDialog = page.getByRole('dialog', { name: 'Copy Weekly Schedule' });
    await copyDialog.getByLabel('Source Week').fill(getLocalDateKey(sourceDay));
    await copyDialog.getByLabel('Destination Week').fill(getLocalDateKey(targetDay));
    await copyDialog.getByRole('button', { name: 'Copy Schedule' }).click();
    await expect(copyDialog).not.toBeVisible();

    // Verifica che lo slot sia stato copiato nella settimana destinazione
    await selectCalendarDate(page, getLocalDateKey(targetDay));
    const copiedCard = page.locator('article').filter({ hasText: '12:00 – 13:00' });
    await expect(copiedCard).toContainText('Table set configured');
    await expect(copiedCard).toContainText('Menu configured');

    // 2. Elimina il menu dallo slot copiato
    await copiedCard.getByRole('button', { name: 'Edit Menu' }).click();
    await copiedCard.getByRole('button', { name: 'Delete Menu' }).click();
    await copiedCard.getByRole('button', { name: 'Confirm Delete' }).click();
    await expect(copiedCard).toContainText('No menu defined');
  });
});