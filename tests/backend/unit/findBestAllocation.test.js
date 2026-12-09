import { describe, it, expect } from 'vitest';
import { findBestAllocation } from '../../../backend/models/dao/reservationDAO.js';

describe('findBestAllocation', () => {
    const makeTable = (tableId, freeSeats, tableCode = `T${tableId}`, slotTableId = tableId) => ({
        tableId,
        freeSeats,
        tableCode,
        slotTableId,
    });

    describe('single table allocation', () => {
        it('selects the smallest table that fits the party', () => {
            // Table 1: 4 seats, Table 2: 6 seats. Party of 3 fits in both,
            // but Table 1 leaves fewer empty seats (1 vs 3).
            const tables = [
                makeTable(1, 4, 'T1'),
                makeTable(2, 6, 'T2'),
            ];

            const result = findBestAllocation(tables, 3);

            expect(result).toEqual([
                { slotTableId: 1, tableId: 1, tableCode: 'T1', allocatedSeats: 3 },
            ]);
        });

        it('selects table with exact fit when available', () => {
            const tables = [
                makeTable(1, 4, 'T1'),
                makeTable(2, 3, 'T2'), // exact fit
            ];

            const result = findBestAllocation(tables, 3);

            expect(result).toEqual([
                { slotTableId: 2, tableId: 2, tableCode: 'T2', allocatedSeats: 3 },
            ]);
        });

        it('splits party across tables when no single table has enough seats', () => {
            const tables = [
                makeTable(1, 2, 'T1'),
                makeTable(2, 3, 'T2'),
            ];

            const result = findBestAllocation(tables, 4);

            expect(result).toHaveLength(2);
            expect(result[0].allocatedSeats).toBe(2);
            expect(result[1].allocatedSeats).toBe(2);
        });
    });

    describe('multi-table allocation', () => {
        it('splits party across minimum number of tables', () => {
            // Party of 6 needs two 4-seat tables
            const tables = [
                makeTable(1, 4, 'T1'),
                makeTable(2, 4, 'T2'),
            ];

            const result = findBestAllocation(tables, 6);

            expect(result).toHaveLength(2);
            expect(result[0]).toEqual({ slotTableId: 1, tableId: 1, tableCode: 'T1', allocatedSeats: 4 });
            expect(result[1]).toEqual({ slotTableId: 2, tableId: 2, tableCode: 'T2', allocatedSeats: 2 });
        });

        it('prefers fewer tables even if they leave more empty seats', () => {
            // Party of 5: could use T1(4) + T2(2) = 2 tables with 1 empty seat
            // Or T3(6) = 1 table with 1 empty seat
            const tables = [
                makeTable(1, 4, 'T1'),
                makeTable(2, 2, 'T2'),
                makeTable(3, 6, 'T3'),
            ];

            const result = findBestAllocation(tables, 5);

            expect(result).toHaveLength(1);
            expect(result[0].tableId).toBe(3);
        });

        it('minimizes unused seats when using same number of tables', () => {
            // Party of 5: T1(4) + T2(4) = 2 tables, 3 empty seats total
            // Or T2(4) + T3(4) = 2 tables, 3 empty seats total
            // Same number of tables, same empty seats -> prefer smaller IDs
            const tables = [
                makeTable(1, 4, 'T1'),
                makeTable(2, 4, 'T2'),
                makeTable(3, 4, 'T3'),
            ];

            const result = findBestAllocation(tables, 5);

            expect(result).toHaveLength(2);
            expect(result[0].tableId).toBe(1);
            expect(result[1].tableId).toBe(2);
        });

        it('prefers combination with fewer empty seats when table count is equal', () => {
            // Party of 5 with tables:
            // T1(4), T2(3), T3(6), T4(4)
            // T3 alone fits (1 table, 1 empty seat)
            // T1+T2 = 2 tables, 2 empty seats
            // Should prefer T3 (fewer tables)
            const tables = [
                makeTable(1, 4, 'T1'),
                makeTable(2, 3, 'T2'),
                makeTable(3, 6, 'T3'),
                makeTable(4, 4, 'T4'),
            ];

            const result = findBestAllocation(tables, 5);

            expect(result).toHaveLength(1);
            expect(result[0].tableId).toBe(3);
        });

        it('allocates guests across tables in order', () => {
            // Party of 7: T1(4) + T2(4) = 2 tables
            // Should fill T1 first (4), then T2 (3)
            const tables = [
                makeTable(1, 4, 'T1'),
                makeTable(2, 4, 'T2'),
            ];

            const result = findBestAllocation(tables, 7);

            expect(result[0].allocatedSeats).toBe(4);
            expect(result[1].allocatedSeats).toBe(3);
        });
    });

    describe('tie-breaking by table ID', () => {
        it('prefers smaller table IDs when all else is equal', () => {
            const tables = [
                makeTable(2, 4, 'T2'),
                makeTable(1, 4, 'T1'),
                makeTable(3, 4, 'T3'),
            ];

            const result = findBestAllocation(tables, 4);

            expect(result).toHaveLength(1);
            expect(result[0].tableId).toBe(1); // smallest ID
        });

        it('prefers smaller table IDs in multi-table allocation', () => {
            // Party of 6: T1(4)+T2(4) vs T1(4)+T3(4) - both 2 tables, 2 empty seats
            // Should pick T1+T2 (smaller IDs)
            const tables = [
                makeTable(3, 4, 'T3'),
                makeTable(1, 4, 'T1'),
                makeTable(2, 4, 'T2'),
            ];

            const result = findBestAllocation(tables, 6);

            expect(result).toHaveLength(2);
            expect(result.map(t => t.tableId)).toEqual([1, 2]);
        });
    });

    describe('edge cases', () => {
        it('returns null for empty tables array', () => {
            const result = findBestAllocation([], 1);
            expect(result).toBeNull();
        });

        it('returns null for party size <= 0', () => {
            const tables = [makeTable(1, 4, 'T1')];
            expect(findBestAllocation(tables, 0)).toBeNull();
            expect(findBestAllocation(tables, -1)).toBeNull();
        });

        it('handles party size exactly equal to total free seats', () => {
            const tables = [
                makeTable(1, 3, 'T1'),
                makeTable(2, 2, 'T2'),
            ];

            const result = findBestAllocation(tables, 5);

            expect(result).toHaveLength(2);
            expect(result[0].allocatedSeats).toBe(3);
            expect(result[1].allocatedSeats).toBe(2);
        });

        it('handles tables with zero free seats (filtered out)', () => {
            const tables = [
                makeTable(1, 0, 'T1'),
                makeTable(2, 4, 'T2'),
            ];

            const result = findBestAllocation(tables, 3);

            expect(result).toHaveLength(1);
            expect(result[0].tableId).toBe(2);
        });

        it('returns null when total free seats across all tables is insufficient', () => {
            const tables = [
                makeTable(1, 2, 'T1'),
                makeTable(2, 2, 'T2'),
            ];

            const result = findBestAllocation(tables, 5);

            expect(result).toBeNull();
        });

        it('handles single table with exactly enough seats', () => {
            const tables = [makeTable(1, 4, 'T1')];

            const result = findBestAllocation(tables, 4);

            expect(result).toHaveLength(1);
            expect(result[0].allocatedSeats).toBe(4);
        });

        it('handles large party requiring many tables', () => {
            const tables = [
                makeTable(1, 4, 'T1'),
                makeTable(2, 4, 'T2'),
                makeTable(3, 4, 'T3'),
                makeTable(4, 4, 'T4'),
            ];

            const result = findBestAllocation(tables, 12);

            expect(result).toHaveLength(3);
            expect(result[0].allocatedSeats).toBe(4);
            expect(result[1].allocatedSeats).toBe(4);
            expect(result[2].allocatedSeats).toBe(4);
        });

        it('does not modify the original tables array', () => {
            const tables = [
                makeTable(2, 4, 'T2'),
                makeTable(1, 4, 'T1'),
            ];

            findBestAllocation(tables, 4);

            // Original array should remain unsorted
            expect(tables[0].tableId).toBe(2);
            expect(tables[1].tableId).toBe(1);
        });
    });

    describe('priority order: tables count > empty seats > table IDs', () => {
        it('prefers 1 table with more empty seats over 2 tables with fewer empty seats', () => {
            // Party of 5:
            // Option A: 1 table (T3 with 6 seats) -> 1 empty seat
            // Option B: 2 tables (T1=4, T2=3) -> 2 empty seats
            // Should prefer A (fewer tables) even though B has fewer total empty seats
            const tables = [
                makeTable(1, 4, 'T1'),
                makeTable(2, 3, 'T2'),
                makeTable(3, 6, 'T3'),
            ];

            const result = findBestAllocation(tables, 5);

            expect(result).toHaveLength(1);
            expect(result[0].tableId).toBe(3);
        });

        it('when table count equal, prefers fewer empty seats', () => {
            // Party of 5, force 2-table solutions:
            // T1(4) + T2(4) = 3 empty seats
            // T1(4) + T3(3) = 2 empty seats
            // T3(3) + T2(4) = 2 empty seats (but T1+T3 has smaller IDs)
            const tables = [
                makeTable(1, 4, 'T1'),
                makeTable(2, 4, 'T2'),
                makeTable(3, 3, 'T3'),
            ];

            const result = findBestAllocation(tables, 5);

            expect(result).toHaveLength(2);
            expect(result.map(t => t.tableId)).toEqual([1, 3]);
        });
    });
});