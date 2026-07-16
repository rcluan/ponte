interface Window {
  ponte: {
    getQrCode: () => Promise<{
      dataUrl: string;
      workstationId: string;
      name: string;
      linkCode: string | null;
    } | null>;

    onLinkState: (
      cb: (payload: { type: string; code?: string }) => void,
    ) => () => void;
  };
}
