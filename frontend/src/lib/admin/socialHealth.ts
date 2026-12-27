import type { WorkerLog } from "./social";
export const slotMs = 30 * 60 * 1000;
export type RunSlot = { start: number; runs: number; failures: number };
export function finishRun(log: WorkerLog, started: number, failures: number) {
  const start = Math.floor(started / slotMs) * slotMs;
  const slots = (log.slots ?? []).filter((s) => s.start > start - 337 * slotMs);
  let current = slots.find((s) => s.start === start);
  if (!current) {
    current = { start, runs: 0, failures: 0 };
    slots.push(current);
  }
  current.runs++;
  current.failures += failures;
  log.slots = slots.slice(-337);
}
export function coverage(log: WorkerLog, now = Date.now()) {
  const end = Math.floor(now / slotMs) * slotMs;
  const byTime = new Map(log.slots?.map((s) => [s.start, s]));
  const windows = Array.from({ length: 48 }, (_, i) => {
    const start = end - (48 - i) * slotMs;
    const slot = byTime.get(start);
    return {
      start,
      slot,
      state: slot
        ? slot.failures
          ? "error"
          : "ok"
        : start < log.since
          ? "before"
          : "missing",
    };
  });
  return {
    windows,
    observed: windows.filter((w) => w.slot).length,
    missing: windows.filter((w) => w.state === "missing").length,
    failures: windows.reduce((total, w) => total + (w.slot?.failures ?? 0), 0),
  };
}
export function readNotice(input: {
  action?: unknown;
  network?: unknown;
  platform?: unknown;
  listen?: unknown;
}) {
  const { action } = input;
  if (
    (action === "socialCheck" && input.network !== "drive") ||
    action === "refresh" ||
    action === "socialInbox" ||
    (action === "checkNext" && input.platform !== "drive")
  )
    return "Seçili sağlayıcıdan tek seferlik veri okuma";
  if (action === "listen") {
    const cmd = input.listen as
      | { kind?: string; enabled?: boolean }
      | undefined;
    if (cmd?.kind === "scan" || cmd?.kind === "collect")
      return "Bağlı platformlardan tek seferlik veri okuma";
    if (cmd?.enabled && (cmd.kind === "sync" || cmd.kind === "watch"))
      return cmd.kind === "sync"
        ? "Desteklenen bağlı hesaplarda sürekli kutu eşitleme"
        : "Seçilen kaynaklarda düzenli marka taraması";
  }
  return "";
}
