import { describe, it, expect } from 'vitest';
import { readResponse } from '../../../frontend/src/api/booking_api.js';

const conflict = (error) => ({ ok: false, status: 409, json: async () => ({ error }) });

describe('readResponse - waiting list errors', () => {
  it.each([
    [
      'SEATS_AVAILABLE',
      'There are available seats for this party size. Use a regular reservation instead.',
    ],
    [
      'OFFER_NOT_PENDING',
      'This offer is no longer pending. It may have been accepted or cancelled.',
    ],
    ['OFFER_EXPIRED', 'This offer has expired. The deadline has passed or the slot has started.'],
  ])('explains %s to the hiker', async (error, message) => {
    await expect(readResponse(conflict(error))).rejects.toThrow(message);
  });
});
