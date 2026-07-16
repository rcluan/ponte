import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface QrData {
  dataUrl: string;
  workstationId: string;
  name: string;
}

export default function QrCodeScreen(): React.ReactElement {
  const { t } = useTranslation();
  const [data, setData] = useState<QrData | null>(null);

  useEffect(() => {
    window.ponte.getQrCode().then(setData);
  }, []);

  return (
    <div className="screen">
      <button className="window-close" onClick={() => window.close()} aria-label="Close">✕</button>
      <div className="card qr-card">
        <div className="brand">
          <h1>{t('qr.title')}</h1>
          <p>{t('qr.subtitle')}</p>
        </div>

        <div className="qr-wrapper">
          {data ? (
            <img src={data.dataUrl} alt={t('qr.imageAlt')} className="qr-image" />
          ) : (
            <div className="qr-placeholder" />
          )}
        </div>

        {data && (
          <div className="qr-meta">
            <span className="qr-label">{t('qr.workstationLabel')}</span>
            <span className="qr-name">{data.name}</span>
          </div>
        )}
      </div>
    </div>
  );
}
