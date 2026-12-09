import { describe, it, expect } from 'vitest';

// dateKey function from Calendar.jsx
const dateKey = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
};

describe('dateKey', () => {
    it('formats a date as YYYY-MM-DD', () => {
        const date = new Date(2026, 10, 11); // November 11, 2026
        expect(dateKey(date)).toBe('2026-11-11');
    });

    it('pads single-digit months with leading zero', () => {
        const date = new Date(2026, 0, 15); // January 15, 2026
        expect(dateKey(date)).toBe('2026-01-15');
    });

    it('pads single-digit days with leading zero', () => {
        const date = new Date(2026, 5, 3); // June 3, 2026
        expect(dateKey(date)).toBe('2026-06-03');
    });

    it('handles year boundaries correctly', () => {
        const date = new Date(2027, 11, 31); // December 31, 2027
        expect(dateKey(date)).toBe('2027-12-31');
    });

    it('handles leap year February 29', () => {
        const date = new Date(2024, 1, 29); // February 29, 2024 (leap year)
        expect(dateKey(date)).toBe('2024-02-29');
    });

    it('returns consistent results regardless of time component', () => {
        const date1 = new Date(2026, 10, 11, 0, 0, 0);
        const date2 = new Date(2026, 10, 11, 23, 59, 59);
        expect(dateKey(date1)).toBe(dateKey(date2));
    });

    it('works with Date constructed from ISO string', () => {
        const date = new Date('2026-11-11T12:00:00.000Z');
        expect(dateKey(date)).toBe('2026-11-11');
    });
});