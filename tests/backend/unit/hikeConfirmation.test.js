import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../backend/services/emailService.js', () => ({
  sendEmail: vi.fn(),
}));

import { sendEmail } from '../../../backend/services/emailService.js';
import {
  buildHikeConfirmationEmail,
  sendHikeConfirmation,
} from '../../../backend/services/hikeConfirmation.js';

const baseHike = {
  hikeId: 42,
  destination: 'Monte Bianco',
  route: 'North Ridge',
  scheduledDeparture: '2026-07-15T07:30:00.000Z',
  expectedArrival: '2026-07-15T16:00:00.000Z',
  passages: ['Refuge A', 'Col B'],
  partySize: 3,
  members: [
    { name: 'Luca Rossi', phone: '+39 333 1112222' },
    { name: 'Marco Bianchi', phone: null },
  ],
  hiker: {
    name: 'Elena Verdi',
    email: 'elena@mountainhut.test',
  },
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('buildHikeConfirmationEmail', () => {
  it('builds subject, text, and html for a complete hike plan (happy path)', () => {
    const email = buildHikeConfirmationEmail(baseHike);

    expect(email.subject).toBe('Mountain Hut - Hike registration confirmation #42');
    expect(email.text).toContain('Hello Elena Verdi,');
    expect(email.text).toContain('Hike reference: #42');
    expect(email.text).toContain('Destination: Monte Bianco');
    expect(email.text).toContain('Route: North Ridge');
    expect(email.text).toContain('Passage points: Refuge A → Col B');
    expect(email.text).toContain('Party size: 3');
    expect(email.text).toContain(
      'Other party members: Luca Rossi (+39 333 1112222); Marco Bianchi',
    );
    expect(email.html).toContain('<p>Hello Elena Verdi,</p>');
    expect(email.html).toContain('Monte Bianco');
  });

  it('uses fallback labels when passages and members are empty (borderline)', () => {
    const email = buildHikeConfirmationEmail({
      ...baseHike,
      passages: [],
      partySize: 1,
      members: [],
    });

    expect(email.text).toContain('Passage points: None');
    expect(email.text).toContain('Other party members: None specified');
  });

  it('escapes HTML special characters in hiker name and hike details (extreme)', () => {
    const email = buildHikeConfirmationEmail({
      ...baseHike,
      destination: 'Peak <A> & "B"',
      hiker: { ...baseHike.hiker, name: '<script>alert(1)</script>' },
    });

    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(email.html).toContain('Peak &lt;A&gt; &amp; &quot;B&quot;');
  });
});

describe('sendHikeConfirmation', () => {
  it('does not throw when sending the confirmation email fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    sendEmail.mockRejectedValue(new Error('SMTP unavailable'));

    await expect(sendHikeConfirmation(baseHike)).resolves.toBeUndefined();
  });
});
