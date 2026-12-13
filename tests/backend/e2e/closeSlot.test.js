import request from 'supertest';
import { execFileSync } from 'node:child_process';
import { beforeAll, describe, expect, it } from 'vitest';

const BACKEND_URL = 'http://localhost:3002';
const T1 = 1; // 4 seats
const T4 = 4; // 2 seats

beforeAll(async () => {
    execFileSync('node', ['db/init-db.js', '--reset'], { cwd: new URL('../../../backend', import.meta.url) });
    await import('../../../backend/index.js');
});

async function loginAs(email) {
    const agent = request.agent(BACKEND_URL);
    const res = await agent.post('/api/sessions').send({ email, password: 'password' });
    expect(res.status).toBe(201);
    return agent;
}

function at(dayOffset, hour) {
    const date = new Date();
    date.setDate(date.getDate() + dayOffset);
    date.setHours(hour, 0, 0, 0);
    return date.toISOString();
}

async function createSlot(employee, dayOffset, tableIds = [T1, T4]) {
    const created = await employee.post('/api/slots').send({
        startAt: at(dayOffset, 12),
        endAt: at(dayOffset, 13),
    });
    expect(created.status).toBe(201);

    const { slotId } = created.body;
    const assigned = await employee.post(`/api/slots/${slotId}/tables`).send({ tableIds });
    expect(assigned.status).toBe(201);
    return slotId;
}

async function getReservation(hiker, reservationId) {
    const res = await hiker.get('/api/reservations');
    expect(res.status).toBe(200);
    return res.body.find((r) => r.reservationId === reservationId);
}

describe('Close slot e2e', () => {
    it('enforces authentication, role permissions and input validation', async () => {
        const employee = await loginAs('employee@mountainhut.test');
        const hiker = await loginAs('anna@mountainhut.test');
        const warden = await loginAs('warden@mountainhut.test');
        const slotId = await createSlot(employee, 60);

        expect((await request(BACKEND_URL).put(`/api/slots/${slotId}/close`)).status).toBe(401);
        expect((await hiker.put(`/api/slots/${slotId}/close`)).status).toBe(403);
        expect((await employee.put(`/api/slots/${slotId}/close`)).status).toBe(403);
        expect((await warden.put('/api/slots/abc/close')).status).toBe(400);
        expect((await warden.put('/api/slots/999999/close')).status).toBe(404);

        const floor = await employee.get(`/api/slots/${slotId}/floor`);
        expect(floor.body.slot.isOpen).toBe(true);
    });

    it('allows the warden to close a slot and rejects repeated closure', async () => {
        const employee = await loginAs('employee@mountainhut.test');
        const warden = await loginAs('warden@mountainhut.test');
        const slotId = await createSlot(employee, 61);

        expect((await warden.put(`/api/slots/${slotId}/close`)).status).toBe(204);

        const floor = await employee.get(`/api/slots/${slotId}/floor`);
        expect(floor.status).toBe(200);
        expect(floor.body.slot.isOpen).toBe(false);

        const repeated = await warden.put(`/api/slots/${slotId}/close`);
        expect(repeated.status).toBe(409);
        expect(repeated.body.error).toBe('SLOT_ALREADY_CLOSED');
    });

    it('cancels confirmed reservations, releases seats and preserves reservation history', async () => {
        const employee = await loginAs('employee@mountainhut.test');
        const warden = await loginAs('warden@mountainhut.test');
        const anna = await loginAs('anna@mountainhut.test');
        const bruno = await loginAs('bruno@mountainhut.test');
        const slotId = await createSlot(employee, 62);
        const otherSlotId = await createSlot(employee, 63);

        const first = await anna.post('/api/reservations').send({
            slotId, partySize: 4,
            requirements: [{ peopleCount: 1, description: 'vegetarian', isAllergy: false }],
        });
        const second = await bruno.post('/api/reservations').send({ slotId, partySize: 2 });
        const other = await anna.post('/api/reservations').send({ slotId: otherSlotId, partySize: 2 });

        expect(first.status).toBe(201);
        expect(second.status).toBe(201);
        expect(other.status).toBe(201);

        const before = await getReservation(anna, first.body.reservationId);
        expect((await warden.put(`/api/slots/${slotId}/close`)).status).toBe(204);

        expect(await getReservation(anna, first.body.reservationId)).toEqual({
            ...before, status: 'cancelled', tableAllocation: [],
        });
        expect(await getReservation(bruno, second.body.reservationId)).toMatchObject({
            status: 'cancelled', partySize: 2, tableAllocation: [],
        });
        expect((await getReservation(anna, other.body.reservationId)).status).toBe('confirmed');

        const floor = await employee.get(`/api/slots/${slotId}/floor`);
        expect(floor.status).toBe(200);
        expect(floor.body.reservations).toEqual([]);
        for (const table of floor.body.tables) {
            expect(table.bookedSeats).toBe(0);
            expect(table.remainingSeats).toBe(table.seats);
        }
    });

    it('cancels waiting list reservations and pending offers', async () => {
        const employee = await loginAs('employee@mountainhut.test');
        const warden = await loginAs('warden@mountainhut.test');
        const anna = await loginAs('anna@mountainhut.test');
        const bruno = await loginAs('bruno@mountainhut.test');
        const edward = await loginAs('edward@mountainhut.test');
        const slotId = await createSlot(employee, 64, [T4]);

        const blocker = await bruno.post('/api/reservations').send({ slotId, partySize: 2 });
        expect(blocker.status).toBe(201);

        const offered = await anna.post('/api/reservations/waiting-list').send({ slotId, partySize: 2 });
        const waiting = await edward.post('/api/reservations/waiting-list').send({ slotId, partySize: 1 });
        expect(offered.status).toBe(201);
        expect(waiting.status).toBe(201);

        // Free the seats so the largest suitable party receives an offer.
        expect((await bruno.delete(`/api/reservations/${blocker.body.reservationId}`)).status).toBe(200);
        expect((await getReservation(anna, offered.body.reservationId)).status).toBe('offered');
        expect((await getReservation(edward, waiting.body.reservationId)).status).toBe('waiting');

        expect((await warden.put(`/api/slots/${slotId}/close`)).status).toBe(204);

        expect(await getReservation(anna, offered.body.reservationId)).toMatchObject({
            status: 'cancelled', tableAllocation: [], offer: null,
        });
        expect(await getReservation(edward, waiting.body.reservationId)).toMatchObject({
            status: 'cancelled', tableAllocation: [], offer: null,
        });

        const accepted = await anna.post(`/api/reservations/${offered.body.reservationId}/accept-offer`);
        expect(accepted.status).toBe(409);
        expect(accepted.body.error).toBe('OFFER_NOT_PENDING');
    });

    it('prevents new reservations and waiting list requests for closed slots', async () => {
        const employee = await loginAs('employee@mountainhut.test');
        const warden = await loginAs('warden@mountainhut.test');
        const anna = await loginAs('anna@mountainhut.test');
        const slotId = await createSlot(employee, 65);

        expect((await warden.put(`/api/slots/${slotId}/close`)).status).toBe(204);

        const booking = await anna.post('/api/reservations').send({ slotId, partySize: 2 });
        const walkIn = await employee.post('/api/reservations').send({
            slotId, partySize: 2, hiker: { name: 'Temporary Guest' },
        });
        const waiting = await anna.post('/api/reservations/waiting-list').send({ slotId, partySize: 2 });

        for (const res of [booking, walkIn, waiting]) {
            expect(res.status).toBe(409);
            expect(res.body.error).toBe('SLOT_CLOSED');
        }

        const availability = await anna.get(`/api/slots/${slotId}/availability`).query({ partySize: 2 });
        expect(availability.status).toBe(200);
        expect(availability.body).toMatchObject({ available: false, tableAllocation: [] });
    });

    it('excludes closed slots from the public meals page', async () => {
        const employee = await loginAs('employee@mountainhut.test');
        const warden = await loginAs('warden@mountainhut.test');
        const slotId = await createSlot(employee, 66);
        const date = new Date(at(66, 12)).toLocaleDateString('en-CA');

        expect((await employee.put(`/api/slots/${slotId}/menu`).send({ menu: 'Polenta' })).status).toBe(200);

        const before = await request(BACKEND_URL).get('/api/slots/meals').query({ date });
        expect(before.status).toBe(200);
        expect(before.body.some((slot) => slot.slotId === slotId)).toBe(true);

        expect((await warden.put(`/api/slots/${slotId}/close`)).status).toBe(204);

        const after = await request(BACKEND_URL).get('/api/slots/meals').query({ date });
        expect(after.status).toBe(200);
        expect(after.body.some((slot) => slot.slotId === slotId)).toBe(false);
        expect((await request(BACKEND_URL).get(`/api/slots/${slotId}/menu`)).status).toBe(404);
    });
});
