import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

const TIMEOUT_SECONDS = 60;

export default function PairingCodeScreen() {
  const { t } = useTranslation();
  const [code, setCode] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(TIMEOUT_SECONDS);

  useEffect(() => {
    window.ponte.getPairingCode().then(setCode);
  }, []);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const id = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [secondsLeft]);

  return (
    <div className="pairing">
      <p className="label">{t('pairing.instruction')}</p>
      <div className="code">{code ?? '------'}</div>
      <p className="expires">
        {secondsLeft > 0 ? t('pairing.expiresIn', { count: secondsLeft }) : t('pairing.expired')}
      </p>
    </div>
  );
}
