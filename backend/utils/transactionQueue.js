import sqlite from 'sqlite3';
import { DB_PATH } from '../db/db.js';
import { dbRun } from './dbHelpers.js';

/**
 * Runs write transactions one at a time inside this process.
 *
 * Each transaction uses its own SQLite connection and waits for the write lock
 * inside one of the (only 4) threads Node dedicates to SQLite. If more than 4
 * transactions wait at the same time, the one holding the lock cannot get a
 * thread to finish and release it, and the others fail with SQLITE_BUSY.
 * Queueing the transactions avoids it.
 *
 * Usage: await runExclusive(() => doTransaction());
 */
let tail = Promise.resolve();

export const runExclusive = task => {
    const result = tail.then(task);
    // The queue keeps going even if a task fails.
    tail = result.then(() => {}, () => {});
    return result;
};



/**
 * Runs task(connection) inside a write transaction on a dedicated connection,
 * queued with runExclusive. Commits on success, rolls back on error.
 */
export const inTransaction = task => runExclusive(async () => {
    const connection = new sqlite.Database(DB_PATH, sqlite.OPEN_READWRITE);
    let started = false;
    try {
        await dbRun('PRAGMA foreign_keys = ON', [], connection);
        await dbRun('BEGIN IMMEDIATE', [], connection);
        started = true;

        const result = await task(connection);

        await dbRun('COMMIT', [], connection);
        started = false;
        return result;
    } catch (err) {
        if (started) {
            try {
                await dbRun('ROLLBACK', [], connection);
            } catch (rollbackErr) {
                console.error('Rollback failed:', rollbackErr);
            }
        }
        throw err;
    } finally {
        await new Promise(resolve => {
            connection.close(err => {
                if (err) console.error('Failed to close database connection:', err);
                resolve();
            });
        });
    }
});