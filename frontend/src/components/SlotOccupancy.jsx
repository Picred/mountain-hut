const SlotOccupancy = ({ slot }) => {
  const totalSeats = slot.totalSeats ?? 0;
  const bookedSeats = slot.bookedSeats ?? 0;
  const heldSeats = slot.temporarilyReservedSeats ?? 0;
  const availableSeats = slot.remainingSeats ?? 0;

  if (totalSeats === 0) return null;

  return (
    <div className="mt-4 space-y-3">
      <div className="flex items-center justify-between gap-2 text-sm font-medium">
        <span className="text-sky-300">{bookedSeats} booked</span>

        <span className="text-amber-400">{heldSeats} held</span>

        <span className="text-emerald-300">{availableSeats} available</span>
      </div>

      <div
        className="flex h-2.5 w-full overflow-hidden rounded-full"
        role="img"
        aria-label={`${bookedSeats} booked, ${heldSeats} temporarily held, ${availableSeats} available`}
      >
        <div className="bg-sky-300" style={{ width: `${(bookedSeats / totalSeats) * 100}%` }} />

        <div className="bg-amber-400" style={{ width: `${(heldSeats / totalSeats) * 100}%` }} />

        {availableSeats > 0 && (
          <div
            className={`border border-emerald-500 bg-transparent ${
              availableSeats === totalSeats ? 'rounded-full' : 'rounded-r-full'
            }`}
            style={{ width: `${(availableSeats / totalSeats) * 100}%` }}
          />
        )}
      </div>
    </div>
  );
};

export default SlotOccupancy;
