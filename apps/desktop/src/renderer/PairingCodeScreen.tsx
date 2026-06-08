import { useEffect, useState } from 'react';

const TIMEOUT_SECONDS = 60;

export default function PairingCodeScreen() {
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
      <p className="label">Enter this code in the mobile app</p>
      <div className="code">{code ?? '------'}</div>
      <p className="expires">
        {secondsLeft > 0 ? `Expires in ${secondsLeft}s` : 'Expired'}
      </p>
    </div>
  );
}
