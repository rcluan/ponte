import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

type LinkState = 'qr' | 'code' | 'success';

interface QrData {
  dataUrl: string;
  workstationId: string;
  name: string;
  linkCode: string | null;
}

export default function LinkingScreen(): React.ReactElement {
  const { t } = useTranslation();
  const [linkState, setLinkState] = useState<LinkState>('qr');
  const [qrData, setQrData] = useState<QrData | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(60);

  useEffect(() => {
    window.ponte.getQrCode().then(setQrData);
  }, []);

  useEffect(() => {
    return window.ponte.onLinkState((payload) => {
      if (payload.type === 'code') {
        setPairingCode(payload.code ?? null);
        setCountdown(60);
        setLinkState('code');
      } else if (payload.type === 'success') {
        setLinkState('success');
      } else if (payload.type === 'qr') {
        setLinkState('qr');
      }
    });
  }, []);

  useEffect(() => {
    if (linkState !== 'code' || countdown <= 0) return;
    const id = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [linkState, countdown]);

  if (linkState === 'qr') {
    return (
      <div className="screen">
        <button className="window-close" onClick={() => window.close()} aria-label="Close">
          ✕
        </button>
        <div className="card qr-card">
          <div className="brand">
            <h1>{t('qr.title')}</h1>
            <p>{t('qr.subtitle')}</p>
          </div>
          <div className="qr-wrapper">
            {qrData ? (
              <img src={qrData.dataUrl} alt={t('qr.imageAlt')} className="qr-image" />
            ) : (
              <div className="qr-placeholder" />
            )}
          </div>
          {qrData && (
            <div className="qr-meta">
              <span className="qr-label">{t('qr.workstationLabel')}</span>
              <span className="qr-name">{qrData.name}</span>
            </div>
          )}
          {qrData?.linkCode && (
            <div className="link-code-hint">
              <span className="link-code-label">{t('qr.linkCodeHint')}</span>
              <span className="link-code-value">{qrData.linkCode}</span>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (linkState === 'code') {
    return (
      <div className="screen">
        <div className="code-card">
          <p className="label">{t('pairing.instruction')}</p>
          <div className="code">{pairingCode ?? '------'}</div>
          <p className="expires">
            {countdown > 0
              ? t('pairing.expiresIn', { count: countdown })
              : t('pairing.expired')}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="screen">
      <div className="link-success">
        <div className="link-success-icon">✓</div>
        <h2 className="link-success-title">{t('linking.successTitle')}</h2>
        <p className="link-success-sub">{t('linking.successSub')}</p>
      </div>
    </div>
  );
}
