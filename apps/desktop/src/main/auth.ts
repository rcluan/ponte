import { app } from 'electron';
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';

interface AuthState {
  token: string;
  email: string;
}

const AUTH_FILE = path.join(app.getPath('userData'), 'auth.json');
const DEVICE_FILE = path.join(app.getPath('userData'), 'device.json');

let current: AuthState | null = null;

export function loadPersistedAuth(): AuthState | null {
  try {
    const raw = fs.readFileSync(AUTH_FILE, 'utf-8');
    current = JSON.parse(raw) as AuthState;
    return current;
  } catch {
    return null;
  }
}

export function saveAuth(state: AuthState): void {
  current = state;
  fs.mkdirSync(path.dirname(AUTH_FILE), { recursive: true });
  fs.writeFileSync(AUTH_FILE, JSON.stringify(state), 'utf-8');
}

export function clearAuth(): void {
  current = null;
  try { fs.unlinkSync(AUTH_FILE); } catch { /* already absent */ }
}

export function getToken(): string | null {
  return current?.token ?? null;
}

// Device ID is stable across sessions and survives sign-outs
export function getDeviceId(): string {
  try {
    const raw = fs.readFileSync(DEVICE_FILE, 'utf-8');
    return (JSON.parse(raw) as { id: string }).id;
  } catch {
    const id = randomUUID();
    fs.mkdirSync(path.dirname(DEVICE_FILE), { recursive: true });
    fs.writeFileSync(DEVICE_FILE, JSON.stringify({ id }), 'utf-8');
    return id;
  }
}

type LoginResult =
  | { ok: true; token: string }
  | { ok: false; error: string };

export async function loginWithApi(email: string, _password: string): Promise<LoginResult> {
  // Dev bypass: skip real API call until auth endpoint is implemented
  if (process.env['NODE_ENV'] === 'development') {
    return { ok: true, token: `dev-token-${email}` };
  }

  const base = process.env['PONTE_API_URL'] ?? 'http://localhost:3001';
  try {
    const res = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: _password }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({})) as { message?: string };
      return { ok: false, error: body.message ?? 'Login failed' };
    }
    const { token } = await res.json() as { token: string };
    return { ok: true, token };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}
