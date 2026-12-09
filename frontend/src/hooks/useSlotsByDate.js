import { useMemo } from "react";

/**
 * Pure function version of the slot grouping logic for unit testing.
 * Does not depend on React - same logic as the hook but without useMemo.
 */
export function computeSlotsByDate(slots, dateKey, getDayStatus) {
    const slotsByDate = new Map();
    for (const slot of slots) {
        const key = dateKey(new Date(slot.startAt));
        if (!slotsByDate.has(key)) slotsByDate.set(key, []);
        slotsByDate.get(key).push(slot);
    }
    for (const daySlots of slotsByDate.values()) {
        daySlots.sort((a, b) => new Date(a.startAt) - new Date(b.startAt));
    }

    const dateStatuses = {};
    for (const [date, daySlots] of slotsByDate.entries()) {
        const status = getDayStatus(daySlots);
        if (status != null) dateStatuses[date] = status;
    }

    return { slotsByDate, dateStatuses };
}

/**
 * Groups slots by local date, sorts each day's slots chronologically,
 * and computes per-date calendar statuses using `getDayStatus(daySlots)`.
 */
export function useSlotsByDate(slots, selectedDate, dateKey, getDayStatus) {
    const { slotsByDate, dateStatuses } = useMemo(() =>
        computeSlotsByDate(slots, dateKey, getDayStatus),
        [slots, dateKey, getDayStatus]
    );

    const daySlots = slotsByDate.get(selectedDate) ?? [];

    return { slotsByDate, dateStatuses, daySlots };
}
