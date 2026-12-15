import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router";
import capacityAPI from "../api/capacity_api";
import Calendar from "../components/Calendar";
import { useSlotsByDate } from "../hooks/useSlotsByDate";
import { dateKey, formatTime } from "../utils/dates";
import SharedSlotRow from "../components/SharedSlotRow";

// Green: some open slot still has free seats.
// Red: every open slot with tables is full.
// Days without any open slot with tables have no indicator.
const getOccupancyDayStatus = (daySlots) => {
    const withTables = daySlots.filter(
        (slot) => slot.isOpen !== false &&
            (slot.tables?.length ?? 0) > 0
    );

    if (withTables.length === 0) return null;

    return withTables.every((slot) => slot.remainingSeats <= 0)
        ? "danger"
        : "success";
};

export const OccupancyPage = () => {
    const location = useLocation();
    const today = dateKey(new Date());

    // The page can be opened from the capacity page with a day and a slot already selected.
    const requestedDate = location.state?.date;
    const requestedSlotId = location.state?.slotId ?? null;

    const [slots, setSlots] = useState([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState(null);
    const [selectedDate, setSelectedDate] = useState(
        requestedDate && requestedDate >= today ? requestedDate : today
    );
    const [selectedSlotId, setSelectedSlotId] = useState(requestedSlotId);

    // Only the answer of the latest request is used.
    const requestCounter = useRef(0);

    // Load every slot from today on, with tables and occupancy.
    const loadSlots = useCallback(async ({ showRefreshing = false } = {}) => {
        const requestId = ++requestCounter.current;

        if (showRefreshing) setRefreshing(true);

        try {
            const data = await capacityAPI.getSlots(dateKey(new Date()));
            if (requestId !== requestCounter.current) return;
            setSlots(data);
            setError(null);
        } catch (err) {
            if (requestId !== requestCounter.current) return;
            setError(err.message);
        } finally {
            if (requestId === requestCounter.current) {
                setLoading(false);
                setRefreshing(false);
            }
        }
    }, []);

    useEffect(() => {
        loadSlots();
    }, [loadSlots]);

    // Group slots by local date, order each day chronologically, and compute calendar statuses.
    const { dateStatuses, daySlots } = useSlotsByDate(
        slots,
        selectedDate,
        dateKey,
        getOccupancyDayStatus
    );

    const selectedDateLabel = new Date(`${selectedDate}T12:00:00`).toLocaleDateString(
        "en-GB",
        { weekday: "long", day: "numeric", month: "long", year: "numeric" }
    );

    const selectDate = (key) => {
        setSelectedDate(key);
        setSelectedSlotId(null);
    };

    // Opening a slot reloads all the data, so the figures are always up to date.
    const toggleSlot = (slotId) => {
        if (selectedSlotId === slotId) {
            setSelectedSlotId(null);
            return;
        }

        setSelectedSlotId(slotId);
        loadSlots({ showRefreshing: true });
    };

    return (
        <section className="w-full max-w-6xl mx-auto self-start px-4 sm:px-6 py-10 sm:py-12">
            <header className="mb-8">
                <div className="flex items-center gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-sky-300/25 bg-sky-300/10 text-sky-300">
                        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 3v16a2 2 0 0 0 2 2h16" /><path d="M18 17V9" /><path d="M13 17V5" /><path d="M8 17v-3" /></svg>
                    </span>
                    <h1 className="text-3xl sm:text-4xl font-bold text-white">Occupancy</h1>
                </div>
                <p className="mt-3 text-sm text-slate-300">
                    Check how booked, temporarily reserved and free seats are distributed across the tables of every time slot.
                </p>
            </header>

            <div className="flex justify-end mb-6">
                <button
                    type="button"
                    onClick={() => loadSlots({ showRefreshing: true })}
                    disabled={loading || refreshing}
                    className="btn bg-sky-300 hover:bg-sky-400 border-sky-300 hover:border-sky-400 text-slate-950 font-semibold disabled:opacity-40"
                >
                    {refreshing ? "Refreshing..." : "Refresh"}
                </button>
            </div>

            {error && (
                <div role="alert" className="mb-6 rounded-xl border-2 border-red-400 bg-[#172333] p-4 font-semibold text-red-300 shadow-xl">
                    {error}
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-7 items-start">
                <Calendar
                    selectedDate={selectedDate}
                    onDateSelect={selectDate}
                    dateStatuses={dateStatuses}
                    minDate={today}
                    statusLegend={[
                        { status: "success", label: "Free seats available" },
                        { status: "danger", label: "No seats available" },
                    ]}
                />

                <div className="min-w-0">
                    <div className="mb-5">
                        <p className="text-xs uppercase tracking-widest text-sky-300 font-semibold mb-1">Selected date</p>
                        <h2 className="text-xl sm:text-2xl font-semibold text-white">{selectedDateLabel}</h2>
                        <p className="text-sm text-slate-400 mt-1">
                            {daySlots.length} {daySlots.length === 1 ? "slot" : "slots"} defined
                        </p>
                    </div>

                    {loading ? (
                        <p className="rounded-2xl border border-white/10 bg-[#0e1622]/85 p-6 text-slate-300">
                            Loading occupancy...
                        </p>
                    ) : daySlots.length === 0 ? (
                        <div className="rounded-2xl border border-dashed border-white/15 bg-[#0e1622]/65 p-9 text-center">
                            <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mx-auto mb-4 text-slate-400"><path d="M8 2v3" /><path d="M16 2v3" /><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18" /></svg>
                            <h3 className="text-xl font-semibold text-white">No slots for this day</h3>
                            <p className="mt-2 text-sm text-slate-400">
                                Slots can be created from the capacity management page.
                            </p>
                        </div>
                    ) : (
                        <div className="space-y-4">
                            {daySlots.map((slot) => {
                                const totalSeats = slot.totalSeats ?? 0;
                                const bookedSeats = slot.bookedSeats ?? 0;
                                const freeSeats = slot.remainingSeats ?? Math.max(0, totalSeats - bookedSeats);
                                const occupancyPct = totalSeats > 0 ? Math.round((bookedSeats / totalSeats) * 100) : 0;
                                const tables = slot.tables ?? [];

                                const summaryContent = totalSeats > 0 ? (
                                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                                        <span className="font-medium text-slate-200">
                                            {bookedSeats} / {totalSeats} seats booked ({occupancyPct}%)
                                        </span>
                                        <span className="text-emerald-300">
                                            {freeSeats} {freeSeats === 1 ? "seat" : "seats"} free
                                        </span>
                                    </div>
                                ) : null;

                                const expandedContent = (
                                    <div>
                                        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300 mb-3">
                                            Tables
                                        </h3>
                                        {tables.length === 0 ? (
                                            <p className="text-sm text-slate-400">No tables assigned to this slot.</p>
                                        ) : (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                {tables.map((table) => {
                                                    const tSeats = table.seats ?? table.capacity ?? 0;
                                                    const tBooked = table.bookedSeats ?? 0;
                                                    const tFree = table.freeSeats ?? Math.max(0, tSeats - tBooked);
                                                    return (
                                                        <div
                                                            key={table.tableId ?? table.name}
                                                            className="rounded-xl border border-white/10 bg-white/5 p-3 text-sm"
                                                        >
                                                            <div className="flex items-center justify-between font-semibold text-white">
                                                                <span>{table.name ?? `T${table.tableId}`}</span>
                                                                <span className="text-xs text-slate-400">{tSeats} seats</span>
                                                            </div>
                                                            <p className="mt-1 text-xs text-slate-300">
                                                                {tBooked} booked · {tFree} free
                                                            </p>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                );

                                return (
                                    <SharedSlotRow
                                        key={slot.slotId}
                                        slot={slot}
                                        onToggle={() => toggleSlot(slot.slotId)}
                                        selectedSlotId={selectedSlotId}
                                        summaryContent={summaryContent}
                                        expandedContent={expandedContent}
                                    />
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
};