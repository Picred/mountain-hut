import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../backend/models/dao/slotDAO.js', () => ({
    listAffectedReservationsBySlotId: vi.fn(),
}));

import { listAffectedReservationsBySlotId } from '../../../backend/models/dao/slotDAO.js';
import { getAffectedReservations } from '../../../backend/services/affectedReservations.js';
import BadRequestError from '../../../backend/models/errors/BadRequestError.js';

beforeEach(() => {
    vi.clearAllMocks();
});

describe('getAffectedReservations', () => {
    it('returns the active reservations for a valid slot id', async () => {
        const reservations = [
            { reservationId: 12, slotId: 7, status: 'confirmed' },
            { reservationId: 13, slotId: 7, status: 'waiting' },
        ];
        listAffectedReservationsBySlotId.mockResolvedValue(reservations);

        await expect(getAffectedReservations(7)).resolves.toEqual(reservations);
    });

    it.each([0, -1, 1.5, '7'])('rejects invalid slot id %s', async (slotId) => {
        await expect(getAffectedReservations(slotId)).rejects.toBeInstanceOf(BadRequestError);
    });

    it('propagates errors retrieving affected reservations', async () => {
        const error = new Error('Database unavailable');
        listAffectedReservationsBySlotId.mockRejectedValue(error);

        await expect(getAffectedReservations(7)).rejects.toBe(error);
    });
});
