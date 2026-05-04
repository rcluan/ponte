interface Window {
  ponte: {
    login: (
      email: string,
      password: string,
    ) => Promise<{ ok: true; token: string } | { ok: false; error: string }>;
  };
}
