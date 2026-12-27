import { finishRun } from "../lib/admin/socialHealth";
import { workerState } from "./socialRuntime";
import { queue } from "./socialQueue";
import { processPost } from "./socialPublish";
import { renewAccess } from "./socialAccounts";
import { appFor } from "./connectionVault";
import { scan, syncNext } from "./socialListening";
export async function tick(id: string) {
  const state = await workerState(id);
  if (!state) return;
  const { store, write } = state;
  const now = Date.now();
  const planned = store.profiles
    .flatMap((p) =>
      (p.posts ?? [])
        .filter(
          (x) =>
            x.status === "scheduled" &&
            x.approved &&
            x.scheduledFor &&
            x.planned,
        )
        .map((post) => ({ p, post })),
    )
    .sort((a, b) => a.post.planned - b.post.planned);
  const next = planned[0];
  // Reserve the next wake-up before work. A daily cron repairs a stalled chain.
  const wake =
    next && next.post.planned <= now
      ? now + 30000
      : Math.min(
          next?.post.planned ?? Infinity,
          (Math.floor(now / 1800000) + 1) * 1800000,
        );
  await queue(id, wake, "wake-" + Math.floor(wake / 30000));
  const log = store.background;
  log.last = now;
  log.next = wake;
  let failures = 0;
  function record(task: string, ok: boolean, detail?: string) {
    const at = Date.now();
    if (ok) log.success = at;
    else failures++;
    log.events = [{ at, task, ok, detail }, ...(log.events ?? [])].slice(0, 60);
  }
  if (next && next.post.planned <= now) {
    const result = await processPost(
      store,
      next.p,
      { kind: "dispatch", id: next.post.id },
      write,
    );
    record("Plan · " + next.post.channel, !result.error, result.error);
    if (result.error && next.post.status === "scheduled") {
      next.post.status = "blocked";
      (next.post.history ??= []).push({ at: now, action: result.error });
    }
    finishRun(log, now, failures);
    await write();
    return;
  }
  for (const p of store.profiles) {
    for (const n of [
      "youtube",
      "x",
      "tiktok",
      "linkedin",
      "business",
      "pinterest",
    ] as const) {
      const a = p.social?.[n];
      if (
        !a?.refresh ||
        a.expires > now + 600000 ||
        now - (a.failed ?? 0) < 1800000
      )
        continue;
      try {
        await renewAccess(n, a, appFor(store, n), write);
        if (a.expires <= Date.now() + 600000) throw Error("renewal incomplete");
        delete a.failed;
        record("Erişim · " + n, true);
      } catch {
        a.failed = now;
        record(
          "Erişim · " + n,
          false,
          "Yenileme tamamlanamadı. İzinleri kontrol edin.",
        );
      }
    }
  }

  const due = store.profiles
    .filter(
      (p) =>
        p.monitor?.enabled &&
        p.monitor.approvedAt &&
        now - (p.monitor.last || 0) >= 6 * 3600000,
    )
    .sort((a, b) => (a.monitor.last || 0) - (b.monitor.last || 0))[0];

  const inbox = store.profiles
    .filter((p) => p.syncing?.approvedAt && now - p.syncing.last >= 1500000)
    .sort((a, b) => a.syncing.last - b.syncing.last)[0];
  // Prefer the most overdue job so many monitors cannot starve inbox sync.
  if (
    due &&
    (!inbox ||
      (due.monitor.last || 0) + 21600000 <= inbox.syncing.last + 1500000)
  ) {
    await scan(store, due, write);
    record("Marka taraması", !due.monitor.error, due.monitor.error);
  } else if (inbox) {
    await syncNext(store, inbox, write);
    record(
      "Kutu eşitleme",
      !inbox.syncing.failed,
      inbox.syncing.failed
        ? "Kaynak, yetki veya kota kontrolü gerekli."
        : undefined,
    );
  } else if (!log.events?.some((e) => e.at >= now))
    record("Kuyruk kontrolü", true);
  finishRun(log, now, failures);
  await write();
}
