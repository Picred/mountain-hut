import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../backend/services/emailService.js', () => ({
    sendEmail: vi.fn(),
}));

import { sendEmail } from '../../../backend/services/emailService.js';
import {
    buildSlotChangesEmail,
    notifySlotChanges,
} from '../../../backend/services/slotChangesNotification.js';

beforeEach(() => {
    vi.clearAllMocks();
});

afterEach(() => {
    vi.restoreAllMocks();
});

const baseBooking = {
    reservationId: 17,
    name: 'Anna Winden',
    email: 'anna@mountainhut.test',
    status: 'confirmed',
    previousStartAt: '2028-06-10T12:00:00.000Z',
    previousEndAt: '2028-06-10T14:00:00.000Z',
    startAt: '2028-06-10T12:30:00.000Z',
    endAt: '2028-06-10T14:30:00.000Z',
    partySize: 4,
};

describe('buildSlotChangesEmail', () => {
    it('builds subject, text, and html for a confirmed reservation', () => {
        const result = buildSlotChangesEmail(baseBooking);

        expect(result.subject).toBe('Mountain Hut - Meal slot time changed #17');
        expect(result.text).toContain('Hello Anna Winden,');
        expect(result.text).toContain('Booking reference: #17');
        expect(result.text).toContain('Party size: 4');
        expect(result.text).toContain(
            'Your reservation remains confirmed. No further confirmation is required.'
        );
        expect(result.text).not.toContain('Accept by:');

        expect(result.html).toContain('<p>Hello Anna Winden,</p>');
        expect(result.html).toContain('#17');
        expect(result.html).toContain(
            'Your reservation remains confirmed. No further confirmation is required.'
        );
        expect(result.html).not.toContain('Accept by');
    });

    it('includes accept-by deadline and offer instructions for an offered reservation with expiresAt', () => {
        const result = buildSlotChangesEmail({
            ...baseBooking,
            status: 'offered',
            expiresAt: '2028-06-09T18:00:00.000Z',
        });

        expect(result.text).toContain('Accept by:');
        expect(result.text).toContain(
            'Your offer remains valid. Please accept it before the indicated deadline.'
        );
        expect(result.html).toContain('Accept by');
        expect(result.html).toContain(
            'Your offer remains valid. Please accept it before the indicated deadline.'
        );
    });

    it('omits accept-by deadline for an offered reservation without expiresAt', () => {
        const result = buildSlotChangesEmail({
            ...baseBooking,
            status: 'offered',
        });

        expect(result.text).not.toContain('Accept by:');
        expect(result.text).toContain(
            'Your offer remains valid. Please accept it before the indicated deadline.'
        );
    });

    it('escapes HTML special characters in the hiker name', () => {
        const result = buildSlotChangesEmail({
            ...baseBooking,
            name: 'Anna <script>alert(1)</script> & Co',
        });

        expect(result.html).toContain('Anna &lt;script&gt;alert(1)&lt;/script&gt; &amp; Co');
        expect(result.html).not.toContain('<script>');
    });
});

describe('notifySlotChanges', () => {
    it('completes when sending emails for multiple bookings', async () => {
        sendEmail.mockResolvedValue({});

        await expect(
            notifySlotChanges([
                baseBooking,
                { ...baseBooking, reservationId: 18, email: 'marco@mountainhut.test' },
            ])
        ).resolves.toBeUndefined();
    });

    it('completes when bookings is empty', async () => {
        await expect(notifySlotChanges([])).resolves.toBeUndefined();
    });

    it('does not throw when sending an email fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        sendEmail
            .mockRejectedValueOnce(new Error('SMTP unavailable'))
            .mockResolvedValueOnce({});

        await expect(
            notifySlotChanges([
                baseBooking,
                { ...baseBooking, reservationId: 18, email: 'marco@mountainhut.test' },
            ])
        ).resolves.toBeUndefined();
    });
});
