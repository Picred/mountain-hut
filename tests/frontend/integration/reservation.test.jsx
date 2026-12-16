import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

import { App } from '../../../frontend/src/App';

// The real app is rendered (App, routes, ReservationPage, Calendar, reservation_api): only the network is fake
const SERVER_URL = 'http://localhost:3001';
const ANNA = {
  user_id: 3,
  name: 'Anna Winden',
  email: 'anna@mountainhut.test',
  phone: '+393401234567',
  role: 'hiker',
};

// Only Date is faked, so the calendar always opens on November 2026; timers stay real
// It is 11:00: lunch at 12:00 is less than 2 hours away, dinner at 19:00 can still be booked
const TODAY = new Date(2026, 10, 11, 11, 0);
const DATE = '2026-11-11';
const at = (hour) => new Date(2026, 10, 11, hour, 0).toISOString();
const SLOTS = [
  {
    slotId: 1,
    startTime: at(12),
    endTime: at(14),
    availableSeats: 0,
    bookingAllowed: false,
    restrictionReason: 'Less than 2 hours',
  },
  {
    slotId: 2,
    startTime: at(19),
    endTime: at(21),
    availableSeats: 10,
    bookingAllowed: true,
    restrictionReason: null,
  },
];

let server;

// Fake backend: answers each "METHOD /path" with the configured { status, body }
function mockServer(routes) {
  server = vi.fn(async (url, { method = 'GET' } = {}) => {
    const path = url.replace(SERVER_URL, '').split('?')[0];
    // a route can also be a function, run at every call
    const route = routes[`${method} ${path}`] ?? { status: 404 };
    const { status = 200, body } = typeof route === 'function' ? route() : route;
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  });
  vi.stubGlobal('fetch', server);
}

const lastCall = (method, path) =>
  server.mock.calls.findLast(
    ([url, opts = {}]) =>
      url.startsWith(`${SERVER_URL}${path}`) && (opts.method ?? 'GET') === method,
  );

// Logged user on the reservation page, with the slots of DATE already loaded
async function openSlotsOfDate(user, reservationResponse, availabilityResponse) {
  mockServer({
    'GET /api/sessions/current': { body: ANNA },
    'GET /api/slots': { body: SLOTS },
    'GET /api/slots/2/availability': availabilityResponse,
    'POST /api/reservations': reservationResponse,
  });

  render(
    <MemoryRouter initialEntries={['/reservations']}>
      <App />
    </MemoryRouter>,
  );

  await user.click(await screen.findByRole('button', { name: DATE }));
  await screen.findByRole('button', { name: /19:00 – 21:00/ });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(TODAY);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// Without delays between keys: faster, the app sees the same events
const setupUser = () => userEvent.setup({ delay: null });

describe('Reservation flow', () => {
  it('books the chosen slot for the chosen party, keeping the form when the server refuses, and shows the assigned tables', async () => {
    const user = setupUser();
    const tableAllocation = [
      { tableId: 2, tableCode: 'T2', allocatedSeats: 4 },
      { tableId: 5, tableCode: 'T5', allocatedSeats: 2 },
    ];
    let attempts = 0;
    await openSlotsOfDate(
      user,
      // the first booking is refused, the second confirmed
      () =>
        ++attempts === 1
          ? { status: 409, body: { error: 'NO_AVAILABILITY' } }
          : {
              status: 201,
              body: {
                reservationId: 9,
                slotId: 2,
                partySize: 6,
                status: 'confirmed',
                tableAllocation,
              },
            },
      { status: 200, body: { slotId: 2, partySize: 6, available: true, tableAllocation } },
    );
    const checkButton = screen.getByRole('button', { name: 'Check availability' });

    expect(lastCall('GET', '/api/slots')[0]).toBe(`${SERVER_URL}/api/slots?date=${DATE}`);
    // lunch starts in less than 2 hours
    expect(screen.getByRole('button', { name: /12:00 – 14:00/ })).toBeDisabled();
    expect(screen.getByText('0 seats available')).toHaveClass('text-red-300');
    expect(screen.getByText('10 seats available')).toHaveClass('text-emerald-300');
    expect(checkButton).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /19:00 – 21:00/ }));
    for (let i = 0; i < 5; i++)
      await user.click(screen.getByRole('button', { name: 'Add one guest' }));
    await user.click(checkButton);

    expect(await screen.findByText('Table available for 6 guests')).toBeInTheDocument();
    expect(lastCall('GET', '/api/slots/2/availability')[0]).toBe(
      `${SERVER_URL}/api/slots/2/availability?partySize=6`,
    );

    // refused: the reason, no confirmation, the form can be used again
    await user.click(await screen.findByRole('button', { name: 'Reserve' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Not enough seats available for this party size.',
    );
    expect(
      screen.queryByRole('heading', { name: 'Reservation confirmed!' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check availability' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Check availability' }));
    await user.click(await screen.findByRole('button', { name: 'Reserve' }));

    expect(JSON.parse(lastCall('POST', '/api/reservations')[1].body)).toEqual({
      slotId: 2,
      partySize: 6,
      requirements: [],
    });
    expect(
      await screen.findByRole('heading', { name: 'Reservation confirmed!' }),
    ).toBeInTheDocument();
    expect(screen.getByText('#9')).toBeInTheDocument();
    expect(screen.getByText('T2 (4 seats), T5 (2 seats)')).toBeInTheDocument();
  });
});
