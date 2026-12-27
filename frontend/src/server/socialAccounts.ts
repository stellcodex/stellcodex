import { randomBytes, createHash } from "node:crypto";
export const networks = [
  "drive",
  "pinterest",
  "business",
  "linkedin",
  "x",
  "youtube",
  "tiktok",
] as const;
export type Network = (typeof networks)[number];
export type Account = {
  engage?: boolean;
  publishing?: boolean;
  checked?: number;
  failed?: number;
  subject?: string;
  metrics?: string;
  refreshExpires?: number;

  refresh?: string;
  client?: string;
  token: string;
  label: string;
  expires: number;
};
export type Pending = {
  engage?: boolean;
  publishing?: boolean;
  network: Network;
  state: string;
  verifier: string;
  redirect: string;
  expires: number;
};
const providers = {
  pinterest: [
    "https://www.pinterest.com/oauth/",
    "https://api.pinterest.com/v5/oauth/token",
    "https://api.pinterest.com/v5/user_account",
    "user_accounts:read",
  ],
  business: [
    "https://accounts.google.com/o/oauth2/v2/auth",
    "https://oauth2.googleapis.com/token",
    "https://mybusinessaccountmanagement.googleapis.com/v1/accounts?pageSize=20",
    "https://www.googleapis.com/auth/business.manage",
  ],
  drive: [
    "https://accounts.google.com/o/oauth2/v2/auth",
    "https://oauth2.googleapis.com/token",
    "https://www.googleapis.com/drive/v3/about?fields=user(displayName),storageQuota(usage,limit)",
    "https://www.googleapis.com/auth/drive.file",
  ],
  linkedin: [
    "https://www.linkedin.com/oauth/v2/authorization",
    "https://www.linkedin.com/oauth/v2/accessToken",
    "https://api.linkedin.com/v2/userinfo",
    "openid profile",
  ],
  x: [
    "https://x.com/i/oauth2/authorize",
    "https://api.x.com/2/oauth2/token",
    "https://api.x.com/2/users/me?user.fields=public_metrics",
    "users.read tweet.read offline.access",
  ],
  youtube: [
    "https://accounts.google.com/o/oauth2/v2/auth",
    "https://oauth2.googleapis.com/token",
    "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true",
    "https://www.googleapis.com/auth/youtube.readonly",
  ],
  tiktok: [
    "https://www.tiktok.com/v2/auth/authorize/",
    "https://open.tiktokapis.com/v2/oauth/token/",
    "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name",
    "user.info.basic",
  ],
};
export type OAuthApp = { id: string; secret: string };
export function configured(n: Network) {
  const prefix = "STELL_" + n.toUpperCase();
  return Boolean(
    process.env[prefix + "_CLIENT_ID"] &&
      process.env[prefix + "_CLIENT_SECRET"],
  );
}
function credentials(n: Network) {
  const prefix = "STELL_" + n.toUpperCase();
  const id = process.env[prefix + "_CLIENT_ID"],
    secret = process.env[prefix + "_CLIENT_SECRET"];
  if (!id || !secret) throw Error("Missing OAuth client");
  return { id, secret };
}
const writing = {
  business: "",
  pinterest: "",
  drive: "",
  x: "tweet.write",
  youtube: "https://www.googleapis.com/auth/youtube.upload",
  linkedin: "w_member_social",
  tiktok: "video.upload",
};
export function begin(
  network: Network,
  redirect: string,
  app?: OAuthApp,
  publishing = false,
  engage = false,
) {
  publishing = publishing && !!writing[network];
  engage = engage && (network === "youtube" || network === "x");
  const { id } = app ?? credentials(network);
  const [authorize, , , scope] = providers[network];
  const state = randomBytes(32).toString("hex"),
    verifier = randomBytes(48).toString("base64url");
  const query = new URLSearchParams({
    [network === "tiktok" ? "client_key" : "client_id"]: id,
    redirect_uri: redirect,
    response_type: "code",
    scope: publishing
      ? scope + (network === "tiktok" ? "," : " ") + writing[network]
      : scope,
    state,
  });
  if (engage && (network === "x" || network === "youtube"))
    query.set(
      "scope",
      query.get("scope") +
        " " +
        (network === "x"
          ? "dm.read"
          : "https://www.googleapis.com/auth/youtube.force-ssl"),
    );
  if (
    network === "business" ||
    network === "drive" ||
    network === "youtube" ||
    network === "x"
  ) {
    query.set("code_challenge_method", "S256");
    query.set(
      "code_challenge",
      createHash("sha256").update(verifier).digest("base64url"),
    );
  }
  if (network === "business" || network === "youtube" || network === "drive") {
    query.set("access_type", "offline");
    query.set("prompt", "consent select_account");
  }
  return {
    url: authorize + "?" + query,
    pending: {
      publishing,
      engage,
      network,
      state,
      verifier,
      redirect,
      expires: Date.now() + 600000,
    },
  };
}
async function read(url: string, options: RequestInit, request: typeof fetch) {
  const res = await request(url, {
    ...options,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw Error("OAuth request failed");
  return res.json();
}
export async function identity(
  network: Network,
  token: string,
  request = fetch,
  account?: Account,
) {
  const data = await read(
    providers[network][2],
    { headers: { Authorization: "Bearer " + token } },
    request,
  );
  if (network === "business" || network === "pinterest") {
    const google = network === "business";
    const list = google && Array.isArray(data.accounts) ? data.accounts : [];
    const selected = google
      ? account?.subject
        ? list.find((v: { name: string }) => v?.name === account.subject)
        : list[0]
      : data;
    const label = google ? selected?.accountName : selected?.username;
    const subject = google ? selected?.name : selected?.id;
    if (
      typeof label !== "string" ||
      !label.trim() ||
      typeof subject !== "string" ||
      !subject ||
      (google && !/^accounts\/\d+$/.test(subject)) ||
      (account?.subject && account.subject !== subject)
    )
      throw Error("Account identity unavailable");
    if (account) {
      account.subject = subject;
      account.metrics = google
        ? "İlk sayfadaki hesap sayısı · " + list.length
        : [
            ["Takipçi", data.follower_count],
            ["Pano", data.board_count],
            ["Pin", data.pin_count],
          ]
            .filter(
              ([, v]) =>
                typeof v === "number" && Number.isSafeInteger(v) && v >= 0,
            )
            .map(([key, value]) => key + " " + value.toLocaleString("tr-TR"))
            .join(" · ");
    }
    return label.slice(0, 150);
  }
  if (network === "drive" && typeof data.user?.displayName === "string") {
    const gb = (x: string) =>
      (Number(x) / 1e9).toLocaleString("tr-TR", { maximumFractionDigits: 2 }) +
      " GB";
    const quota = data.storageQuota;
    return (
      data.user.displayName.slice(0, 80) +
      (quota?.usage
        ? " · " + gb(quota.usage) + (quota.limit ? " / " + gb(quota.limit) : "")
        : "")
    );
  }
  const label =
    network === "x"
      ? data.data?.username
      : network === "linkedin"
        ? data.name
        : network === "youtube"
          ? data.items?.[0]?.snippet?.title
          : data.data?.user?.display_name;
  if (typeof label !== "string" || !label.trim())
    throw Error("Missing identity");
  if (account) {
    const subject =
      network === "x"
        ? data.data?.id
        : network === "youtube"
          ? data.items?.[0]?.id
          : network === "linkedin"
            ? data.sub
            : data.data?.user?.open_id;
    if (typeof subject === "string" && subject) {
      if (account.subject && account.subject !== subject)
        throw Error("Different identity");
      account.subject = subject;
    }
    const stats =
      network === "x" ? data.data?.public_metrics : data.items?.[0]?.statistics;
    if (stats) {
      account.metrics = (
        network === "x"
          ? [
              ["Takipçi", stats.followers_count],
              ["Gönderi", stats.tweet_count],
            ]
          : [
              [
                "Abone",
                stats.hiddenSubscriberCount ? undefined : stats.subscriberCount,
              ],
              ["Video", stats.videoCount],
              ["Görüntüleme", stats.viewCount],
            ]
      )
        .filter(([, value]) => value != null && Number.isFinite(Number(value)))
        .map(
          ([name, value]) => name + " " + Number(value).toLocaleString("tr-TR"),
        )
        .join(" · ");
    }
  }
  return label.slice(0, 150);
}
export async function finish(
  p: Pending,
  code: string,
  request = fetch,
  app?: OAuthApp,
): Promise<Account> {
  const { network, redirect, verifier } = p;
  const { id, secret } = app ?? credentials(network);
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirect,
  });
  if (
    network === "business" ||
    network === "x" ||
    network === "youtube" ||
    network === "drive"
  )
    body.set("code_verifier", verifier);
  const grant = await exchangeToken(network, body, { id, secret }, request);
  const account: Account = {
    ...grant,
    label: "",
    engage:
      p.engage &&
      (!grant.scope ||
        grant.scope
          .split(/[ ,]+/)
          .includes(
            network === "x"
              ? "dm.read"
              : "https://www.googleapis.com/auth/youtube.force-ssl",
          )),
    checked: Date.now(),
    publishing:
      !!p.publishing &&
      (!grant.scope || grant.scope.split(/[ ,]+/).includes(writing[network])),
  };
  account.label = await identity(network, grant.token, request, account);
  return account;
}
async function exchangeToken(
  network: Network,
  body: URLSearchParams,
  { id, secret }: OAuthApp,
  request: typeof fetch,
) {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
  };
  if (network === "x" || network === "pinterest")
    headers.Authorization =
      "Basic " + Buffer.from(id + ":" + secret).toString("base64");
  else {
    body.set(network === "tiktok" ? "client_key" : "client_id", id);
    body.set("client_secret", secret);
  }

  const result = await read(
    providers[network][1],
    { method: "POST", body, headers },
    request,
  );
  const token = result.access_token,
    ttl = Number(result.expires_in);
  if (typeof token !== "string" || !token || !Number.isFinite(ttl) || ttl <= 0)
    throw Error("Invalid grant");
  return {
    token,
    scope: typeof result.scope === "string" ? result.scope : undefined,
    expires: Date.now() + ttl * 1000,
    client: id,
    refreshExpires:
      Number(result.refresh_expires_in ?? result.refresh_token_expires_in) > 0
        ? Date.now() +
          Number(result.refresh_expires_in ?? result.refresh_token_expires_in) *
            1000
        : undefined,
    refresh:
      typeof result.refresh_token === "string"
        ? result.refresh_token
        : undefined,
  };
}
export async function renewAccess(
  network: Network,
  account: Account,
  app: OAuthApp | undefined,
  persist: () => Promise<void>,
  request = fetch,
) {
  if (
    account.expires <= Date.now() + 600000 &&
    account.refresh &&
    (!account.refreshExpires || account.refreshExpires > Date.now())
  ) {
    const client = app ?? credentials(network);
    if (account.client !== client.id) throw Error("Client changed");
    const grant = await exchangeToken(
      network,
      new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: account.refresh,
      }),
      client,
      request,
    );
    Object.assign(account, {
      ...grant,
      publishing:
        !!account.publishing &&
        (!grant.scope || grant.scope.split(/[ ,]+/).includes(writing[network])),
      refresh: grant.refresh || account.refresh,
      refreshExpires: grant.refreshExpires ?? account.refreshExpires,
    });
    await persist();
  }
  if (account.expires <= Date.now()) throw Error("Expired");
}
export async function checkIdentity(
  network: Network,
  account: Account,
  app: OAuthApp | undefined,
  persist: () => Promise<void>,
  request = fetch,
) {
  await renewAccess(network, account, app, persist, request);
  const label = await identity(network, account.token, request, account);
  account.checked = Date.now();
  delete account.failed;
  return label;
}
