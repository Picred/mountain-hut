import crypto from "crypto";
import db from '../../db/db.js'; 
import { normalizeEmail } from '../../utils/validator.js';

// Look for user for login
export const getUser = (email, password) => {
    return new Promise((resolve, reject) => {
        const sql = `
            SELECT *
            FROM USERS
            WHERE lower(email) = ?
        `;

        db.get(sql, [normalizeEmail(email)], (err, row) => {
            if (err) return reject(err);
            if (!row) return resolve(false);

            const user = { 
                user_id: row.user_id, 
                name: row.name,
                email: row.email, 
                role: row.role,
                phone: row.phone,
                emergency_contact: row.emergency_contact,
                notes: row.notes,
                passwordToChange: row.password_to_change === 1
            };

            crypto.scrypt(password, row.salt, 32, (err, hashedPassword) => {
                if (err) return reject(err);

                const dbPasswordHash = Buffer.from(row.password_hash, "hex");

                if (dbPasswordHash.length !== hashedPassword.length || 
                    !crypto.timingSafeEqual(dbPasswordHash, hashedPassword)) {
                    return resolve(false);
                }

                resolve(user);
            });
        });
    });
};


// Hashes a password with a new random salt, in the format checked by getUser
export const hashPassword = (password) => {
    return new Promise((resolve, reject) => {
        const salt = crypto.randomBytes(16).toString('hex');

        crypto.scrypt(password, salt, 32, (err, hashedPassword) => {
            if (err) return reject(err);
            resolve({ salt, passwordHash: hashedPassword.toString('hex') });
        });
    });
};


// Crea un nuovo utente nel database
export const createUser = (name, email, phone, password, emergency_contact, notes, role = 'hiker') => {
    return new Promise((resolve, reject) => {
        email = normalizeEmail(email);
        const salt = crypto.randomBytes(16).toString('hex');
        


        crypto.scrypt(password, salt, 32, (err, hashedPassword) => {
            if (err) return reject(err);

            const sql = `
                INSERT INTO USERS (name, email, phone, password_hash, salt, role, notes, emergency_contact)
                VALUES (?, ?, ?, ?, ?, ?,?,?)
            `;
            const passwordHashHex = hashedPassword.toString('hex');

            db.run(sql, [name, email, phone, passwordHashHex, salt, role, notes, emergency_contact], function (err) {
                if (err) {
                    if (err.message && err.message.includes('UNIQUE constraint failed')) {
                        return resolve({ isDuplicate: true });
                    }
                    return reject(err);
                }

                // this.lastID restituisce l'user_id generato da SQLite
                return resolve({ 
                    user_id: this.lastID, 
                    name,
                    email,
                    phone,
                    role,
                    notes,
                    emergency_contact
                });
            });
        });
    });
};


export const changePassword = (user_id, newPassword, passwordToChange = 0) => {
    return new Promise((resolve, reject)=> {
        const salt = crypto.randomBytes(16).toString('hex');

        crypto.scrypt(newPassword, salt, 32, (err, hashedPassword) => {
            if (err) return reject(err);

            const sql = `
                UPDATE users
                SET salt = ?, password_hash = ?, password_to_change = ?,
                reset_token_hash = NULL, reset_token_expires_at = NULL
                WHERE user_id = ?
            `;

            const passwordHashHex = hashedPassword.toString('hex');

            db.run(sql, [salt, passwordHashHex, passwordToChange, user_id], function (err) {
                if (err) return reject(err);
                resolve(this.changes === 1);
            });
        });
        
    })
}

export const getHikerByEmail = (email) => {
    return new Promise((resolve,reject) => {
        const sql = `
        SELECT user_id, name, email, role
        FROM users
        WHERE lower(email) = ? AND role = 'hiker'
        `

        db.get(sql, [normalizeEmail(email)], (err,row) => {
            if(err) return reject(err);
            if(!row) return resolve(null);
            return resolve({
                user_id: row.user_id,
                name: row.name,
                email: row.email,
                role: row.role,
            })
            
        })
    })
}

// Saves the hash of a password reset token, replacing any previous one
export const saveResetToken = (user_id, tokenHash, expiresAt) => {
    return new Promise((resolve, reject) => {
        const sql = `
            UPDATE users
            SET reset_token_hash = ?, reset_token_expires_at = ?
            WHERE user_id = ?
        `;

        db.run(sql, [tokenHash, expiresAt, user_id], function (err) {
            if (err) return reject(err);
            resolve(this.changes === 1);
        });
    });
};

// The user with this reset token, if it has not expired (null otherwise)
export const getUserByResetToken = (tokenHash) => {
    return new Promise((resolve, reject) => {
        const sql = `
            SELECT user_id
            FROM users
            WHERE reset_token_hash = ? AND reset_token_expires_at > ?
        `;

        db.get(sql, [tokenHash, new Date().toISOString()], (err, row) => {
            if (err) return reject(err);
            resolve(row ? { user_id: row.user_id } : null);
        });
    });
};