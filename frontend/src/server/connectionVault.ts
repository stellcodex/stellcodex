import {
  createHash,
  randomBytes,
  createCipheriv,
  createDecipheriv,
  scrypt,
} from "node:crypto";
import type { Service } from "../lib/admin/connections";

export type PageInfo = { id: string; name: string; instagram?: string };
import {
  configured,
  networks,
  type OAuthApp,
  type Account,
  type Pending,
} from "./socialAccounts";
import { periodCounters, type Policy, type Meter } from "../lib/admin/routing";
import { entries } from "./usageRouting";
type Platform = "meta" | Pending["network"];
export type Vault = {
  readUsage?: Partial<Record<Platform, Meter>>;
  readLimits?: Partial<Record<Platform, number>>;
  rules?: Partial<Record<Service, Policy>>;
  usage?: Partial<Record<Service, Meter>>;
  social?: Partial<Record<Pending["network"], Account>>;
  authorization?: Pending;
  keys: Partial<Record<Service, string>>;
  app?: { id: string; secret: string };
  pending?: { state: string; expires: number };
  meta?: { token: string; expires: number; pages: PageInfo[] };
};
export type Profile = Vault & { id: string; label: string };
export type Store = {
  threads?: {
    id: string;
    messages: import("../lib/admin/connections").Message[];
    version: number;
  }[];
  apps?: Partial<Record<Pending["network"], OAuthApp>>;
  profiles: Profile[];
};
export function addProfile(store: Store, label: string, source?: Profile) {
  if (
    store.profiles.length >= 25 ||
    !label.trim() ||
    store.profiles.some(
      (p) =>
        p.label.toLocaleLowerCase("tr") ===
        label.trim().toLocaleLowerCase("tr"),
    )
  )
    return;
  const profile: Profile = {
    id: randomBytes(16).toString("hex"),
    label: label.trim(),
    keys: {},
    app: source?.app ? { ...source.app } : undefined,
  };
  store.profiles.push(profile);
  return profile;
}
export function overview(store: Store, current: Profile) {
  return {
    ...summary(current),
    threads: store.threads?.map(({ id, messages, version }) => ({
      id,
      version,
      title: messages[0].content.slice(0, 65),
    })),
    routes: entries(store),
    identities: store.profiles.map((p) => ({
      id: p.id,
      label: p.label,
      accounts: (["meta", ...networks] as const).flatMap((platform) => {
        const account = platform === "meta" ? p.meta : p.social?.[platform];
        return account
          ? [
              {
                platform,
                expires: account.expires,
                used: periodCounters(p.readUsage?.[platform]).day.requests,
                limit: p.readLimits?.[platform] ?? 0,
              },
            ]
          : [];
      }),
    })),
    available: networks.filter((n) => store.apps?.[n] || configured(n)),
    customApps: Object.keys(store.apps ?? {}),
    profile: current.id,
    profiles: store.profiles.map(({ id, label, keys, meta }) => ({
      id,
      label,
      count: Object.keys(keys).length,
      meta: !!meta,
    })),
  };
}
export function vaultPath(owner: string) {
  return (
    "owner-connections/v1/" +
    createHash("sha256").update(owner).digest("hex") +
    ".json"
  );
}
function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password,
      salt,
      32,
      { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 },
      (err, key) => (err ? reject(err) : resolve(key)),
    ),
  );
}
export async function seal(path: string, password: string, value: Store) {
  const salt = randomBytes(16),
    iv = randomBytes(12);
  const cipher = createCipheriv(
    "aes-256-gcm",
    await derive(password, salt),
    iv,
  );
  cipher.setAAD(Buffer.from(path));
  const data = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([salt, iv, cipher.getAuthTag(), data]).toString(
    "base64",
  );
}
export async function unseal(
  path: string,
  password: string,
  encoded: string,
): Promise<Store> {
  const raw = Buffer.from(encoded, "base64");
  const cipher = createDecipheriv(
    "aes-256-gcm",
    await derive(password, raw.subarray(0, 16)),
    raw.subarray(16, 28),
  );
  cipher.setAAD(Buffer.from(path));
  cipher.setAuthTag(raw.subarray(28, 44));
  return JSON.parse(
    Buffer.concat([cipher.update(raw.subarray(44)), cipher.final()]).toString(
      "utf8",
    ),
  );
}
export function summary(v: Vault) {
  return {
    saved: Object.keys(v.keys),
    social: Object.fromEntries(
      Object.entries(v.social ?? {}).map(
        ([name, { label, expires, refresh }]) => [
          name,
          { label, expires, renewable: !!refresh },
        ],
      ),
    ),
    appId: v.app?.id,
    pages: v.meta?.pages,
    expires: v.meta?.expires,
  };
}
export function validState(v: Vault, state: string) {
  return (
    !!v.pending && v.pending.expires > Date.now() && v.pending.state === state
  );
}
