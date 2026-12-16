import crypto from 'node:crypto';
import { hashPassword } from '../models/dao/authenticationDAO.js';
import BadRequestError from '../models/errors/BadRequestError.js';
import { isNonEmptyString } from '../utils/validator.js';

/**
 * Reads the hiker an employee is registering a reservation or hike for:
 * - { userId }: a registered hiker
 * - { name, email, phone, emergency_contact, notes }: a new hiker, registered
 *   with a random password that must be changed at the first login
 *   (emergency_contact and notes are optional fields)
 * - { name, phone? }: a temporary hiker, who cannot log in
 *   (only allowed when allowGuest is true)
 */
export const readHiker = async (hiker, employeeId, allowGuest = true) => {
  if (!hiker || typeof hiker !== 'object' || Array.isArray(hiker)) {
    throw new BadRequestError('INVALID_INPUT');
  }

  if (hiker.userId !== undefined) {
    if (!Number.isInteger(hiker.userId) || hiker.userId <= 0) {
      throw new BadRequestError('INVALID_INPUT');
    }
    return { userId: hiker.userId, byEmployee: { employeeId } };
  }

  if (hiker.email !== undefined) {
    const { name, email, phone, emergency_contact, notes } = hiker;
    const emergencyContact =
      typeof emergency_contact === 'string' ? emergency_contact.trim() || null : null;

    const userNotes = typeof notes === 'string' ? notes.trim() || null : null;
    if (![name, email, phone].every(isNonEmptyString)) {
      throw new BadRequestError('INVALID_INPUT');
    }
    const password = crypto.randomBytes(9).toString('base64url');
    const { salt, passwordHash } = await hashPassword(password);
    return {
      userId: null,
      temporaryPassword: password,
      byEmployee: {
        employeeId,
        newHiker: {
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          salt,
          passwordHash,
          emergencyContact,
          userNotes,
        },
      },
    };
  }

  if (
    !allowGuest ||
    !isNonEmptyString(hiker.name) ||
    (hiker.phone !== undefined && typeof hiker.phone !== 'string')
  ) {
    throw new BadRequestError('INVALID_INPUT');
  }

  return {
    userId: null,
    byEmployee: {
      employeeId,
      guest: { name: hiker.name.trim(), phone: hiker.phone?.trim() || null },
    },
  };
};
