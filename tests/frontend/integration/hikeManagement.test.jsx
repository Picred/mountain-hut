import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { App } from '../../../frontend/src/App';

const ANNA = { user_id: 3, name: 'Anna Winden', email: 'anna@mountainhut.test', role: 'hiker' };
const CARL = {
  user_id: 2,
  name: 'Carl Smith',
  email: 'employee@mountainhut.test',
  role: 'employee',
};
const SERVER_URL = 'http://localhost:3001';
const future = (hours) => new Date(Date.now() + hours * 3600000).toISOString();
const hike = () => ({
  hikeId: 99,
  destination: 'Monte Viso',
  route: 'Via Pian del Re',
  scheduledDeparture: future(48),
  expectedArrival: future(54),
  passages: ['Pian del Re'],
  partySize: 2,
  members: [{ name: 'Marco', phone: null }],
  status: 'scheduled',
  createdAt: new Date().toISOString(),
});

function open(path, account, routes) {
  const handlers = {
    'GET /api/sessions/current': { body: account },
    'GET /api/hikes/late': { body: [] },
    'GET /api/hikes/missing': { body: [] },
    'GET /api/hikes/returned': { body: [] },
    'GET /api/reservations': { body: [] },
    ...routes,
  };
  const server = vi.fn(async (url, options = {}) => {
    const route =
      handlers[`${options.method ?? 'GET'} ${url.replace(SERVER_URL, '').split('?')[0]}`];
    const { status = 200, body } =
      typeof route === 'function' ? route(options) : (route ?? { status: 404 });
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  });
  vi.stubGlobal('fetch', server);
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
  return server;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Hike management', () => {
  it('updates the party and route, preserves unsaved fields after errors and cancels the planned hike', async () => {
    const user = userEvent.setup({ delay: null });
    let current = hike();
    let partyAttempts = 0;
    let updateAttempts = 0;
    const server = open('/my-hikes', ANNA, {
      'GET /api/hikes': () => ({ body: [current] }),
      'PUT /api/hikes/99/party': (options) => {
        if (partyAttempts++ === 0) return { status: 409, body: { error: 'HIKE_ALREADY_STARTED' } };
        current = { ...current, ...JSON.parse(options.body) };
        return { body: current };
      },
      'PATCH /api/hikes/99': (options) => {
        if (updateAttempts++ === 0) return { status: 409, body: { error: 'HIKE_TIME_CONFLICT' } };
        current = { ...current, ...JSON.parse(options.body) };
        return { body: current };
      },
      'PUT /api/hikes/99/confirm-arrival': () => {
        current = { ...current, status: 'cancelled' };
        return { body: { hikeId: 99, status: 'cancelled' } };
      },
    });

    const card = within(
      (await screen.findByRole('heading', { name: 'Hike #99' })).closest('article'),
    );
    await user.click(card.getByRole('button', { name: 'Edit party' }));
    fireEvent.change(card.getByRole('spinbutton', { name: /Party size/ }), {
      target: { value: '3' },
    });
    await user.click(card.getByRole('button', { name: '+ Add member' }));
    await user.type(card.getAllByPlaceholderText('Full name')[1], ' Luca ');
    await user.click(card.getByRole('button', { name: 'Save party' }));
    expect(
      await card.findByText('This hike has already started: its party can no longer be changed.'),
    ).toBeInTheDocument();
    expect(card.getAllByPlaceholderText('Full name')[1]).toHaveValue(' Luca ');
    await user.click(card.getByRole('button', { name: 'Save party' }));
    expect(await screen.findByText('The party of hike #99 has been updated.')).toBeInTheDocument();
    expect(card.getByText('Luca')).toBeInTheDocument();

    await user.click(card.getByRole('button', { name: 'Edit hike' }));
    await user.click(card.getByRole('button', { name: 'Save changes' }));
    expect(await card.findByText('Make at least one change before saving.')).toBeInTheDocument();
    await user.clear(card.getByLabelText('Route'));
    await user.type(card.getByLabelText('Route'), 'New route');
    await user.click(card.getByRole('button', { name: 'Save changes' }));
    expect(await card.findByText(/You already have another scheduled hike/)).toBeInTheDocument();
    expect(card.getByLabelText('Route')).toHaveValue('New route');
    await user.click(card.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Hike #99 has been updated.')).toBeInTheDocument();
    expect(card.getByText('New route')).toBeInTheDocument();

    await user.click(card.getByRole('button', { name: 'Cancel hike' }));
    expect(await screen.findByText('Hike #99 has been cancelled.')).toBeInTheDocument();
    expect(card.getByText('cancelled')).toBeInTheDocument();
    expect(card.queryByRole('button', { name: 'Edit party' })).not.toBeInTheDocument();

    const requests = (method, path) =>
      server.mock.calls
        .filter(([url, opts]) => url.endsWith(path) && opts.method === method)
        .map(([, opts]) => JSON.parse(opts.body));
    expect(requests('PUT', '/api/hikes/99/party')).toEqual(
      Array(2).fill({
        partySize: 3,
        members: [
          { name: 'Marco', phone: null },
          { name: 'Luca', phone: null },
        ],
      }),
    );
    expect(requests('PATCH', '/api/hikes/99')).toEqual([
      { route: 'New route' },
      { route: 'New route' },
    ]);
  });

  it('shows a service error loading active hikes and recovers on refresh', async () => {
    const user = userEvent.setup({ delay: null });
    let attempts = 0;
    open('/employee/hikes', CARL, {
      'GET /api/hikes/active': () =>
        attempts++ === 0
          ? { status: 500 }
          : {
              body: [
                {
                  ...hike(),
                  isOverdue: false,
                  hiker: { userId: 3, name: 'Anna Winden', phone: '123456789' },
                  hasEmergencyDetails: false,
                },
              ],
            },
    });
    expect(
      await screen.findByText(
        'A server error occurred while loading active hikes. Please try again.',
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByRole('heading', { name: 'Anna Winden' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Monte Viso')).toBeInTheDocument();
  });

  it('fills a hike from a template and displays a registration conflict before a successful retry', async () => {
    const user = userEvent.setup({ delay: null });
    let attempts = 0;
    const template = {
      templateId: 5,
      name: 'Monte Viso template',
      destination: 'Monte Viso',
      route: 'Via Pian del Re',
      passages: ['Pian del Re'],
    };
    const server = open('/hike-registration', ANNA, {
      'GET /api/hikes/templates': { body: [template] },
      'POST /api/hikes': (options) =>
        attempts++ === 0
          ? { status: 409, body: { error: 'HIKE_TIME_CONFLICT' } }
          : { status: 201, body: { hikeId: 99, status: 'scheduled', ...JSON.parse(options.body) } },
    });
    await screen.findByRole('option', { name: template.name });
    await user.selectOptions(screen.getByRole('combobox'), '5');
    expect(screen.getByLabelText('Destination')).toHaveValue(template.destination);
    expect(screen.getByLabelText('Route')).toHaveValue(template.route);
    expect(screen.getByPlaceholderText('Passage 1')).toHaveValue('Pian del Re');

    const localDateTime = (hours) => {
      const d = new Date(Date.now() + hours * 3600000);
      return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    };
    const departure = localDateTime(48);
    const arrival = localDateTime(56);
    fireEvent.change(screen.getByLabelText('Scheduled departure'), {
      target: { value: departure },
    });
    fireEvent.change(screen.getByLabelText('Expected arrival'), { target: { value: arrival } });
    await user.click(screen.getByRole('button', { name: 'Register hike', exact: true }));
    expect(await screen.findByText(/You already have another scheduled hike/)).toBeInTheDocument();
    expect(screen.getByLabelText('Destination')).toHaveValue(template.destination);

    await user.click(screen.getByRole('button', { name: 'Register hike', exact: true }));
    expect(await screen.findByRole('heading', { name: 'Hike registered!' })).toBeInTheDocument();
    const sent = server.mock.calls.filter(
      ([url, opts]) => url.endsWith('/api/hikes') && opts.method === 'POST',
    );
    expect(JSON.parse(sent.at(-1)[1].body)).toEqual({
      destination: template.destination,
      route: template.route,
      passages: template.passages,
      scheduledDeparture: new Date(departure).toISOString(),
      expectedArrival: new Date(arrival).toISOString(),
      partySize: 1,
      members: [],
    });
  });
});
