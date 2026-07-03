interface Window {
  ponte: {
    getQrCode: () => Promise<{
      dataUrl: string;
      workstationId: string;
      name: string;
    } | null>;

    getPairingCode: () => Promise<string | null>;
  };
}
