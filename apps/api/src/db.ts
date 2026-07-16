import Database from 'better-sqlite3';
import { mkdirSync } from 'fs';
import { dirname, resolve } from 'path';

const dbPath = resolve(process.env['DATABASE_PATH'] ?? 'ponte.db');
mkdirSync(dirname(dbPath), { recursive: true });

const db: Database.Database = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    userId       TEXT PRIMARY KEY,
    email        TEXT UNIQUE NOT NULL,
    passwordHash TEXT NOT NULL,
    salt         TEXT NOT NULL,
    plan         TEXT NOT NULL DEFAULT 'free',
    token        TEXT UNIQUE NOT NULL
  );

  CREATE TABLE IF NOT EXISTS workstations (
    workstationId TEXT PRIMARY KEY,
    localId       TEXT UNIQUE NOT NULL,
    hostname      TEXT NOT NULL,
    os            TEXT NOT NULL,
    ipAddress     TEXT,
    registeredAt  INTEGER NOT NULL,
    lastSeenAt    INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS link_codes (
    code          TEXT PRIMARY KEY,
    workstationId TEXT NOT NULL,
    publicKey     TEXT NOT NULL,
    api           TEXT NOT NULL,
    expiresAt     INTEGER NOT NULL
  );
`);

export default db;
