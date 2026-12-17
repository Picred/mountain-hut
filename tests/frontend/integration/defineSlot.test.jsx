import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, within, waitFor, fireEvent } from '@testing-library/react';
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
const CARL = {
  user_id: 1,
  name: 'Carl Smith',
  email: 'employee@mountainhut.test',
  phone: '+390000000000',
  role: 'employee',
};

let server;

// Fake backend: answers each "METHOD /path" with the configured { status, body }.
// A route can also be a function returning { status, body }: it runs at every call,
// so the answer of a GET can change after a POST.
function mockServer(routes) {
  server = vi.fn(async (url, { method = 'GET' } = {}) => {
    const path = url.replace(SERVER_URL, '').split('?')[0];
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

// Calls with that exact method and path (no query string)
const calls = (method, path) =>
  server.mock.calls.filter(
    ([url, opts = {}]) => url === `${SERVER_URL}${path}` && (opts.method ?? 'GET') === method,
  );

// Calls whose URL starts with the path (needed when there is a query string)
const callsTo = (path) =>
  server.mock.calls.filter(([url]) => url.startsWith(`${SERVER_URL}${path}`));

const navbar = () => within(screen.getByRole('banner'));

// Logged out: the Navbar shows the Login button; logged in: the user's name and the Logout button
async function expectLoggedInAs(name) {
  expect(await navbar().findByText(name)).toBeInTheDocument();
  expect(navbar().getByRole('button', { name: 'Logout' })).toBeInTheDocument();
}

// Fills the login form with the given account (Anna by default)
async function logIn(user, account = ANNA) {
  await user.type(screen.getByPlaceholderText('mario@example.com'), account.email);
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

describe('Access to the employee area', () => {
  it('keeps logged out users and hikers out of the capacity page, and shows the hiker its own Navbar', async () => {
    mockServer({ 'GET /api/sessions/current': { status: 401 } });
    renderApp('/capacity');
    // logged out: sent to the login
    expect(await screen.findByRole('button', { name: 'Log in' })).toBeInTheDocument();
    cleanup();

    mockServer({ 'GET /api/sessions/current': { body: ANNA } });
    renderApp('/capacity');
    // hiker: sent back to the homepage, with the booking button and without the capacity link
    expect(
      await screen.findByRole('heading', { name: 'Welcome to Mountain Hut' }),
    ).toBeInTheDocument();
    await expectLoggedInAs('Anna Winden');
    expect(navbar().getByRole('button', { name: /reserve a table/i })).toBeInTheDocument();
    expect(navbar().queryByRole('button', { name: 'Capacity Management' })).not.toBeInTheDocument();
    expect(callsTo('/api/slots/capacity')).toHaveLength(0);
  });

  it('shows the employee the capacity link and the employee reservation page instead of the booking button', async () => {
    mockServer({ 'GET /api/sessions/current': { body: CARL } });

    renderApp('/reservations');

    expect(
      await screen.findByRole('heading', { name: 'New reservation for a hiker' }),
    ).toBeInTheDocument();
    await expectLoggedInAs('Carl Smith');
    expect(navbar().getByRole('button', { name: 'Capacity Management' })).toBeInTheDocument();
    expect(navbar().queryByRole('button', { name: /reserve a table/i })).not.toBeInTheDocument();
    expect(callsTo('/api/slots')).toHaveLength(0);
  });

  it('logs in an employee and shows the employee Navbar', async () => {
    const user = userEvent.setup({ delay: null });
    mockServer({
      'GET /api/sessions/current': { status: 401 },
      'POST /api/sessions': { status: 201, body: CARL },
    });
    renderApp('/login');

    await logIn(user, CARL);

    await expectLoggedInAs('Carl Smith');
    expect(navbar().getByRole('button', { name: 'Capacity Management' })).toBeInTheDocument();
    expect(JSON.parse(calls('POST', '/api/sessions')[0][1].body)).toEqual({
      email: CARL.email,
      password: 'password',
    });
  });
});

// ---- Capacity management page ----
const NOON = '12:00 – 13:00';
const EVENING = '19:00 – 21:00';

const T1 = { tableId: 1, code: 'T1', seats: 4 };
const T2 = { tableId: 2, code: 'T2', seats: 4 };
const T3 = { tableId: 3, code: 'T3', seats: 6 };

// Local time, like the page: the slot shows exactly the hour written here
const at = (hour, day = 15) => new Date(2030, 0, day, hour).toISOString();

const slot = (slotId, from, to, tables = [], day = 15) => ({
  slotId,
  startAt: at(from, day),
  endAt: at(to, day),
  hasTables: tables.length > 0,
  totalSeats: tables.reduce((sum, t) => sum + t.seats, 0),
  tables,
});

// The card (<article>) of the slot with that time label
const slotCard = (time) => within(screen.getByText(time).closest('article'));

describe('Capacity management page', () => {
  let slots;
  let tables;

  // The page opens on "today". Faking only Date (timers stay real) lets us put slots on that day
  // and makes the "must start in the future" rule predictable: it is 15 Jan 2030, 09:00.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2030, 0, 15, 9, 0));
    slots = [];
    tables = [T1, T2, T3];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // GETs read the current `slots` / `tables`, so a POST can change what the next GET returns
  async function openCapacityPage(extraRoutes = {}) {
    mockServer({
      'GET /api/sessions/current': { body: CARL },
      'GET /api/slots/capacity': () => ({ body: slots }),
      'GET /api/tables': () => ({ body: tables }),
      ...extraRoutes,
    });
    renderApp('/capacity');
    await screen.findByRole('heading', { name: 'Capacity Management' });
    await waitFor(() => expect(screen.queryByText('Loading slots...')).not.toBeInTheDocument());
  }

  // Answers the first call with the first response, the next ones with the second
  const failThenSucceed = (failure, success) => {
    let failed = false;
    return () => {
      if (failed) return success();
      failed = true;
      return failure;
    };
  };

  it('shows the slots of the selected day with their configuration and tables', async () => {
    const user = userEvent.setup({ delay: null });
    slots = [slot(1, 12, 13, [T1, T3]), slot(2, 19, 21), slot(3, 10, 11, [], 16)];
    await openCapacityPage();

    // the slot of the 16th is not shown
    expect(screen.getByText('2 slots defined')).toBeInTheDocument();
    expect(screen.queryByText('10:00 – 11:00')).not.toBeInTheDocument();
    expect(slotCard(NOON).getByText('Table set configured')).toBeInTheDocument();
    expect(slotCard(NOON).getByText(/2 tables.*10 seats/)).toBeInTheDocument();
    expect(slotCard(EVENING).getByText('No tables assigned')).toBeInTheDocument();
    expect(callsTo('/api/slots/capacity')).toHaveLength(1);
    expect(calls('GET', '/api/tables')).toHaveLength(1);

    const card = slotCard(NOON);
    await user.click(card.getByRole('button', { name: 'View Tables' }));
    expect(card.getByRole('heading', { name: 'Assigned Tables' })).toBeInTheDocument();
    expect(card.getByText('T1')).toBeInTheDocument();
    expect(card.getByText('4 seats')).toBeInTheDocument();
    expect(card.getByText('T3')).toBeInTheDocument();
    expect(card.getByText('6 seats')).toBeInTheDocument();
    await user.click(card.getByRole('button', { name: 'Close' }));
    expect(card.queryByRole('heading', { name: 'Assigned Tables' })).not.toBeInTheDocument();
  });

  it('shows the empty state of a day without slots and an error when the slots cannot be loaded', async () => {
    await openCapacityPage();
    expect(screen.getByRole('heading', { name: 'No slots for this day' })).toBeInTheDocument();
    expect(screen.getByText('0 slots defined')).toBeInTheDocument();
    cleanup();

    await openCapacityPage({ 'GET /api/slots/capacity': { status: 500 } });
    expect(await screen.findByText('Unable to retrieve slots')).toBeInTheDocument();
  });

  it('creates a slot, checking its times first and showing the conflicts the server finds', async () => {
    const user = userEvent.setup({ delay: null });
    // type="time" inputs: fireEvent.change is more reliable than typing key by key
    const fillSlotForm = (start, end) => {
      fireEvent.change(screen.getByLabelText('Start Time'), { target: { value: start } });
      fireEvent.change(screen.getByLabelText('End Time'), { target: { value: end } });
    };
    const createSlot = async (start, end) => {
      fillSlotForm(start, end);
      await user.click(screen.getByRole('button', { name: 'Create Slot' }));
    };
    await openCapacityPage({
      // first an overlap, then the slot is created
      'POST /api/slots': failThenSucceed({ status: 409, body: { error: 'SLOT_OVERLAP' } }, () => {
        slots = [slot(1, 12, 13)];
        return { status: 201, body: slots[0] };
      }),
    });

    // Cancel closes the form without sending anything
    await user.click(screen.getByRole('button', { name: 'Create New Slot' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Start Time')).not.toBeInTheDocument();

    // invalid times: an error and nothing sent
    await user.click(screen.getByRole('button', { name: 'Create New Slot' }));
    await createSlot('13:00', '12:00');
    expect(await screen.findByText('End time must be after start time.')).toBeInTheDocument();
    await createSlot('08:00', '10:00');
    expect(await screen.findByText('The slot must start in the future.')).toBeInTheDocument();
    expect(calls('POST', '/api/slots')).toHaveLength(0);

    // the server finds an overlap: a friendly message, the form stays open
    await createSlot('12:00', '13:00');
    expect(
      await screen.findByText('This time slot overlaps with an existing slot.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Start Time')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Create Slot' }));
    expect(await screen.findByText(NOON)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByLabelText('Start Time')).not.toBeInTheDocument());
    expect(calls('POST', '/api/slots').map(([, opts]) => JSON.parse(opts.body))).toEqual([
      { startAt: at(12), endAt: at(13) },
      { startAt: at(12), endAt: at(13) },
    ]);
  });

  it('assigns the selected tables to an empty slot, explaining a refused set', async () => {
    const user = userEvent.setup({ delay: null });
    slots = [slot(1, 12, 13)];
    await openCapacityPage({
      'POST /api/slots/1/tables': failThenSucceed(
        { status: 400, body: { error: 'DUPLICATE_TABLE_CODE' } },
        () => {
          slots = [slot(1, 12, 13, [T1, T3])];
          return { status: 201, body: slots[0] };
        },
      ),
    });
    const card = slotCard(NOON);

    await user.click(card.getByRole('button', { name: 'Assign Tables' }));
    expect(card.getByRole('button', { name: 'Save Tables' })).toBeDisabled();
    await user.click(card.getByRole('checkbox', { name: /^T1/ }));
    await user.click(card.getByRole('checkbox', { name: /^T2/ }));
    await user.click(card.getByRole('button', { name: 'Save Tables' }));

    expect(
      await card.findByText('You cannot assign two tables with the same code to the same slot.'),
    ).toBeInTheDocument();
    expect(card.getByText('No tables assigned')).toBeInTheDocument();

    await user.click(card.getByRole('checkbox', { name: /^T2/ }));
    await user.click(card.getByRole('checkbox', { name: /^T3/ }));
    await user.click(card.getByRole('button', { name: 'Save Tables' }));

    expect(await card.findByText('Table set configured')).toBeInTheDocument();
    expect(JSON.parse(calls('POST', '/api/slots/1/tables').at(-1)[1].body)).toEqual({
      tableIds: [1, 3],
    });
  });

  it('tells the employee when there are no tables to assign and no configured slot to copy from', async () => {
    const user = userEvent.setup({ delay: null });
    slots = [slot(1, 12, 13)];
    tables = [];
    await openCapacityPage();
    const card = slotCard(NOON);

    await user.click(card.getByRole('button', { name: 'Assign Tables' }));
    expect(card.getByText('No tables available.')).toBeInTheDocument();
    expect(card.getByRole('button', { name: 'Save Tables' })).toBeDisabled();

    await user.click(card.getByRole('button', { name: 'Copy Tables' }));
    expect(card.getByText('No configured source slots available.')).toBeInTheDocument();
  });

  it('copies the tables of a configured slot, showing the server error of a failed copy', async () => {
    const user = userEvent.setup({ delay: null });
    slots = [slot(1, 12, 13, [T1, T2]), slot(2, 19, 21)];
    await openCapacityPage({
      'POST /api/slots/2/copy-tables': failThenSucceed(
        { status: 409, body: { error: 'SLOT_HAS_RESERVATIONS' } },
        () => {
          slots = [slots[0], slot(2, 19, 21, [T1, T2])];
          return { status: 201, body: slots[1] };
        },
      ),
    });
    const card = slotCard(EVENING);

    await user.click(card.getByRole('button', { name: 'Assign Tables' }));
    await user.click(card.getByRole('button', { name: 'Copy Tables' })); // mode tab
    expect(card.getByRole('option', { name: /12:00 \| 2 tables/ })).toBeInTheDocument();

    // in copy mode two buttons are called "Copy Tables": the tab and the action (the last one)
    const copyButton = () => card.getAllByRole('button', { name: 'Copy Tables' }).at(-1);
    expect(copyButton()).toBeDisabled();
    await user.selectOptions(card.getByRole('combobox'), '1');
    await user.click(copyButton());

    expect(await card.findByText('SLOT_HAS_RESERVATIONS')).toBeInTheDocument();
    expect(card.getByText('No tables assigned')).toBeInTheDocument();

    await user.click(copyButton());

    expect(await card.findByText('Table set configured')).toBeInTheDocument();
    expect(JSON.parse(calls('POST', '/api/slots/2/copy-tables').at(-1)[1].body)).toEqual({
      fromSlotId: 1,
    });
  });

  it('creates a table and adds it to the selectable list, rejecting blank codes and existing tables', async () => {
    const user = userEvent.setup({ delay: null });
    slots = [slot(1, 12, 13)];
    await openCapacityPage({
      'POST /api/tables': failThenSucceed(
        { status: 409, body: { error: 'TABLE_ALREADY_EXISTS' } },
        () => {
          const created = { tableId: 9, code: 'T9', seats: 4 };
          tables = [...tables, created];
          return { status: 201, body: created };
        },
      ),
    });
    const card = slotCard(NOON);
    // The labels of this form are not linked to the inputs, so the fields are found by placeholder
    const code = () => card.getByPlaceholderText('e.g. T1');
    const fillTable = async (text, seats) => {
      await user.clear(code());
      await user.type(code(), text);
      await user.clear(card.getByPlaceholderText('e.g. 4'));
      await user.type(card.getByPlaceholderText('e.g. 4'), seats);
      await user.click(card.getByRole('button', { name: 'Create Table' }));
    };

    await user.click(card.getByRole('button', { name: 'Assign Tables' }));
    // Cancel closes the form: two buttons are called "Cancel" (the slot toggle and the table form), the last one is the form's
    await user.click(card.getByRole('button', { name: '+ Create New Table' }));
    await user.click(card.getAllByRole('button', { name: 'Cancel' }).at(-1));
    expect(card.queryByPlaceholderText('e.g. T1')).not.toBeInTheDocument();

    await user.click(card.getByRole('button', { name: '+ Create New Table' }));
    await fillTable('   ', '4');
    expect(
      await card.findByText('Table code must contain between 1 and 20 characters.'),
    ).toBeInTheDocument();
    expect(calls('POST', '/api/tables')).toHaveLength(0);

    // already in the catalogue: a message, the form stays open
    await fillTable('T1', '4');
    expect(
      await card.findByText('A table with this code and number of seats already exists.'),
    ).toBeInTheDocument();
    expect(code()).toBeInTheDocument();

    await fillTable('T9', '4');
    expect(await card.findByRole('checkbox', { name: /^T9/ })).toBeChecked();
    expect(card.queryByPlaceholderText('e.g. T1')).not.toBeInTheDocument();
    expect(JSON.parse(calls('POST', '/api/tables').at(-1)[1].body)).toEqual({
      code: 'T9',
      seats: 4,
    });
  });
  it('creates a new table while modifying a configured slot and saves the full selected set', async () => {
    const user = userEvent.setup({ delay: null });
    const booked = { bookedSeats: 2, temporarilyReservedSeats: 0, remainingSeats: 2 };
    slots = [{ ...slot(1, 12, 13, [T1]), ...booked }];
    const T9 = { tableId: 9, code: 'T9', seats: 4 };
    await openCapacityPage({
      'POST /api/tables': () => {
        tables = [...tables, T9];
        return { status: 201, body: T9 };
      },
      'PATCH /api/slots/1': failThenSucceed(
        { status: 409, body: { error: 'INSUFFICIENT_CAPACITY' } },
        () => {
          slots = [{ ...slot(1, 12, 13, [T1, T9]), ...booked, remainingSeats: 6 }];
          return { body: slots[0] };
        },
      ),
    });

    const card = slotCard(NOON);
    await user.click(card.getByRole('button', { name: 'Modify slot' }));
    expect(card.getByLabelText('Start Time')).toHaveValue('12:00');
    expect(card.getByRole('checkbox', { name: /^T1/ })).toBeChecked();
    expect(card.getByRole('checkbox', { name: /^T2/ })).not.toBeChecked();

    await user.click(card.getByRole('button', { name: '+ Create New Table' }));
    await user.type(card.getByPlaceholderText('e.g. T1'), 'T9');
    await user.type(card.getByPlaceholderText('e.g. 4'), '4');
    await user.click(card.getByRole('button', { name: 'Create Table' }));
    expect(await card.findByRole('checkbox', { name: /^T9/ })).toBeChecked();
    expect(card.getByRole('checkbox', { name: /^T1/ })).toBeChecked();

    await user.click(card.getByRole('button', { name: 'Save Changes' }));
    expect(
      await card.findByText(
        'The selected tables do not have enough seats for the existing reservations.',
      ),
    ).toBeInTheDocument();
    expect(card.getByRole('checkbox', { name: /^T9/ })).toBeChecked();

    await user.click(card.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() =>
      expect(card.queryByRole('button', { name: 'Save Changes' })).not.toBeInTheDocument(),
    );
    expect(card.getByText(/2 tables.*8 seats/)).toBeInTheDocument();
    expect(card.getByText('2 booked')).toBeInTheDocument();
    expect(card.getByText('6 available')).toBeInTheDocument();
    expect(calls('PATCH', '/api/slots/1').map(([, opts]) => JSON.parse(opts.body))).toEqual([
      { startAt: at(12), endAt: at(13), tableIds: [1, 9] },
      { startAt: at(12), endAt: at(13), tableIds: [1, 9] },
    ]);
  });

  it('reuses a previous menu, handles save errors and removes the saved menu', async () => {
    const user = userEvent.setup({ delay: null });
    slots = [slot(1, 12, 13, [T1])];
    const menu = '**Polenta**';
    await openCapacityPage({
      'GET /api/slots/menus': { body: [{ menu }] },
      'PUT /api/slots/1/menu': failThenSucceed(
        { status: 500, body: { error: 'Menu unavailable' } },
        () => {
          slots[0] = { ...slots[0], menu };
          return { body: { menu } };
        },
      ),
      'DELETE /api/slots/1/menu': () => {
        slots[0] = { ...slots[0], menu: null };
        return { status: 204 };
      },
    });
    const card = slotCard(NOON);
    await user.click(card.getByRole('button', { name: 'Define Menu' }));
    await card.findByRole('option', { name: 'Polenta' });
    await user.selectOptions(card.getByLabelText('Reuse a Previous Menu'), '0');
    expect(card.getByRole('textbox')).toHaveValue(menu);
    await user.click(card.getByRole('button', { name: 'Save Menu' }));
    expect(await card.findByText('Menu unavailable')).toBeInTheDocument();
    await user.click(card.getByRole('button', { name: 'Save Menu' }));
    expect(await card.findByText('Menu configured')).toBeInTheDocument();
    await user.click(card.getByRole('button', { name: 'Edit Menu' }));
    await user.click(card.getByRole('button', { name: 'Delete Menu' }));
    await user.click(card.getByRole('button', { name: 'Confirm Delete' }));
    expect(await card.findByText('No menu defined')).toBeInTheDocument();
    expect(calls('DELETE', '/api/slots/1/menu')).toHaveLength(1);
  });
});
