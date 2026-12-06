import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

const api = vi.hoisted(() => ({
  getSlotsForDate: vi.fn(),
  getSlotFloor: vi.fn(),
  rearrangeAllocations: vi.fn(),
  updateReservation: vi.fn(),
  cancelReservation: vi.fn(),
}));
const navigate = vi.hoisted(() => vi.fn());

vi.mock('../../../frontend/src/api/employee_reservation_api', () => ({ default: api }));
vi.mock('react-router', async (importOriginal) => ({
  ...(await importOriginal()),
  useNavigate: () => navigate,
}));

import { EmployeeFloorPage } from '../../../frontend/src/pages/EmployeeFloorPage';
import { Navbar } from '../../../frontend/src/components/Navbar';

const employeeReservationAPI = (
  await vi.importActual('../../../frontend/src/api/employee_reservation_api')
).default;

const SLOT = { slotId: 1, startTime: '12:00', endTime: '14:00', availableSeats: 3, bookingAllowed: true };
const OTHER_SLOT = { slotId: 2, startTime: '19:00', endTime: '21:00', availableSeats: 8, bookingAllowed: true };

const FLOOR = {
  slot: { slotId: 1, startAt: '2099-06-01T10:00:00.000Z', endAt: '2099-06-01T12:00:00.000Z', menu: null },
  tables: [
    {
      tableId: 1, code: 'T1', seats: 4, bookedSeats: 3, remainingSeats: 1, overbooked: false,
      guests: [{ reservationId: 1, displayName: 'Mario Rossi', allocatedSeats: 3, hasRequirements: true, hasAllergy: true }],
    },
    {
      tableId: 2, code: 'T2', seats: 4, bookedSeats: 2, remainingSeats: 2, overbooked: false,
      guests: [{ reservationId: 2, displayName: 'Anna Bianchi', allocatedSeats: 2, hasRequirements: false, hasAllergy: false }],
    },
  ],
  reservations: [
    {
      reservationId: 1, displayName: 'Mario Rossi', partySize: 3, status: 'confirmed', editable: true,
      hasRequirements: true, hasAllergy: true,
      requirements: [{ id: 7, peopleCount: 1, description: 'peanuts', isAllergy: true }],
      allocation: [{ tableId: 1, tableCode: 'T1', seats: 3 }],
    },
    {
      reservationId: 2, displayName: 'Anna Bianchi', partySize: 2, status: 'confirmed', editable: true,
      hasRequirements: false, hasAllergy: false, requirements: [],
      allocation: [{ tableId: 2, tableCode: 'T2', seats: 2 }],
    },
    {
      reservationId: 3, displayName: 'Luca Verdi', partySize: 2, status: 'waiting', editable: false,
      hasRequirements: false, hasAllergy: false, requirements: [], allocation: [],
    },
  ],
};

const reservationItem = (name) => within(screen.getByRole('region', { name: 'Reservations in the selected time slot' }))
  .getByText(name).closest('li');

async function openFloor(floor = FLOOR, currentUser) {
  const user = userEvent.setup();
  api.getSlotsForDate.mockResolvedValue([SLOT, OTHER_SLOT]);
  api.getSlotFloor.mockResolvedValue(floor);

  render(<EmployeeFloorPage user={currentUser} />);
  await screen.findByRole('option', { name: /12:00–14:00/ });
  await user.selectOptions(screen.getByLabelText('Time slot'), '1');
  await screen.findByRole('heading', { name: 'Tables' });

  return user;
}

async function setValue(user, input, value) {
  await user.clear(input);
  await user.type(input, value);
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('EmployeeFloorPage: floor of a slot', () => {
  it('shows who is seated at each table and lets only confirmed reservations be edited', async () => {
    await openFloor();

    expect(api.getSlotFloor).toHaveBeenCalledWith('1');
    const tables = within(screen.getByRole('region', { name: 'Tables in the selected time slot' }));
    expect(tables.getByText('3/4')).toBeInTheDocument();
    expect(tables.getByText('Allergy')).toBeInTheDocument();

    expect(within(reservationItem('Mario Rossi')).getByText('3 guests · T1')).toBeInTheDocument();
    expect(within(reservationItem('Mario Rossi')).getByText('Dietary requirements')).toBeInTheDocument();
    expect(within(reservationItem('Luca Verdi')).getByText('2 guests · Not seated')).toBeInTheDocument();
    expect(within(reservationItem('Luca Verdi')).getByRole('button', { name: 'Edit' })).toBeDisabled();
  });

  it('shows a slot that has started as read-only', async () => {
    await openFloor({ ...FLOOR, slot: { ...FLOOR.slot, startAt: '2000-01-01T10:00:00.000Z' } });

    expect(screen.getByText(/This time slot has started/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rearrange seating' })).toBeDisabled();
    expect(within(reservationItem('Mario Rossi')).getByRole('button', { name: 'Edit' })).toBeDisabled();
  });

  it('warns about tables over capacity', async () => {
    const tables = [{ ...FLOOR.tables[0], bookedSeats: 5, overbooked: true }, FLOOR.tables[1]];
    await openFloor({ ...FLOOR, tables });

    expect(screen.getByText('Some tables are over capacity. Review the seating allocations.')).toBeInTheDocument();
  });

  it('only shows reservation cancellation to wardens', async () => {
    const floor = { ...FLOOR, canEdit: true };
    await openFloor(floor, { role: 'employee' });

    expect(within(reservationItem('Mario Rossi')).queryByRole('button', { name: 'Cancel' }))
      .not.toBeInTheDocument();

    cleanup();
    await openFloor(floor, { role: 'warden' });

    expect(within(reservationItem('Mario Rossi')).getByRole('button', { name: 'Cancel' }))
      .toBeEnabled();
  });
});

describe('EmployeeFloorPage: warden cancellation', () => {
  it('submits the reason and reloads the floor after cancelling a reservation', async () => {
    const user = await openFloor({ ...FLOOR, canEdit: true }, { role: 'warden' });
    api.cancelReservation.mockResolvedValue({ reservationId: 1, status: 'cancelled' });

    await user.click(within(reservationItem('Mario Rossi')).getByRole('button', { name: 'Cancel' }));

    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('heading', { name: "Cancel Mario Rossi's reservation?" }))
      .toBeInTheDocument();
    await user.type(dialog.getByLabelText('Reason (optional)'), '  Hut closed for bad weather  ');
    await user.click(dialog.getByRole('button', { name: 'Confirm cancellation' }));

    expect(api.cancelReservation).toHaveBeenCalledWith(1, 'Hut closed for bad weather');
    expect(await screen.findByRole('heading', { name: 'Tables' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.getSlotFloor).toHaveBeenCalledTimes(2);
  });

  it('keeps the cancellation dialog open and displays an API failure', async () => {
    const user = await openFloor({ ...FLOOR, canEdit: true }, { role: 'warden' });
    api.cancelReservation.mockRejectedValue(new Error('Cancellation failed'));

    await user.click(within(reservationItem('Mario Rossi')).getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Confirm cancellation' }));

    expect(await screen.findByText('Cancellation failed')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('EmployeeFloorPage: rearrange people across tables', () => {
  it('saves only the reservations whose seating changed', async () => {
    const user = await openFloor();
    api.rearrangeAllocations.mockResolvedValue({ floor: FLOOR });

    await user.click(screen.getByRole('button', { name: 'Rearrange seating' }));
    await setValue(user, screen.getByLabelText('Mario Rossi guests at T1'), '1');
    await setValue(user, screen.getByLabelText('Mario Rossi guests at T2'), '2');
    await user.click(screen.getByRole('button', { name: 'Save seating' }));

    expect(api.rearrangeAllocations).toHaveBeenCalledWith('1', [
      { reservationId: 1, tables: [{ tableId: 1, seats: 1 }, { tableId: 2, seats: 2 }] },
    ]);
    expect(await screen.findByText('Seating changes saved successfully.')).toBeInTheDocument();
  });

  it('does not save seats that do not add up to the party size', async () => {
    const user = await openFloor();

    await user.click(screen.getByRole('button', { name: 'Rearrange seating' }));
    await setValue(user, screen.getByLabelText('Mario Rossi guests at T1'), '2');
    await user.click(screen.getByRole('button', { name: 'Save seating' }));

    expect(screen.getByRole('alert')).toHaveTextContent('The table allocations for Mario Rossi must total 3 guests.');
    expect(api.rearrangeAllocations).not.toHaveBeenCalled();
  });

  it('does not save more people at a table than its seats', async () => {
    const user = await openFloor();

    await user.click(screen.getByRole('button', { name: 'Rearrange seating' }));
    await setValue(user, screen.getByLabelText('Mario Rossi guests at T1'), '0');
    await setValue(user, screen.getByLabelText('Mario Rossi guests at T2'), '3');
    await user.click(screen.getByRole('button', { name: 'Save seating' }));

    expect(screen.getByRole('alert')).toHaveTextContent('T2 would exceed its capacity of 4. Reassign guests before saving.');
    expect(api.rearrangeAllocations).not.toHaveBeenCalled();
  });
});

describe('EmployeeFloorPage: change a reservation', () => {
  async function openEditor() {
    const user = await openFloor();
    await user.click(within(reservationItem('Mario Rossi')).getByRole('button', { name: 'Edit' }));
    const dialog = within(screen.getByRole('dialog', { name: "Edit Mario Rossi's reservation" }));
    await dialog.findByLabelText('Party allocation at T1');
    return { user, dialog };
  }

  it('adds people to the party, seats them and changes the dietary requirements', async () => {
    const { user, dialog } = await openEditor();
    api.updateReservation.mockResolvedValue({});

    await setValue(user, dialog.getByLabelText('Party size'), '4');
    await setValue(user, dialog.getByLabelText('Party allocation at T1'), '4');
    const [existingDescription, newDescription] = dialog.getAllByLabelText('Description');
    await setValue(user, existingDescription, 'tree nuts');
    await user.type(newDescription, 'vegan');
    await user.click(dialog.getByRole('button', { name: 'Add' }));
    await user.click(dialog.getByRole('button', { name: 'Save reservation' }));

    expect(api.updateReservation).toHaveBeenCalledWith(1, {
      partySize: 4,
      allocation: [{ tableId: 1, seats: 4 }],
      requirements: {
        add: [{ peopleCount: 1, description: 'vegan', isAllergy: false }],
        update: [{ id: 7, peopleCount: 1, description: 'tree nuts', isAllergy: true }],
        remove: [],
      },
    });
    expect(await screen.findByText('Reservation changes saved successfully.')).toBeInTheDocument();
    expect(api.getSlotFloor).toHaveBeenCalledTimes(2);
  });

  it('reloads the free seats of the slots after the reservation is saved', async () => {
    const { user, dialog } = await openEditor();
    api.updateReservation.mockResolvedValue({});
    // the server now has fewer free seats in the slot of the bigger party
    api.getSlotsForDate.mockResolvedValue([{ ...SLOT, availableSeats: 2 }, OTHER_SLOT]);

    await setValue(user, dialog.getByLabelText('Party size'), '4');
    await user.click(dialog.getByRole('button', { name: 'Save reservation' }));

    await screen.findByText('Reservation changes saved successfully.');
    const slotList = within(screen.getByLabelText('Time slot'));
    expect(await slotList.findByRole('option', { name: /12:00–14:00 · 2 seats available/ })).toBeInTheDocument();
    expect(slotList.queryByRole('option', { name: /3 seats available/ })).not.toBeInTheDocument();
  });

  it('removes a requirement without sending party size and tables', async () => {
    const { user, dialog } = await openEditor();
    api.updateReservation.mockResolvedValue({});

    await user.click(dialog.getByRole('button', { name: 'Remove' }));
    await user.click(dialog.getByRole('button', { name: 'Save reservation' }));

    expect(api.updateReservation).toHaveBeenCalledWith(1, {
      requirements: { add: [], update: [], remove: [7] },
    });
  });

  it('moves the reservation to another slot', async () => {
    const { user, dialog } = await openEditor();
    api.updateReservation.mockResolvedValue({});

    await user.selectOptions(dialog.getByLabelText('Available time'), '2');
    await user.click(dialog.getByRole('button', { name: 'Save reservation' }));

    expect(api.updateReservation).toHaveBeenCalledWith(1, { slotId: 2 });
    expect(await screen.findByText('Reservation moved to the selected time slot and updated successfully.')).toBeInTheDocument();
    expect(api.getSlotFloor).toHaveBeenLastCalledWith(2);
  });

  it('does not save seats that do not match the party size', async () => {
    const { user, dialog } = await openEditor();

    await setValue(user, dialog.getByLabelText('Party allocation at T1'), '2');
    await user.click(dialog.getByRole('button', { name: 'Save reservation' }));

    expect(dialog.getByRole('alert')).toHaveTextContent('The seating allocation must contain one or more tables and match the party size.');
    expect(api.updateReservation).not.toHaveBeenCalled();
  });

  it('does not let the party take more seats than a table has free', async () => {
    const { dialog } = await openEditor();

    expect(dialog.getByLabelText('Party allocation at T1')).toHaveAttribute('max', '4');
    expect(dialog.getByLabelText('Party allocation at T2')).toHaveAttribute('max', '2');
  });

  it('does not add requirements for more people than the party', async () => {
    const { user, dialog } = await openEditor();

    await setValue(user, dialog.getAllByLabelText('People')[1], '3');
    await user.type(dialog.getAllByLabelText('Description')[1], 'vegan');
    await user.click(dialog.getByRole('button', { name: 'Add' }));

    expect(dialog.getByRole('alert')).toHaveTextContent('The total number of people with requirements cannot exceed the party size.');
  });

  it('shows the error of the server when the reservation cannot be saved', async () => {
    const { user, dialog } = await openEditor();
    api.updateReservation.mockRejectedValue(new Error('Only confirmed reservations can be changed.'));

    await user.click(dialog.getByRole('button', { name: 'Remove' }));
    await user.click(dialog.getByRole('button', { name: 'Save reservation' }));

    expect(await screen.findByText('Changes were not saved: Only confirmed reservations can be changed.')).toBeInTheDocument();
  });
});

describe('Navbar: seating and reservations', () => {
  const renderNavbar = (user) => render(
    <MemoryRouter>
      <Navbar user={user} loggedIn onLogout={vi.fn()} />
    </MemoryRouter>
  );

  it('opens the seating page for the employee', async () => {
    renderNavbar({ user_id: 2, name: 'Anna Winden', role: 'employee' });

    await userEvent.click(screen.getByRole('button', { name: 'Seating & reservations' }));

    expect(navigate).toHaveBeenCalledWith('/employee/seating-reservations');
  });

  it('does not show the seating page to the hiker', () => {
    renderNavbar({ user_id: 1, name: 'Mario Rossi', role: 'hiker' });

    expect(screen.queryByRole('button', { name: 'Seating & reservations' })).not.toBeInTheDocument();
  });
});

describe('employeeReservationAPI', () => {
  const response = (ok, body) => ({ ok, json: vi.fn().mockResolvedValue(body) });
  let fetchMock;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('loads the floor of a slot', async () => {
    fetchMock.mockResolvedValue(response(true, FLOOR));

    await expect(employeeReservationAPI.getSlotFloor('1')).resolves.toEqual(FLOOR);
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/api\/slots\/1\/floor$/), { credentials: 'include' });
  });

  it('sends the new seating of the reservations', async () => {
    const reservations = [{ reservationId: 1, tables: [{ tableId: 2, seats: 3 }] }];
    fetchMock.mockResolvedValue(response(true, { changedReservationIds: [1] }));

    await employeeReservationAPI.rearrangeAllocations('1', reservations);

    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/api\/slots\/1\/allocations$/);
    expect(options).toMatchObject({ method: 'PUT', credentials: 'include' });
    expect(JSON.parse(options.body)).toEqual({ reservations });
  });

  it('sends the changes of a reservation', async () => {
    const changes = { partySize: 4, allocation: [{ tableId: 1, seats: 4 }] };
    fetchMock.mockResolvedValue(response(true, { reservationId: 1 }));

    await employeeReservationAPI.updateReservation(1, changes);

    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/api\/reservations\/1$/);
    expect(options).toMatchObject({ method: 'PATCH', credentials: 'include' });
    expect(JSON.parse(options.body)).toEqual(changes);
  });

  it('sends a cancellation request with the optional reason', async () => {
    fetchMock.mockResolvedValue(response(true, { reservationId: 1, status: 'cancelled' }));

    await employeeReservationAPI.cancelReservation('1', 'Hut closed for bad weather');

    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/api\/reservations\/1$/);
    expect(options).toMatchObject({
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
    });
    expect(JSON.parse(options.body)).toEqual({ reason: 'Hut closed for bad weather' });
  });

  it('turns the error codes of the server into readable messages', async () => {
    fetchMock.mockResolvedValue(response(false, { error: 'ALLOCATION_MISMATCH' }));

    await expect(employeeReservationAPI.updateReservation(1, {}))
      .rejects.toThrow('The number of allocated seats must match the party size.');
  });
});
