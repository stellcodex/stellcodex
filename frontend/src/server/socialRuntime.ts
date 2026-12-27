import { createHmac, createHash, timingSafeEqual } from "node:crypto";
import { list, get, put, del, BlobPreconditionFailedError } from "@vercel/blob";
import { seal, unseal, type Store, type Profile } from "./connectionVault";
export const namespace = (path: string) =>
  createHash("sha256").update(path).digest("hex");
export const ready = () =>
  process.env.VERCEL_ENV === "production" &&
  !!process.env.STELL_SOCIAL_WORKER_KEY;
export function authorize(id: string) {
  if (!ready() || !/^([0-9a-f]{64}|probe)$/.test(id))
    throw Error("Worker unavailable");
  return createHmac("sha256", process.env.STELL_SOCIAL_WORKER_KEY!)
    .update("queue:" + id)
    .digest("hex");
}
function key(id: string) {
  if (!ready()) throw Error("Worker unavailable");
  return createHmac("sha256", process.env.STELL_SOCIAL_WORKER_KEY!)
    .update("storage:" + id)
    .digest("hex");
}
export type Envelope = {
  privateFile: string;
  privateData: string;
  runtime: string;
};
// Explicit allowlist. The worker cannot decrypt the user vault, AI keys or Drive.
function snapshot(store: Store): Store {
  const { drive, ...apps } = store.apps ?? {};
  return {
    background: store.background,
    apps,
    profiles: store.profiles.map((p) => {
      const { drive: unused, ...social } = p.social ?? {};
      const { drive: ignore, ...readUsage } = p.readUsage ?? {};
      const { drive: omit, ...readLimits } = p.readLimits ?? {};
      return {
        id: p.id,
        label: "",
        keys: {},
        social,
        readUsage,
        readLimits,
        meta: p.meta,
        syncing: p.syncing,
        interactions: p.syncing ? p.interactions : undefined,
        monitor: p.monitor,
        posts: p.posts
          ?.filter(
            (x) => x.scheduledFor && x.approved && x.channel !== "youtube",
          )
          .map(({ versions, ...post }) => post),
      };
    }),
  };
}
export async function encode(
  file: string,
  id: string,
  s: Store,
  password: string,
) {
  if (!s.background) return seal(file, password, s);
  const privateData = await seal(
    file,
    password,
    Object.assign({}, s, { recoverSocial: key(id) }),
  );
  return JSON.stringify({
    privateFile: file,
    privateData,
    runtime: await seal(file, key(id), snapshot(s)),
  });
}
export async function decode(
  file: string,
  id: string,
  data: string,
  password: string,
) {
  if (!data.startsWith("{")) return unseal(file, password, data);
  const env: Envelope = JSON.parse(data);
  const s = await unseal(env.privateFile, password, env.privateData);
  const socialKey = (s as Store & { recoverSocial?: string }).recoverSocial;
  delete (s as Store & { recoverSocial?: string }).recoverSocial;
  const other = await unseal(file, socialKey ?? key(id), env.runtime);
  s.background = other.background;
  for (const p of s.profiles) {
    const q = other.profiles.find((a) => a.id === p.id);
    if (!q) throw Error("Unknown profile");
    Object.assign((p.social ??= {}), q.social);
    Object.assign((p.readUsage ??= {}), q.readUsage);
    p.monitor = q.monitor;
    if (q.syncing) {
      p.syncing = q.syncing;
      p.interactions = q.interactions;
    }
    if (q.meta) p.meta = q.meta;
    p.posts = p.posts?.map((x) => {
      const runtime = q.posts?.find((y) => y.id === x.id);
      return runtime ? { ...runtime, versions: x.versions } : x;
    });
  }
  return s;
}
export function revisions(id: string, original?: string) {
  const log = "owner-revisions/v1/" + id + "/";
  const slot = (v: number) =>
    v === 0 ? original! : log + String(v).padStart(12, "0") + ".bin";
  async function read(signal = AbortSignal.timeout(10000)) {
    let cursor: string | undefined,
      version = 0;
    do {
      const page = await list({ prefix: log, cursor, abortSignal: signal });
      for (const b of page.blobs) {
        const match = b.pathname.slice(log.length).match(/^(\d{12})\.bin$/);
        if (match) version = Math.max(version, Number(match[1]));
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    if (!version && !original) return null;
    const file = slot(version);
    const blob = await get(file, {
      access: "private",
      useCache: false,
      abortSignal: signal,
    });
    if (!blob && !version) return null;
    if (!blob?.stream) throw Error("Missing vault stream");
    const encrypted = await new Response(blob.stream).text();
    if (!encrypted) throw Error("Empty vault");
    return { file, encrypted, version };
  }
  async function save(version: number, encrypted: string) {
    const file = slot(version);
    await put(file, encrypted, {
      access: "private",
      allowOverwrite: false,
      addRandomSuffix: false,
      contentType: "text/plain",
    });
    let confirmed = await read();
    for (const ms of [150, 450]) {
      if (confirmed && confirmed.version >= version) break;
      await new Promise((r) => setTimeout(r, ms));
      confirmed = await read();
    }
    if (
      !confirmed ||
      confirmed.file !== file ||
      confirmed.encrypted !== encrypted
    )
      throw new BlobPreconditionFailedError();
    if (version > 2) await del(slot(version - 2)).catch(() => {});
    return confirmed;
  }
  return { read, save, slot };
}
export async function workerState(id: string) {
  const rev = revisions(id);
  const item = await rev.read();
  if (!item?.encrypted.startsWith("{")) return;
  let version = item.version;
  const env: Envelope = JSON.parse(item.encrypted);
  const store = await unseal(item.file, key(id), env.runtime);
  if (!store.background) return;
  const write = async () => {
    const file = rev.slot(version + 1);
    const data = await seal(file, key(id), store);
    await rev.save(version + 1, JSON.stringify({ ...env, runtime: data }));
    version++;
  };
  return { store, write };
}

export function authorizedCron(req: Request) {
  if (!ready() || !process.env.CRON_SECRET) return false;
  const expected = Buffer.from("Bearer " + process.env.CRON_SECRET),
    presented = Buffer.from(req.headers.get("authorization") ?? "");
  return (
    expected.length === presented.length && timingSafeEqual(expected, presented)
  );
}
