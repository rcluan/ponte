interface Window {
  ponte: {
    login: (
      email: string,
      password: string,
    ) => Promise<{ ok: true; token: string } | { ok: false; error: string }>;

    getQrCode: () => Promise<{
      dataUrl: string;
      workstationId: string;
      name: string;
    } | null>;

    getPairingCode: () => Promise<string | null>;
  };
}
