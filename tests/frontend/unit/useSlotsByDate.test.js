import { describe, it, expect } from 'vitest';

// useSlotsByDate function from hooks/useSlotsByDate.js
export function useSlotsByDate(slots, selectedDate, dateKey, getDayStatus) {
    const slotsByDate = (() => {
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
    })();

    const dateStatuses = (() => {
        const statuses = {};
        for (const [date, daySlots] of slotsByDate.entries()) {
            const status = getDayStatus(daySlots);
            if (status != null) statuses[date] = status;
        }
        return statuses;
    })();

    const daySlots = slotsByDate.get(selectedDate) ?? [];

    return { slotsByDate, dateStatuses, daySlots };
}

// dateKey helper for tests
const testDateKey = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
};

describe('useSlotsByDate', () => {
    const baseSlots = [
        { id: 1, startAt: '2026-11-10T12:00:00.000Z', endAt: '2026-11-10T14:00:00.000Z' },
        { id: 2, startAt: '2026-11-10T19:00:00.000Z', endAt: '2026-11-10T21:00:00.000Z' },
        { id: 3, startAt: '2026-11-11T12:00:00.000Z', endAt: '2026-11-11T14:00:00.000Z' },
        { id: 4, startAt: '2026-11-12T19:00:00.000Z', endAt: '2026-11-12T21:00:00.000Z' },
    ];

    const mockGetDayStatus = (daySlots) => {
        if (daySlots.length >= 2) return 'success';
        if (daySlots.length === 1) return 'warning';
        return null;
    };

    it('groups slots by date', () => {
        const { slotsByDate } = useSlotsByDate(baseSlots, '2026-11-11', testDateKey, mockGetDayStatus);

        expect(slotsByDate.size).toBe(3);
        expect(slotsByDate.get('2026-11-10')).toHaveLength(2);
        expect(slotsByDate.get('2026-11-11')).toHaveLength(1);
        expect(slotsByDate.get('2026-11-12')).toHaveLength(1);
    });

    it('sorts slots chronologically within each date', () => {
        const unsortedSlots = [
            { id: 1, startAt: '2026-11-10T19:00:00.000Z' },
            { id: 2, startAt: '2026-11-10T12:00:00.000Z' },
        ];

        const { slotsByDate } = useSlotsByDate(unsortedSlots, '2026-11-10', testDateKey, mockGetDayStatus);

        const daySlots = slotsByDate.get('2026-11-10');
        expect(daySlots[0].id).toBe(2); // 12:00 comes first
        expect(daySlots[1].id).toBe(1); // 19:00 comes second
    });

    it('computes date statuses using getDayStatus', () => {
        const { dateStatuses } = useSlotsByDate(baseSlots, '2026-11-11', testDateKey, mockGetDayStatus);

        expect(dateStatuses['2026-11-10']).toBe('success'); // 2 slots
        expect(dateStatuses['2026-11-11']).toBe('warning'); // 1 slot
        expect(dateStatuses['2026-11-12']).toBe('warning'); // 1 slot
    });

    it('excludes dates with null status from dateStatuses', () => {
        const getDayStatus = () => null;

        const { dateStatuses } = useSlotsByDate(baseSlots, '2026-11-11', testDateKey, getDayStatus);

        expect(dateStatuses).toEqual({});
    });

    it('returns daySlots for the selected date', () => {
        const { daySlots } = useSlotsByDate(baseSlots, '2026-11-10', testDateKey, mockGetDayStatus);

        expect(daySlots).toHaveLength(2);
        expect(daySlots.map(s => s.id)).toEqual([1, 2]);
    });

    it('returns empty array for selected date with no slots', () => {
        const { daySlots } = useSlotsByDate(baseSlots, '2026-11-15', testDateKey, mockGetDayStatus);

        expect(daySlots).toEqual([]);
    });

    it('handles empty slots array', () => {
        const { slotsByDate, dateStatuses, daySlots } = useSlotsByDate([], '2026-11-11', testDateKey, mockGetDayStatus);

        expect(slotsByDate.size).toBe(0);
        expect(dateStatuses).toEqual({});
        expect(daySlots).toEqual([]);
    });

    it('uses custom dateKey function', () => {
        const customDateKey = (date) => date.toISOString().split('T')[0];

        const { slotsByDate } = useSlotsByDate(baseSlots, '2026-11-10', customDateKey, mockGetDayStatus);

        expect(slotsByDate.has('2026-11-10')).toBe(true);
    });

    it('handles slots on different dates correctly', () => {
        // Slots on clearly different dates (not near midnight)
        const slotsDifferentDates = [
            { id: 1, startAt: '2026-11-10T12:00:00.000Z' },
            { id: 2, startAt: '2026-11-12T12:00:00.000Z' },
        ];

        const { slotsByDate } = useSlotsByDate(slotsDifferentDates, '2026-11-10', testDateKey, mockGetDayStatus);

        // Should have 2 dates in the map
        expect(slotsByDate.size).toBe(2);
        // Total slots should be 2
        let total = 0;
        for (const daySlots of slotsByDate.values()) {
            total += daySlots.length;
        }
        expect(total).toBe(2);
    });

    it('returns daySlots in chronological order', () => {
        const { daySlots } = useSlotsByDate(baseSlots, '2026-11-10', testDateKey, mockGetDayStatus);

        expect(new Date(daySlots[0].startAt) < new Date(daySlots[1].startAt)).toBe(true);
    });
});