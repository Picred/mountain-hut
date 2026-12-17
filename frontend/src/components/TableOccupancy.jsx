const TableOccupancy = ({ tables }) => {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="font-semibold text-white">Assigned Tables</h4>
        <span className="text-sm text-slate-400">{tables.length} tables</span>
      </div>

      {/* Occupancy legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-300">
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full bg-sky-300" />
          Booked
        </span>

        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full bg-amber-400" />
          Temporarily held
        </span>

        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full border border-emerald-500" />
          Available
        </span>
      </div>

      {/* Assigned tables */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {tables.map((table) => {
          const bookedSeats = table.bookedSeats ?? 0;
          const heldSeats = table.temporarilyReservedSeats ?? 0;
          const freeSeats = table.remainingSeats ?? 0;

          return (
            <div
              key={table.tableId}
              className="space-y-2 rounded-xl border border-white/10 bg-white/5 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-white">{table.code}</p>

                <span className="text-xs text-slate-400">{table.seats} seats</span>
              </div>

              {/* Visual representation of seats */}
              <div
                className="flex flex-wrap gap-1.5"
                role="img"
                aria-label={`${bookedSeats} booked, ${heldSeats} temporarily held, ${freeSeats} available`}
              >
                {Array.from({ length: table.seats }, (_, index) => {
                  let seatClass;

                  if (index < bookedSeats) {
                    seatClass = 'border-sky-300 bg-sky-300';
                  } else if (index < bookedSeats + heldSeats) {
                    seatClass = 'border-amber-400 bg-amber-400';
                  } else {
                    seatClass = 'border-emerald-500 bg-transparent';
                  }

                  return <span key={index} className={`h-6 w-6 rounded-md border ${seatClass}`} />;
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium">
                <span className="text-sky-300">{bookedSeats} booked</span>

                <span className="text-amber-400">{heldSeats} held</span>

                <span className="text-emerald-300">{freeSeats} free</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default TableOccupancy;
