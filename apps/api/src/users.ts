import { randomUUID, scryptSync, randomBytes, timingSafeEqual } from 'crypto';
import db from './db.js';

export type Plan = 'free' | 'paid';

export interface User {
  userId: string;
  email: string;
  passwordHash: string;
  salt: string;
  plan: Plan;
  token: string;
}

function hashPassword(password: string, salt: string): string {
  return scryptSync(password, salt, 64).toString('hex');
}

export type AuthResult =
  | { ok: true; token: string }
  | { ok: false; error: string };

const insertUser = db.prepare(`
  INSERT INTO users (userId, email, passwordHash, salt, plan, token)
  VALUES (@userId, @email, @passwordHash, @salt, @plan, @token)
`);

const getByEmail = db.prepare(`SELECT * FROM users WHERE email = ?`);
const getByToken = db.prepare(`SELECT * FROM users WHERE token = ?`);

export function registerUser(email: string, password: string): AuthResult {
  const normalized = email.toLowerCase().trim();
  if (getByEmail.get(normalized)) {
    return { ok: false, error: 'An account with this email already exists' };
  }
  const salt = randomBytes(16).toString('hex');
  const user: User = {
    userId: randomUUID(),
    email: normalized,
    passwordHash: hashPassword(password, salt),
    salt,
    plan: 'free',
    token: randomUUID(),
  };
  insertUser.run(user);
  return { ok: true, token: user.token };
}

export function loginUser(email: string, password: string): AuthResult {
  const normalized = email.toLowerCase().trim();
  const user = getByEmail.get(normalized) as User | undefined;
  if (!user) {
    return { ok: false, error: 'Invalid email or password' };
  }
  const actual = Buffer.from(hashPassword(password, user.salt), 'hex');
  const expected = Buffer.from(user.passwordHash, 'hex');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return { ok: false, error: 'Invalid email or password' };
  }
  return { ok: true, token: user.token };
}

export function getUserByToken(token: string): User | undefined {
  return getByToken.get(token) as User | undefined;
}
