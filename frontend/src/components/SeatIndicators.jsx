const SeatIndicators = ({ table, showReservationIds = false, selectedReservationId = null }) => {
  const totalSeats = table.seats ?? 0;
  const bookedSeats = table.bookedSeats ?? 0;
  const heldSeats = table.temporarilyReservedSeats ?? 0;
  const availableSeats = table.remainingSeats ?? 0;

  const guests = table.guests ?? [];

  const confirmedGuests = guests.filter((guest) => guest.status !== 'offered');

  const heldGuests = guests.filter((guest) => guest.status === 'offered');

  const bookedAllocations = confirmedGuests.flatMap((guest) =>
    Array.from({ length: guest.allocatedSeats }, () => guest),
  );

  const heldAllocations = heldGuests.flatMap((guest) =>
    Array.from({ length: guest.allocatedSeats }, () => guest),
  );

  return (
    <div
      className="flex flex-wrap gap-1.5"
      role="group"
      aria-label={`${bookedSeats} booked, ${heldSeats} temporarily held, ${availableSeats} available`}
    >
      {Array.from({ length: totalSeats }, (_, index) => {
        let seatClass;
        let guest = null;
        let status = 'Available';

        if (index < bookedSeats) {
          seatClass = table.overbooked ? 'border-red-400 bg-red-400' : 'border-sky-300 bg-sky-300';

          guest = bookedAllocations[index];
          status = 'Booked';
        } else if (index < bookedSeats + heldSeats) {
          seatClass = 'border-amber-400 bg-amber-400';

          guest = heldAllocations[index - bookedSeats];
          status = 'Temporarily held';
        } else {
          seatClass = 'border-emerald-500 bg-transparent';
        }

        const isSelected =
          showReservationIds &&
          guest &&
          selectedReservationId !== null &&
          guest.reservationId === selectedReservationId;

        const tooltip =
          showReservationIds && guest
            ? `#${guest.reservationId} · ${guest.displayName} · ${status}`
            : status;

        return (
          <div
            key={index}
            title={tooltip}
            aria-label={tooltip}
            role="img"
            className={`flex shrink-0 items-center justify-center rounded-md border font-bold text-slate-950 transition-all ${
              showReservationIds ? 'h-7 min-w-7 px-1 text-xs' : 'h-6 w-6'
            } ${seatClass} ${
              isSelected ? 'ring-2 ring-white ring-offset-2 ring-offset-[#090f19]' : ''
            }`}
          >
            {showReservationIds && guest ? `#${guest.reservationId}` : ''}
          </div>
        );
      })}
    </div>
  );
};

export default SeatIndicators;
