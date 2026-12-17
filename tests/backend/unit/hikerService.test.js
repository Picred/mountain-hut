import { describe, expect, it } from 'vitest';
import BadRequestError from '../../../backend/models/errors/BadRequestError.js';
import { readHiker } from '../../../backend/services/hikerService.js';

const EMPLOYEE_ID = 10;

describe('readHiker', () => {
  describe('registered hiker (happy path & borderline)', () => {
    it('returns userId and byEmployee for a valid positive integer userId', async () => {
      await expect(readHiker({ userId: 1 }, EMPLOYEE_ID)).resolves.toEqual({
        userId: 1,
        byEmployee: { employeeId: EMPLOYEE_ID },
      });
    });

    it.each([
      ['zero', { userId: 0 }],
      ['negative', { userId: -3 }],
      ['float', { userId: 2.5 }],
      ['string', { userId: '5' }],
      ['null', { userId: null }],
    ])('throws BadRequestError when userId is %s', async (_, input) => {
      await expect(readHiker(input, EMPLOYEE_ID)).rejects.toThrow(BadRequestError);
    });
  });

  describe('new hiker (happy path & borderline)', () => {
    it('returns newHiker with generated temporaryPassword, salt, and passwordHash', async () => {
      const result = await readHiker(
        {
          name: '  Elena Verdi  ',
          email: ' elena@mountainhut.test ',
          phone: ' +39 333 0001111 ',
          emergency_contact: ' +39 333 9998888 ',
          notes: ' Vegetarian ',
        },
        EMPLOYEE_ID,
      );

      expect(result.userId).toBeNull();
      expect(typeof result.temporaryPassword).toBe('string');
      expect(result.temporaryPassword.length).toBeGreaterThan(0);
      expect(result.byEmployee.employeeId).toBe(EMPLOYEE_ID);
      expect(result.byEmployee.newHiker).toMatchObject({
        name: 'Elena Verdi',
        email: 'elena@mountainhut.test',
        phone: '+39 333 0001111',
        emergencyContact: '+39 333 9998888',
        userNotes: 'Vegetarian',
      });
      expect(typeof result.byEmployee.newHiker.salt).toBe('string');
      expect(typeof result.byEmployee.newHiker.passwordHash).toBe('string');
    });

    it('sets optional emergencyContact and userNotes to null when omitted or whitespace-only', async () => {
      const result = await readHiker(
        {
          name: 'Marco',
          email: 'marco@mountainhut.test',
          phone: '123456',
          emergency_contact: '   ',
        },
        EMPLOYEE_ID,
      );

      expect(result.byEmployee.newHiker.emergencyContact).toBeNull();
      expect(result.byEmployee.newHiker.userNotes).toBeNull();
    });

    it.each([
      ['missing name', { email: 'a@b.test', phone: '123' }],
      ['whitespace name', { name: '   ', email: 'a@b.test', phone: '123' }],
      ['empty email', { name: 'A', email: '', phone: '123' }],
      ['missing phone', { name: 'A', email: 'a@b.test' }],
      ['non-string phone', { name: 'A', email: 'a@b.test', phone: 123 }],
    ])('throws BadRequestError for new hiker with %s', async (_, input) => {
      await expect(readHiker(input, EMPLOYEE_ID)).rejects.toThrow(BadRequestError);
    });
  });

  describe('guest hiker (happy path, borderline & allowGuest)', () => {
    it('returns guest with trimmed name and phone when allowGuest is true', async () => {
      await expect(
        readHiker({ name: '  Guest Hiker  ', phone: ' 333123456 ' }, EMPLOYEE_ID),
      ).resolves.toEqual({
        userId: null,
        byEmployee: {
          employeeId: EMPLOYEE_ID,
          guest: { name: 'Guest Hiker', phone: '333123456' },
        },
      });
    });

    it('sets guest phone to null when omitted or whitespace-only', async () => {
      await expect(readHiker({ name: 'Guest', phone: '   ' }, EMPLOYEE_ID)).resolves.toEqual({
        userId: null,
        byEmployee: {
          employeeId: EMPLOYEE_ID,
          guest: { name: 'Guest', phone: null },
        },
      });
    });

    it('throws BadRequestError for guest hiker when allowGuest is false', async () => {
      await expect(readHiker({ name: 'Guest' }, EMPLOYEE_ID, false)).rejects.toThrow(
        BadRequestError,
      );
    });

    it('still allows registered hiker when allowGuest is false', async () => {
      await expect(readHiker({ userId: 7 }, EMPLOYEE_ID, false)).resolves.toEqual({
        userId: 7,
        byEmployee: { employeeId: EMPLOYEE_ID },
      });
    });
  });

  describe('extreme / malformed inputs', () => {
    it.each([
      ['null', null],
      ['undefined', undefined],
      ['array', []],
      ['string', 'hiker'],
      ['number', 42],
      ['empty object', {}],
      ['whitespace-only guest name', { name: '   ' }],
      ['non-string guest phone', { name: 'Guest', phone: 12345 }],
    ])('throws BadRequestError when input is %s', async (_, input) => {
      await expect(readHiker(input, EMPLOYEE_ID)).rejects.toThrow(BadRequestError);
    });
  });
});
