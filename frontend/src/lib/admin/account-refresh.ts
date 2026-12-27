type RefreshClient = {
  info: { profile: string };
  call: (data: Record<string, unknown>) => Promise<{
    notice?: string;
    social?: Record<string, unknown>;
  }>;
};

export type RefreshSnapshot = {
  client: RefreshClient;
  busy: boolean;
  paused: boolean;
  active: boolean;
};
export type RefreshState = { running: boolean; lastDrive: number };

type RefreshOptions = {
  state: RefreshState;
  read: () => RefreshSnapshot;
  visible: () => boolean;
  status: (message: string) => void;
  manual?: boolean;
  now?: () => number;
};

const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** One measurement at a time; re-read committed UI/profile state after awaits. */
export async function refreshOwnerAccounts({
  state,
  read,
  visible,
  status,
  manual = false,
  now = Date.now,
}: RefreshOptions): Promise<void> {
  const first = read();
  if (state.running || !first.active || first.busy || first.paused || !visible())
    return;

  const profile = first.client.info.profile;
  const currentProfile = () => {
    const current = read();
    return current.active && current.client.info.profile === profile
      ? current
      : undefined;
  };
  state.running = true;
  status("Hesaplar kontrol ediliyor…");
  try {
    const result = await first.client.call({ action: "measure", manual });
    const current = currentProfile();
    if (!current) return;
    status(result.notice || "");
    const at = now();
    if (
      !current.paused &&
      !current.busy &&
      visible() &&
      result.social?.drive &&
      (manual || at - state.lastDrive >= 3600000)
    ) {
      state.lastDrive = at;
      try {
        await current.client.call({ action: "socialCheck", network: "drive" });
      } catch (error) {
        if (currentProfile())
          status((result.notice || "") + " · Google Drive: " + message(error));
      }
    }
  } catch (error) {
    if (currentProfile()) status("Kontrol başarısız. " + message(error));
  } finally {
    state.running = false;
  }
}
