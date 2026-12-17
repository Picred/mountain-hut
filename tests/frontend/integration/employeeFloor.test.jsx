import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { App } from '../../../frontend/src/App';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Seating and reservations', () => {
  it('preselects the slot, highlights the assigned seats and lets staff update and cancel a reservation', async () => {
    const user = userEvent.setup({ delay: null });
    const date = new Date();
    date.setDate(date.getDate() + 5);
    date.setHours(12, 0, 0, 0);
    const dateKey = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-');
    const slot = {
      slotId: 7,
      startAt: date.toISOString(),
      endAt: new Date(date.getTime() + 3600000).toISOString(),
      startTime: '12:00',
      endTime: '13:00',
      isOpen: true,
      bookingAllowed: true,
      availableSeats: 2,
    };
    const alpha = {
      reservationId: 101,
      displayName: 'Party Alpha',
      partySize: 2,
      status: 'confirmed',
      editable: true,
      requirements: [],
      allocation: [{ tableId: 1, tableCode: 'T1', seats: 2 }],
    };
    const beta = {
      reservationId: 102,
      displayName: 'Party Beta',
      partySize: 1,
      status: 'offered',
      editable: false,
      requirements: [],
      allocation: [{ tableId: 1, tableCode: 'T1', seats: 1 }],
    };
    let reservations = [alpha, beta];
    const floor = () => {
      const confirmed = reservations.find((r) => r.status === 'confirmed');
      const booked = confirmed?.partySize ?? 0;
      return {
        slot,
        reservations,
        tables: [
          {
            tableId: 1,
            code: 'T1',
            seats: 5,
            bookedSeats: booked,
            temporarilyReservedSeats: 1,
            remainingSeats: 5 - booked - 1,
            guests: reservations.map((r) => ({
              reservationId: r.reservationId,
              displayName: r.displayName,
              status: r.status,
              allocatedSeats: r.partySize,
            })),
          },
        ],
      };
    };
    let updateAttempts = 0;
    const fetch = vi.fn(async (url, opts = {}) => {
      const path = new URL(url).pathname;
      let status = 200;
      let body;
      if (path === '/api/sessions/current') body = { user_id: 1, name: 'Julia', role: 'warden' };
      else if (['/api/hikes/missing', '/api/hikes/returned'].includes(path)) body = [];
      else if (path === '/api/slots')
        body = [{ ...slot, availableSeats: floor().tables[0].remainingSeats }];
      else if (path === '/api/slots/7/floor') body = floor();
      else if (path === '/api/reservations/101' && opts.method === 'PATCH') {
        if (updateAttempts++ === 0) {
          status = 409;
          body = { error: 'NO_AVAILABILITY' };
        } else {
          const { partySize } = JSON.parse(opts.body);
          reservations = [
            {
              ...alpha,
              partySize,
              allocation: [{ tableId: 1, tableCode: 'T1', seats: partySize }],
            },
            beta,
          ];
          body = reservations[0];
        }
      } else if (path === '/api/reservations/101' && opts.method === 'DELETE') {
        reservations = [beta];
        body = {};
      } else status = 404;
      return new Response(body === undefined ? null : JSON.stringify(body), { status });
    });
    vi.stubGlobal('fetch', fetch);

    // jsdom does not implement scrolling; preserve the real UI callback without moving the viewport.
    const originalScroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = vi.fn();
    try {
      render(
        <MemoryRouter initialEntries={[`/employee/seating-reservations?date=${dateKey}&slotId=7`]}>
          <App />
        </MemoryRouter>,
      );

      const table = await screen.findByRole('group', {
        name: '2 booked, 1 temporarily held, 2 available',
      });
      expect(screen.getByLabelText('Service date')).toHaveValue(dateKey);
      expect(screen.getByLabelText('Time slot')).toHaveValue('7');
      expect(
        within(table).getAllByRole('img', { name: '#101 · Party Alpha · Booked' }),
      ).toHaveLength(2);
      expect(
        within(table).getByRole('img', { name: '#102 · Party Beta · Temporarily held' }),
      ).toBeInTheDocument();
      expect(within(table).getAllByRole('img', { name: 'Available' })).toHaveLength(2);

      const row = () => within(screen.getByRole('button', { name: /Party Alpha/ }).closest('li'));
      const select = row().getByRole('button', { name: /Party Alpha/ });
      await user.click(select);
      expect(select).toHaveAttribute('aria-pressed', 'true');
      for (const seat of within(table).getAllByRole('img', {
        name: '#101 · Party Alpha · Booked',
      })) {
        expect(seat).toHaveClass('ring-2');
      }
      expect(within(table).getByRole('img', { name: /#102/ })).not.toHaveClass('ring-2');

      await user.click(row().getByRole('button', { name: 'Edit', exact: true }));
      const editor = within(
        await screen.findByRole('dialog', { name: /Edit Party Alpha's reservation/i }),
      );
      await waitFor(() => expect(editor.getByLabelText('Available time')).toHaveValue('7'));
      fireEvent.change(editor.getByLabelText('Party size'), { target: { value: '3' } });
      await user.click(editor.getByRole('button', { name: 'Save reservation' }));
      expect(
        await editor.findByText(
          'There are not enough available seats for this reservation in the selected time slot.',
        ),
      ).toBeInTheDocument();
      await user.click(editor.getByRole('button', { name: 'Save reservation' }));
      await screen.findByRole('dialog', { name: 'Changes saved' });
      await user.click(screen.getByRole('button', { name: 'Done' }));
      expect(
        await screen.findByRole('group', { name: '3 booked, 1 temporarily held, 1 available' }),
      ).toBeInTheDocument();

      await user.click(row().getByRole('button', { name: 'Cancel', exact: true }));
      const cancellation = within(
        screen.getByRole('dialog', { name: /Cancel Party Alpha's reservation/ }),
      );
      await user.type(
        cancellation.getByPlaceholderText('Add a message to include in the cancellation email...'),
        'Test reason',
      );
      await user.click(cancellation.getByRole('button', { name: 'Confirm cancellation' }));
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: /Party Alpha/ })).not.toBeInTheDocument(),
      );
      expect(
        await screen.findByRole('group', { name: '0 booked, 1 temporarily held, 4 available' }),
      ).toBeInTheDocument();
      expect(
        fetch.mock.calls
          .filter(([url, opts]) => url.endsWith('/api/reservations/101') && opts.method === 'PATCH')
          .map(([, opts]) => JSON.parse(opts.body)),
      ).toEqual([{ partySize: 3 }, { partySize: 3 }]);
      expect(
        fetch.mock.calls
          .filter(
            ([url, opts]) => url.endsWith('/api/reservations/101') && opts.method === 'DELETE',
          )
          .map(([, opts]) => JSON.parse(opts.body)),
      ).toEqual([{ reason: 'Test reason' }]);
    } finally {
      if (originalScroll) Element.prototype.scrollIntoView = originalScroll;
      else delete Element.prototype.scrollIntoView;
    }
  });
});
