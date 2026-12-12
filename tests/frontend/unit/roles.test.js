import { describe, it, expect } from 'vitest';
import { isEmployee, isWarden, isHiker } from '../../../frontend/src/utils/roles.js';

describe('roles', () => {
    describe('isEmployee', () => {
        it('returns true for employee role', () => {
            expect(isEmployee({ role: 'employee' })).toBe(true);
        });

        it('returns true for warden role (warden can also perform employee functions)', () => {
            expect(isEmployee({ role: 'warden' })).toBe(true);
        });

        it('returns false for hiker role', () => {
            expect(isEmployee({ role: 'hiker' })).toBe(false);
        });

        it('returns false for null/undefined user', () => {
            expect(isEmployee(null)).toBe(false);
            expect(isEmployee(undefined)).toBe(false);
        });

        it('returns false for user without role', () => {
            expect(isEmployee({})).toBe(false);
            expect(isEmployee({ name: 'Test' })).toBe(false);
        });

        it('returns false for unknown role', () => {
            expect(isEmployee({ role: 'admin' })).toBe(false);
            expect(isEmployee({ role: '' })).toBe(false);
        });

        it('handles user with additional properties', () => {
            expect(isEmployee({
                role: 'employee',
                user_id: 1,
                name: 'Test User',
                email: 'test@example.com'
            })).toBe(true);
        });
    });

    describe('isWarden', () => {
        it('returns true for warden role', () => {
            expect(isWarden({ role: 'warden' })).toBe(true);
        });

        it('returns false for employee role', () => {
            expect(isWarden({ role: 'employee' })).toBe(false);
        });

        it('returns false for hiker role', () => {
            expect(isWarden({ role: 'hiker' })).toBe(false);
        });

        it('returns false for null/undefined user', () => {
            expect(isWarden(null)).toBe(false);
            expect(isWarden(undefined)).toBe(false);
        });

        it('returns false for user without role', () => {
            expect(isWarden({})).toBe(false);
            expect(isWarden({ name: 'Test' })).toBe(false);
        });

        it('returns false for unknown role', () => {
            expect(isWarden({ role: 'admin' })).toBe(false);
            expect(isWarden({ role: '' })).toBe(false);
        });

        it('handles user with additional properties', () => {
            expect(isWarden({
                role: 'warden',
                user_id: 1,
                name: 'Warden User',
                email: 'warden@example.com'
            })).toBe(true);
        });
    });

    describe('isHiker', () => {
        it('returns true for hiker role', () => {
            expect(isHiker({ role: 'hiker' })).toBe(true);
        });

        it('returns false for employee role', () => {
            expect(isHiker({ role: 'employee' })).toBe(false);
        });

        it('returns false for warden role', () => {
            expect(isHiker({ role: 'warden' })).toBe(false);
        });

        it('returns false for null/undefined user', () => {
            expect(isHiker(null)).toBe(false);
            expect(isHiker(undefined)).toBe(false);
        });

        it('returns false for user without role', () => {
            expect(isHiker({})).toBe(false);
            expect(isHiker({ name: 'Test' })).toBe(false);
        });

        it('returns false for unknown role', () => {
            expect(isHiker({ role: 'admin' })).toBe(false);
            expect(isHiker({ role: '' })).toBe(false);
        });

        it('handles user with additional properties', () => {
            expect(isHiker({
                role: 'hiker',
                user_id: 1,
                name: 'Hiker User',
                email: 'hiker@example.com'
            })).toBe(true);
        });
    });
});