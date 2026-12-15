import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

import { App } from '../../../frontend/src/App';

// The real app is rendered (App, routes, Navbar, forms, authAPI): only the network is fake
const SERVER_URL = 'http://localhost:3001';
const ANNA = {
  user_id: 3,
  name: 'Anna Winden',
  email: 'anna@mountainhut.test',
  phone: '+393401234567',
  role: 'hiker',
};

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

const renderApp = (path = '/') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );

const calls = (method, path) =>
  server.mock.calls.filter(
    ([url, opts = {}]) => url === `${SERVER_URL}${path}` && (opts.method ?? 'GET') === method,
  );

const navbar = () => within(screen.getByRole('banner'));

// Logged out: the Navbar shows the Login button; logged in: the user's name and the Logout button
async function expectLoggedInAs(name) {
  expect(await navbar().findByText(name)).toBeInTheDocument();
  expect(navbar().getByRole('button', { name: 'Logout' })).toBeInTheDocument();
}

async function expectLoggedOut() {
  expect((await navbar().findAllByRole('button', { name: 'Login' })).length).toBeGreaterThan(0);
  expect(navbar().queryByRole('button', { name: 'Logout' })).not.toBeInTheDocument();
}

async function logIn(user) {
  // cleared first, so a second attempt does not append to the first one
  await user.clear(screen.getByPlaceholderText('mario@example.com'));
  await user.type(screen.getByPlaceholderText('mario@example.com'), ANNA.email);
  await user.clear(screen.getByPlaceholderText('••••••••'));
  await user.type(screen.getByPlaceholderText('••••••••'), 'password');
  await user.click(screen.getByRole('button', { name: 'Log in' }));
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Without delays between keys: faster, the app sees the same events
const setupUser = () => userEvent.setup({ delay: null });

describe('Authentication flow', () => {
  it('restores the session of an already logged user on load and logs out from the Navbar', async () => {
    const user = setupUser();
    mockServer({
      'GET /api/sessions/current': { body: ANNA },
      'DELETE /api/sessions/current': { status: 204 },
    });
    renderApp();
    await expectLoggedInAs('Anna Winden');

    await user.click(navbar().getByRole('button', { name: 'Logout' }));

    await expectLoggedOut();
    expect(calls('DELETE', '/api/sessions/current')).toHaveLength(1);
  });

  it('shows the server error for wrong credentials, then logs in and goes back to the homepage', async () => {
    const user = setupUser();
    let attempts = 0;
    mockServer({
      'GET /api/sessions/current': { status: 401 },
      // the first attempt is refused
      'POST /api/sessions': () =>
        ++attempts === 1
          ? { status: 401, body: { error: 'Invalid email or password.' } }
          : { status: 201, body: ANNA },
    });
    renderApp('/login');

    await logIn(user);

    expect(await screen.findByText('Invalid email or password.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log in' })).toBeInTheDocument();
    await expectLoggedOut();

    await logIn(user);

    await expectLoggedInAs('Anna Winden');
    expect(
      await screen.findByRole('heading', { name: 'Welcome to Mountain Hut' }),
    ).toBeInTheDocument();
    expect(calls('POST', '/api/sessions').map(([, opts]) => JSON.parse(opts.body))).toEqual([
      { email: ANNA.email, password: 'password' },
      { email: ANNA.email, password: 'password' },
    ]);
  });

  it('registers a new user and logs them in', async () => {
    const user = setupUser();
    const mario = {
      user_id: 6,
      name: 'Mario Rossi',
      email: 'mario@example.com',
      phone: '3331234567',
      role: 'hiker',
    };
    mockServer({
      'GET /api/sessions/current': { status: 401 },
      'POST /api/users': { status: 201, body: mario },
    });
    renderApp('/register');

    await user.type(screen.getByPlaceholderText('Mario Rossi'), 'Mario Rossi');
    await user.type(screen.getByPlaceholderText('mario@example.com'), 'mario@example.com');
    await user.type(screen.getAllByPlaceholderText('333 1234567')[0], '3331234567');
    await user.type(screen.getByPlaceholderText('••••••••'), 'secret1');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    await expectLoggedInAs('Mario Rossi');
    expect(calls('POST', '/api/users')).toHaveLength(1);
  });

  it('allows a guest to check availability, then log in and return to the reservation page', async () => {
    const user = setupUser();
    mockServer({
      'GET /api/sessions/current': { status: 401 },
      'POST /api/sessions': { status: 201, body: ANNA },
      'GET /api/slots': {
        body: [
          {
            slotId: 1,
            startTime: '12:00',
            endTime: '13:00',
            availableSeats: 4,
            bookingAllowed: true,
          },
        ],
      },
      'GET /api/slots/1/availability': {
        body: {
          slotId: 1,
          partySize: 1,
          available: true,
          tableAllocation: [{ tableId: 1, tableCode: 'T1', allocatedSeats: 1 }],
        },
      },
    });
    renderApp('/reservations');

    expect(await screen.findByRole('heading', { name: 'Reserve your table' })).toBeInTheDocument();
    await expectLoggedOut();

    const today = new Date();
    const dateKey = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, '0'),
      String(today.getDate()).padStart(2, '0'),
    ].join('-');
    await user.click(screen.getByRole('button', { name: dateKey }));
    await user.click(await screen.findByRole('button', { name: /12:00.*13:00/ }));
    await user.click(screen.getByRole('button', { name: 'Check availability' }));
    expect(await screen.findByText('Table available for 1 guest')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Log in to reserve' }));
    expect(await screen.findByRole('button', { name: 'Log in' })).toBeInTheDocument();
    await logIn(user);

    await expectLoggedInAs('Anna Winden');
    expect(await screen.findByRole('heading', { name: 'Reserve your table' })).toBeInTheDocument();
  });
});
