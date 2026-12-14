import { useState } from "react";
import { dateKey, formatTime } from "../utils/dates";

// Shared slot rendering component used by both OccupancyPage and CapacityPage.
// Accepts slot data and callbacks to render a consistent slot article.
// Props:
//   slot: the slot object from the API
//   onToggle: callback called when the slot article is clicked to expand/collapse
//   isWarden: whether the current user is a warden (determines if close actions are shown)
//   selectedSlotId: currently selected slot ID for expansion state
//   onSelect: callback called when the slot is selected (for expansion)
const SharedSlotRow = ({
    slot,
    onToggle,
    isWarden,
    selectedSlotId,
    onSelect,
    summaryContent,
    expandedContent,
}) => {
    const isClosed = slot.isOpen === false;
    const tables = slot.tables ?? [];
    const hasTables = tables.length > 0;
    const temporarilyReserved = slot.temporarilyReservedSeats ?? 0;

    return (
        <article
            key={slot.slotId}
            className={`rounded-2xl border bg-[#0e1622]/90 p-5 shadow-xl ${
                isClosed
                    ? "border-rose-400/30"
                    : selectedSlotId === slot.slotId
                        ? "border-sky-300/40"
                        : "border-white/10"
            }`}
            onClick={onSelect}
        >
            {isClosed ? (
                <>
                    <div className="flex items-center justify-between gap-4">
                        <p className="text-xl font-semibold text-slate-400">
                            {formatTime(slot.startAt)} – {formatTime(slot.endAt)}
                        </p>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/30 bg-rose-400/10 px-3 py-1 text-xs font-semibold text-rose-300">
                            <svg
                                xmlns="http://www.w3.org/2000/svg"
                                width="14"
                                height="14"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                            >
                                <rect width="18" height="11" x="3" y="11" rx="2" />
                                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                            </svg>
                            Closed
                        </span>
                    </div>
                    <p className="mt-2 text-sm text-slate-400">
                        {tables.length} {tables.length === 1 ? "table" : "tables"}
                        <span className="mx-1 text-slate-600">·</span>
                        {slot.totalSeats ?? 0} seats
                    </p>
                    <p className="mt-4 border-t border-white/10 pt-4 text-sm text-rose-300">
                        This slot is closed and no longer available for reservations.
                    </p>
                </>
            ) : (
                <>
                    <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                            <p className="text-xl font-semibold text-white">
                                {formatTime(slot.startAt)} – {formatTime(slot.endAt)}
                            </p>
                            {hasTables ? (
                                <>
                                    <p className="mt-2 text-sm text-slate-400">
                                        {tables.length} {tables.length === 1 ? "table" : "tables"}
                                        <span className="mx-1 text-slate-600">·</span>
                                        {slot.totalSeats ?? 0} seats
                                    </p>
                                </>
                            ) : (
                                <p className="mt-2 text-sm text-slate-400">
                                    No tables assigned · {slot.totalSeats ?? 0} seats
                                </p>
                            )}
                        </div>

                        {onToggle ? (
                            <button
                                type="button"
                                className="ml-4 shrink-0 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-sm font-medium text-slate-200 hover:bg-white/10 hover:text-white transition-colors"
                                onClick={onToggle}
                            >
                                {selectedSlotId === slot.slotId ? "Hide details" : "View details"}
                            </button>
                        ) : null}
                    </div>

                    {summaryContent}

                    {/* Detailed slot information when expanded */}
                    {selectedSlotId === slot.slotId && expandedContent ? (
                        <div className="mt-4 border-t border-white/10 pt-4">{expandedContent}</div>
                    ) : null}
                </>
            )}
        </article>
    );
};

export default SharedSlotRow;