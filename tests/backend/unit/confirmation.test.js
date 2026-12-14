import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../backend/models/dao/confirmationDAO.js', () => ({
    getBookingConfirmationData: vi.fn(),
}));

vi.mock('../../../backend/services/emailService.js', () => ({
    sendEmail: vi.fn(),
}));

import { getBookingConfirmationData } from '../../../backend/models/dao/confirmationDAO.js';
import { sendEmail } from '../../../backend/services/emailService.js';
import { sendCancellationConfirmation } from '../../../backend/services/confirmation.js';

beforeEach(() => {
    vi.clearAllMocks();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('sendCancellationConfirmation', () => {
    it('does not throw when sending the closure cancellation email fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        getBookingConfirmationData.mockResolvedValue({
            reservationId: 17,
            hikerName: 'Anna Winden',
            hikerEmail: 'anna@mountainhut.test',
            startAt: '2028-06-10T12:00:00.000Z',
            endAt: '2028-06-10T14:00:00.000Z',
            partySize: 2,
        });
        sendEmail.mockRejectedValue(new Error('SMTP unavailable'));

        await expect(sendCancellationConfirmation(
            17,
            true,
            'The meal slot has been closed due to service unavailability.',
        )).resolves.toBeUndefined();
    });
});
