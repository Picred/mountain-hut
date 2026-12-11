import { describe, it, expect } from 'vitest';
import { dateKey } from '../../../frontend/src/utils/utils.js';
import { computeSlotsByDate } from '../../../frontend/src/hooks/useSlotsByDate.js';

function useSlotsByDate(slots, selectedDate, dateKeyFn, getDayStatus) {
    const { slotsByDate, dateStatuses } = computeSlotsByDate(slots, dateKeyFn, getDayStatus);
    const daySlots = slotsByDate.get(selectedDate) ?? [];
    return { slotsByDate, dateStatuses, daySlots };
}

describe('slotsByDate', () => {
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
        const { slotsByDate } = useSlotsByDate(baseSlots, '2026-11-11', dateKey, mockGetDayStatus);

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

        const { slotsByDate: grouped } = useSlotsByDate(unsortedSlots, '2026-11-10', dateKey, mockGetDayStatus);

        const daySlots = grouped.get('2026-11-10');
        expect(daySlots[0].id).toBe(2); // 12:00 comes first
        expect(daySlots[1].id).toBe(1); // 19:00 comes second
    });

    it('computes date statuses using getDayStatus', () => {
        const { dateStatuses } = useSlotsByDate(baseSlots, '2026-11-11', dateKey, mockGetDayStatus);

        expect(dateStatuses['2026-11-10']).toBe('success'); // 2 slots
        expect(dateStatuses['2026-11-11']).toBe('warning'); // 1 slot
        expect(dateStatuses['2026-11-12']).toBe('warning'); // 1 slot
    });

    it('excludes dates with null status from dateStatuses', () => {
        const getDayStatus = () => null;

        const { dateStatuses } = useSlotsByDate(baseSlots, '2026-11-11', dateKey, getDayStatus);

        expect(dateStatuses).toEqual({});
    });

    it('returns daySlots for the selected date', () => {
        const { daySlots } = useSlotsByDate(baseSlots, '2026-11-10', dateKey, mockGetDayStatus);

        expect(daySlots).toHaveLength(2);
        expect(daySlots.map(s => s.id)).toEqual([1, 2]);
    });

    it('returns empty array for selected date with no slots', () => {
        const { daySlots } = useSlotsByDate(baseSlots, '2026-11-15', dateKey, mockGetDayStatus);

        expect(daySlots).toEqual([]);
    });

    it('handles empty slots array', () => {
        const { slotsByDate, dateStatuses, daySlots } = useSlotsByDate([], '2026-11-11', dateKey, mockGetDayStatus);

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

        const { slotsByDate } = useSlotsByDate(slotsDifferentDates, '2026-11-10', dateKey, mockGetDayStatus);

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
        const { daySlots } = useSlotsByDate(baseSlots, '2026-11-10', dateKey, mockGetDayStatus);

        expect(new Date(daySlots[0].startAt) < new Date(daySlots[1].startAt)).toBe(true);
    });
});