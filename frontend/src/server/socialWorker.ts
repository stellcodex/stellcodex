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
  if (next && next.post.planned <= now) {
    const result = await processPost(
      store,
      next.p,
      { kind: "dispatch", id: next.post.id },
      write,
    );
    if (result.error && next.post.status === "scheduled") {
      next.post.status = "blocked";
      (next.post.history ??= []).push({ at: now, action: result.error });
      await write();
    }
    return;
  }
  for (const p of store.profiles) {
    for (const n of ["youtube", "x", "tiktok", "linkedin"] as const) {
      const a = p.social?.[n];
      if (
        !a?.refresh ||
        a.expires > now + 600000 ||
        now - (a.failed ?? 0) < 1800000
      )
        continue;
      try {
        await renewAccess(n, a, appFor(store, n), write);
        delete a.failed;
      } catch {
        a.failed = now;
      }
    }
  }
  store.background.last = now;
  await write();
  const due = store.profiles
    .filter(
      (p) => p.monitor?.enabled && now - (p.monitor.last || 0) >= 6 * 3600000,
    )
    .sort((a, b) => (a.monitor.last || 0) - (b.monitor.last || 0))[0];
  if (due) {
    await scan(store, due, write);
    return;
  }
  const inbox = store.profiles
    .filter((p) => p.syncing && now - p.syncing.last >= 1500000)
    .sort((a, b) => a.syncing.last - b.syncing.last)[0];
  if (inbox) await syncNext(store, inbox, write);
}
