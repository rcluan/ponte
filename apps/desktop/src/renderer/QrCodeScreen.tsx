import React, { useEffect, useState } from 'react';

interface QrData {
  dataUrl: string;
  workstationId: string;
  name: string;
}

export default function QrCodeScreen(): React.ReactElement {
  const [data, setData] = useState<QrData | null>(null);

  useEffect(() => {
    window.ponte.getQrCode().then(setData);
  }, []);

  return (
    <div className="screen">
      <div className="card qr-card">
        <div className="brand">
          <h1>Link Workstation</h1>
          <p>Scan with the Ponte mobile app</p>
        </div>

        <div className="qr-wrapper">
          {data ? (
            <img src={data.dataUrl} alt="Workstation QR code" className="qr-image" />
          ) : (
            <div className="qr-placeholder" />
          )}
        </div>

        {data && (
          <div className="qr-meta">
            <span className="qr-label">Workstation</span>
            <span className="qr-name">{data.name}</span>
          </div>
        )}
      </div>
    </div>
  );
}
