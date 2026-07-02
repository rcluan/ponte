import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

type Status = 'idle' | 'loading' | 'error';

export default function LoginScreen(): React.ReactElement {
  const { t } = useTranslation();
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
          <p>{t('login.tagline')}</p>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="email">{t('login.emailLabel')}</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('login.emailPlaceholder')}
              autoComplete="email"
              disabled={status === 'loading'}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="password">{t('login.passwordLabel')}</label>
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
            {status === 'loading' ? t('login.signingIn') : t('login.signIn')}
          </button>
        </form>
      </div>
    </div>
  );
}
