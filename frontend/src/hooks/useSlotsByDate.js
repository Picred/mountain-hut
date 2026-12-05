import { useMemo } from "react";

/**
 * Groups slots by local date, sorts each day's slots chronologically,
 * and computes per-date calendar statuses using `getDayStatus(daySlots)`.
 */
export function useSlotsByDate(slots, selectedDate, dateKey, getDayStatus) {
    const slotsByDate = useMemo(() => {
        const grouped = new Map();
        for (const slot of slots) {
            const key = dateKey(new Date(slot.startAt));
            if (!grouped.has(key)) grouped.set(key, []);
            grouped.get(key).push(slot);
        }
        for (const daySlots of grouped.values()) {
            daySlots.sort((a, b) => new Date(a.startAt) - new Date(b.startAt));
        }
        return grouped;
    }, [slots, dateKey]);

    const dateStatuses = useMemo(() => {
        const statuses = {};
        for (const [date, daySlots] of slotsByDate.entries()) {
            const status = getDayStatus(daySlots);
            if (status != null) statuses[date] = status;
        }
        return statuses;
    }, [slotsByDate, getDayStatus]);

    const daySlots = slotsByDate.get(selectedDate) ?? [];

    return { slotsByDate, dateStatuses, daySlots };
}
