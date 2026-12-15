import { test, expect } from '@playwright/test';

const API = 'http://localhost:3002';
const EMPLOYEE = { email: 'employee@mountainhut.test', password: 'password' };
const WARDEN = { email: 'warden@mountainhut.test', password: 'password' };
const ANNA = { email: 'anna@mountainhut.test', password: 'password' };
const BRUNO = { email: 'bruno@mountainhut.test', password: 'password' };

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

// page.request shares its cookies with the browser, the request fixture does not
async function login(request, user) {
    const res = await request.post(`${API}/api/sessions`, { data: user });
    expect(res.status()).toBe(201);
}

async function post(request, path, data) {
    const res = await request.post(`${API}${path}`, { data });
    expect(res.status()).toBe(201);
    return res.json();
}

// A 12:00-13:00 slot with table T1 (4 seats)
async function createSlot(request, day) {
    await login(request, EMPLOYEE);
    const slot = await post(request, '/api/slots', { startAt: at(day, 12), endAt: at(day, 13) });
    await post(request, `/api/slots/${slot.slotId}/tables`, { tableIds: [1] });
    return slot;
}

async function openCloseDialog(page, day) {
    await login(page.request, WARDEN);
    await page.goto('/capacity');
    await selectDate(page, getLocalDateKey(day));
    await page.locator('article').filter({ hasText: '12:00 – 13:00' })
        .getByRole('button', { name: 'Close slot' }).click();
    return page.getByRole('dialog');
}

const affected = (dialog, name) => dialog.getByRole('listitem').filter({ hasText: name });

test.describe('Handle affected bookings (Frontend E2E)', () => {
    test('warden sees the affected bookings with their contacts, before and after the closure', async ({ page, request }) => {
        const day = 85;
        const slot = await createSlot(request, day);
        await post(request, '/api/reservations', {
            slotId: slot.slotId, partySize: 2, hiker: { name: 'Mario Rossi', phone: '3331112222' },
        });
        await login(request, ANNA);
        await post(request, '/api/reservations', { slotId: slot.slotId, partySize: 2 });
        await login(request, BRUNO);
        await post(request, '/api/reservations/waiting-list', { slotId: slot.slotId, partySize: 3 });

        const dialog = await openCloseDialog(page, day);
        await expect(dialog).toContainText('Affected reservations (3)');
        await expect(dialog).toContainText('2 to contact manually.');

        // Only the confirmed booking of a registered hiker gets the cancellation email.
        const checks = [
            ['Anna Winden', ['Confirmed', 'Automatic email', '+393401234567', 'anna@mountainhut.test']],
            ['Mario Rossi', ['Confirmed', 'Unregistered guest', 'Contact manually', '3331112222']],
            ['Bruno Ryn', ['3 guests', 'Waiting list', 'Contact manually']],
        ];
        for (const [name, texts] of checks) {
            for (const text of texts) await expect(affected(dialog, name)).toContainText(text);
        }

        await dialog.getByRole('button', { name: 'Close slot', exact: true }).click();

        // The summary keeps the list, to contact the customers after the closure.
        await expect(dialog.getByRole('heading', { name: 'Closure summary' })).toBeVisible();
        await expect(dialog.getByRole('listitem')).toHaveCount(3);
    });

    test('a booking made while the list is open is shown before the slot is closed', async ({ page, request }) => {
        const day = 86;
        const slot = await createSlot(request, day);

        const dialog = await openCloseDialog(page, day);
        await expect(dialog).toContainText('No reservations affected.');

        await login(request, ANNA);
        await post(request, '/api/reservations', { slotId: slot.slotId, partySize: 2 });

        await dialog.getByRole('button', { name: 'Close slot', exact: true }).click();
        await expect(dialog.getByRole('alert'))
            .toHaveText('The reservations have changed. Review the updated list and confirm again.');
        await expect(affected(dialog, 'Anna Winden')).toBeVisible();
        await expect(dialog.getByRole('heading', { name: 'Close this slot?' })).toBeVisible();

        await dialog.getByRole('button', { name: 'Close slot', exact: true }).click();
        await expect(dialog.getByRole('heading', { name: 'Closure summary' })).toBeVisible();
    });
});
