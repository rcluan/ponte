import React, { useState } from 'react';

type Status = 'idle' | 'loading' | 'error';

export default function LoginScreen(): React.ReactElement {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email || !password) return;

    setStatus('loading');
    setErrorMsg('');

    const result = await window.ponte.login(email, password);

    if (result.ok) {
      // Main process takes over from here — hides this window and shows the tray.
      // No state update needed; the window will simply disappear.
    } else {
      setStatus('error');
      setErrorMsg(result.error);
    }
  }

  return (
    <div className="screen">
      <div className="card">
        <div className="brand">
          <h1>Ponte</h1>
          <p>Remote Claude Code Interface</p>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              disabled={status === 'loading'}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete="current-password"
              disabled={status === 'loading'}
              required
            />
          </div>

          {status === 'error' && (
            <p className="error" role="alert">{errorMsg}</p>
          )}

          <button type="submit" disabled={status === 'loading' || !email || !password}>
            {status === 'loading' ? 'Signing in…' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}
