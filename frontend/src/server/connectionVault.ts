import {
  createHash,
  randomBytes,
  createCipheriv,
  createDecipheriv,
  scrypt,
} from "node:crypto";
import type { Service } from "../lib/admin/connections";

export type PageInfo = {
  id: string;
  name: string;
  instagramId?: string;
  instagram?: string;
};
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
  studioCalls?: { id: string; expires: number }[];
  monitor?: import("../lib/admin/listening").Monitor;
  syncing?: {
    approvedAt?: number;
    last: number;
    failed?: boolean;
    cursor: number;
  };
  interactions?: import("../lib/admin/listening").Interaction[];
  recovery?: import("../lib/admin/social").Recovery[];
  posts?: import("../lib/admin/social").Post[];
  readUsage?: Partial<Record<Platform, Meter>>;
  readLimits?: Partial<Record<Platform, number>>;
  rules?: Partial<Record<Service, Policy>>;
  usage?: Partial<Record<Service, Meter>>;
  social?: Partial<Record<Pending["network"], Account>>;
  authorization?: Pending;
  keys: Partial<Record<Service, string>>;
  app?: { id: string; secret: string };
  pending?: {
    messages?: boolean;
    comments?: boolean;
    publishing?: boolean;
    state: string;
    expires: number;
  };
  meta?: {
    messages?: boolean;
    comments?: boolean;
    publishing?: boolean;
    checked?: number;
    failed?: number;
    token: string;
    expires: number;
    pages: PageInfo[];
  };
};
export type Profile = Vault & { id: string; label: string };
export type Thread = {
  pages?: string[];
  title?: string;
  id: string;
  messages: import("../lib/admin/connections").Message[];
  version: number;
};
export type Store = {
  stellMemory?: import("./stellMemory").StellMemory;
  background?: import("../lib/admin/social").WorkerLog;
  paused?: boolean;
  integrations?: Partial<
    Record<
      import("../lib/admin/infrastructure").Vendor,
      import("./infrastructure").Integration
    >
  >;
  threads?: Thread[];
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
export function appFor(store: Store, n: Pending["network"]) {
  return (
    store.apps?.[n] ??
    (n === "drive" && !configured(n) ? store.apps?.youtube : undefined)
  );
}
export function overview(store: Store, current: Profile) {
  return {
    ...summary(current),
    background: store.background,
    monitor: current.monitor,
    integrations: Object.fromEntries(
      Object.entries(store.integrations ?? {}).map(([id, value]) => [
        id,
        value.status,
      ]),
    ),
    threads: store.threads?.map(({ id, messages, version, title }) => ({
      id,
      version,
      title: title ?? messages[0].content.slice(0, 65),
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
                targets:
                  platform === "meta"
                    ? {
                        facebook: p.meta.pages.length,
                        instagram: p.meta.pages.filter(
                          (page) => page.instagramId,
                        ).length,
                      }
                    : platform === "drive"
                      ? {}
                      : { [platform]: p.social[platform]?.subject ? 1 : 0 },
                checked: account.checked,
                failed: account.failed,
                renewable:
                  "refresh" in account &&
                  !!account.refresh &&
                  (!account.refreshExpires ||
                    account.refreshExpires > Date.now()),
                refreshExpires:
                  "refreshExpires" in account
                    ? account.refreshExpires
                    : undefined,
                name:
                  platform === "meta"
                    ? p.meta.pages.map((x) => x.name).join(", ")
                    : p.social[platform].label,
                instagram:
                  platform === "meta"
                    ? p.meta.pages
                        .map((x) => x.instagram)
                        .filter(Boolean)
                        .join(", ")
                    : undefined,
                metrics:
                  platform === "meta" ? undefined : p.social[platform].metrics,
                expires: account.expires,
                used: periodCounters(p.readUsage?.[platform]).day.requests,
                limit: p.readLimits?.[platform] ?? 0,
              },
            ]
          : [];
      }),
    })),
    available: networks.filter((n) => appFor(store, n) || configured(n)),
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
export async function seal(
  path: string,
  password: string,
  value: Store | import("../lib/admin/connections").Message[],
) {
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
export async function unseal<T = Store>(
  path: string,
  password: string,
  encoded: string,
): Promise<T> {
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
    recovery: v.recovery,
    posts: (v.posts ?? []).map(({ upload, ...post }) => post),
    interactions: v.interactions,
    syncing: v.syncing,
    metaMessages: !!v.meta?.messages,
    metaComments: !!v.meta?.comments,
    metaPublishing: !!v.meta?.publishing,
    saved: Object.keys(v.keys),
    social: Object.fromEntries(
      Object.entries(v.social ?? {}).map(
        ([
          name,
          {
            label,
            expires,
            refresh,
            publishing,
            engage,
            subject,
            refreshExpires,
          },
        ]) => [
          name,
          {
            label,
            expires,
            subject,
            engage,
            publishing,
            renewable:
              !!refresh && (!refreshExpires || refreshExpires > Date.now()),
          },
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
