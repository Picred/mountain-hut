import { dbAll, dbGet, dbRun } from '../../utils/dbHelpers.js';
import { normalizeEmail } from '../../utils/validator.js';
import NotFoundError from '../errors/NotFoundError.js';
import ConflictError from '../errors/ConflictError.js';

// Registered hikers whose name, email or phone contains the text (case insensitive).
export const searchHikers = (text) =>
  dbAll(
    `
    SELECT user_id AS userId, name, email, phone
    FROM users
    WHERE role = 'hiker'
        AND (instr(lower(name), lower(?1)) > 0
            OR instr(lower(email), lower(?1)) > 0
            OR instr(COALESCE(phone, ''), ?1) > 0)
    ORDER BY name, user_id
`,
    [text],
  );

// Retrieves a registered hiker using the provided connection.
export const getRegisteredHiker = async (userId, connection) => {
  const hiker = await dbGet(
    `
        SELECT user_id AS userId, name, email, phone
        FROM users
        WHERE user_id = ? AND role = 'hiker'
    `,
    [userId],
    connection,
  );

  if (!hiker) {
    throw new NotFoundError('HIKER_NOT_FOUND');
  }

  return hiker;
};

// Creates a regular hiker account within the caller's transaction.
// The temporary password must be changed at the first login.
export const createRegisteredHiker = async (newHiker, connection) => {
  const email = normalizeEmail(newHiker.email);

  const existingUser = await dbGet(
    'SELECT user_id FROM users WHERE lower(email) = ?',
    [email],
    connection,
  );

  if (existingUser) {
    throw new ConflictError('EMAIL_ALREADY_USED');
  }

  const { lastID } = await dbRun(
    `
        INSERT INTO users (name, email, phone, password_hash, salt, role, password_to_change, notes, emergency_contact)
        VALUES (?, ?, ?, ?, ?, 'hiker', 1, ?, ?)
    `,
    [
      newHiker.name,
      email,
      newHiker.phone,
      newHiker.passwordHash,
      newHiker.salt,
      newHiker.userNotes,
      newHiker.emergencyContact,
    ],
    connection,
  );

  return {
    userId: lastID,
    name: newHiker.name,
    email,
    phone: newHiker.phone,
  };
};
