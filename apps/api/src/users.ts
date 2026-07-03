import { randomUUID, scryptSync, randomBytes, timingSafeEqual } from 'crypto';

export type Plan = 'free' | 'paid';

interface User {
  userId: string;
  email: string;
  passwordHash: string;
  salt: string;
  plan: Plan;
  token: string;
}

const usersByEmail = new Map<string, User>();
const usersByToken = new Map<string, User>();

function hashPassword(password: string, salt: string): string {
  return scryptSync(password, salt, 64).toString('hex');
}

export type AuthResult =
  | { ok: true; token: string }
  | { ok: false; error: string };

export function registerUser(email: string, password: string): AuthResult {
  const normalized = email.toLowerCase().trim();
  if (usersByEmail.has(normalized)) {
    return { ok: false, error: 'An account with this email already exists' };
  }
  const salt = randomBytes(16).toString('hex');
  const passwordHash = hashPassword(password, salt);
  const token = randomUUID();
  const user: User = {
    userId: randomUUID(),
    email: normalized,
    passwordHash,
    salt,
    plan: 'free',
    token,
  };
  usersByEmail.set(normalized, user);
  usersByToken.set(token, user);
  return { ok: true, token };
}

export function loginUser(email: string, password: string): AuthResult {
  const normalized = email.toLowerCase().trim();
  const user = usersByEmail.get(normalized);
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
  return usersByToken.get(token);
}
