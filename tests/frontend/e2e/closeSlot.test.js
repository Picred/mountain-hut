import { test, expect } from '@playwright/test';

const API = 'http://localhost:3002';
const EMPLOYEE = { email: 'employee@mountainhut.test', password: 'password' };
const WARDEN = { email: 'warden@mountainhut.test', password: 'password' };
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

async function createSlot(page, day) {
    const session = await page.request.post(`${API}/api/sessions`, { data: EMPLOYEE });
    expect(session.status()).toBe(201);

    const res = await page.request.post(`${API}/api/slots`, {
        data: { startAt: at(day, 12), endAt: at(day, 13) },
    });
    expect(res.status()).toBe(201);
    const slot = await res.json();

    const tables = await page.request.post(`${API}/api/slots/${slot.slotId}/tables`, {
        data: { tableIds: [1, 4] },
    });
    expect(tables.status()).toBe(201);
    return slot;
}

const slotCard = (page) => page.locator('article').filter({ hasText: '12:00 – 13:00' });

test.describe('Close Slot (Frontend E2E)', () => {
    test('only the warden can see the close slot button', async ({ page }) => {
        const day = 80;
        await createSlot(page, day);

        await loginUser(page, EMPLOYEE);
        await page.goto('/capacity');
        await selectDate(page, getLocalDateKey(day));

        await expect(slotCard(page)).toBeVisible();
        await expect(slotCard(page).getByRole('button', { name: 'Close slot' })).not.toBeVisible();

        await loginUser(page, WARDEN);
        await page.goto('/capacity');
        await selectDate(page, getLocalDateKey(day));

        await expect(slotCard(page).getByRole('button', { name: 'Close slot' })).toBeVisible();
    });

    test('warden cancels the confirmation modal and then closes a slot', async ({ page }) => {
        const day = 81;
        await createSlot(page, day);

        await loginUser(page, WARDEN);
        await page.goto('/capacity');
        await selectDate(page, getLocalDateKey(day));

        const card = slotCard(page);
        const closeButton = card.getByRole('button', { name: 'Close slot' });

        await closeButton.click();
        const dialog = page.getByRole('dialog', { name: 'Close this slot?' });
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText('12:00 – 13:00');
        await expect(dialog).toContainText('All the reservations below will be cancelled.');

        await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
        await expect(dialog).not.toBeVisible();
        await expect(closeButton).toBeVisible();

        await closeButton.click();
        await dialog.getByRole('button', { name: 'Close slot', exact: true }).click();

        await expect(dialog).not.toBeVisible();
        await expect(card.getByText('Closed', { exact: true })).toBeVisible();
        await expect(closeButton).not.toBeVisible();

        // The closed status persists after reloading the page.
        await page.reload();
        await selectDate(page, getLocalDateKey(day));
        await expect(card.getByText('Closed', { exact: true })).toBeVisible();

        await page.goto('/occupancy');
        await selectDate(page, getLocalDateKey(day));
        await expect(slotCard(page).getByText('Closed', { exact: true })).toBeVisible();
        await expect(slotCard(page).getByRole('button', { name: 'View details' })).not.toBeVisible();
    });

    test('hiker sees the cancelled reservation and cannot book a closed slot', async ({ page }) => {
        const day = 82;
        const slot = await createSlot(page, day);

        await loginUser(page, HIKER);
        const res = await page.request.post(`${API}/api/reservations`, {
            data: { slotId: slot.slotId, partySize: 2 },
        });
        expect(res.status()).toBe(201);
        const booking = await res.json();

        await page.goto('/my-reservations');
        const card = page.locator('article').filter({
            hasText: new RegExp(`Reservation #${booking.reservationId}(?!\\d)`)
        });
        await expect(card).toContainText('confirmed');
        await expect(card).toContainText('2 guests');

        // Close the slot as warden.
        await loginUser(page, WARDEN);
        await page.goto('/capacity');
        await selectDate(page, getLocalDateKey(day));
        await slotCard(page).getByRole('button', { name: 'Close slot' }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Close slot', exact: true }).click();
        await expect(slotCard(page).getByText('Closed', { exact: true })).toBeVisible();

        // Verify the effects of the closure from the hiker's perspective.
        await loginUser(page, HIKER);
        await page.goto('/my-reservations');
        await expect(card).toContainText('cancelled');
        await expect(card).toContainText('2 guests');
        await expect(card.getByRole('button', { name: 'Change reservation' })).not.toBeVisible();
        await expect(card.getByRole('button', { name: 'Cancel booking' })).not.toBeVisible();

        await page.goto('/reservations');
        await selectDate(page, getLocalDateKey(day));

        const closedSlot = page.getByRole('button', { name: /12:00.*13:00.*Closed/i });
        await expect(closedSlot).toBeVisible();
        await expect(closedSlot).toBeDisabled();
        await expect(closedSlot).not.toContainText('seats available');
        await expect(page.getByRole('button', { name: 'Check availability' })).toBeDisabled();
    });
});
