import { AwsClient } from "aws4fetch";
import type { Vendor, Measurement } from "../lib/admin/infrastructure";
export type Credential = { token: string; accessId?: string; session?: string };
export type Integration = Credential & { status: Measurement };
const endpoints: Record<Vendor, string> = {
  github: "https://api.github.com/user",
  vercel: "https://api.vercel.com/v2/user",
  render: "https://api.render.com/v1/owners?limit=1",
  neon: "https://console.neon.tech/api/v2/users/me",
  aws: "https://sts.us-east-1.amazonaws.com/",
  cloudflare: "https://api.cloudflare.com/client/v4/user/tokens/verify",
  kaggle: "https://api.kaggle.com/v1/security.OAuthService/IntrospectToken",
  huggingface: "https://huggingface.co/api/whoami-v2",
};
export async function inspectAccount(
  v: Vendor,
  c: Credential,
  request = fetch,
): Promise<Measurement> {
  const url = endpoints[v];
  const opts: RequestInit = {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(7500),
  };
  let label: unknown;
  if (v === "aws") {
    if (!c.accessId) throw Error("AWS ID required");
    const signer = new AwsClient({
      accessKeyId: c.accessId,
      secretAccessKey: c.token,
      sessionToken: c.session,
      service: "sts",
      region: "us-east-1",
    });
    const signed = await signer.sign(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "Action=GetCallerIdentity&Version=2011-06-15",
    });
    const r = await request(signed, opts);
    if (!r.ok) throw Error("AWS");
    const id = (await r.text()).match(/<Account>(\d{12})<\/Account>/)?.[1];
    if (id) label = "AWS · …" + id.slice(-4);
  } else {
    const r = await request(url, {
      ...opts,
      headers: {
        Authorization: "Bearer " + c.token,
        Accept: "application/json",
        ...(v === "kaggle" ? { "Content-Type": "application/json" } : {}),
      },
      ...(v === "kaggle"
        ? { method: "POST", body: JSON.stringify({ token: c.token }) }
        : {}),
    });
    if (!r.ok) throw Error("Unavailable");
    const data = await r.json();
    switch (v) {
      case "github":
        label = data.login;
        if (typeof label === "string" && r.headers.has("x-ratelimit-remaining"))
          label +=
            " · Kalan API isteği " + r.headers.get("x-ratelimit-remaining");
        break;
      case "vercel":
        label = data.user?.username ?? data.user?.name;
        break;
      case "cloudflare":
        if (data.success && data.result?.status === "active")
          label = "Belirteç etkin";
        break;
      case "kaggle":
        if (data.active) label = data.username;
        break;
      case "render":
        label = data[0]?.owner?.name || data[0]?.owner?.email;
        break;
      case "neon":
        label = data.name || data.username || data.email;
        break;
      case "huggingface":
        label = data.name;
        break;
    }
  }
  if (
    typeof label !== "string" ||
    !label.trim() ||
    [c.token, c.accessId, c.session].some((x) => x && String(label).includes(x))
  )
    throw Error("No identity");
  return { label: label.slice(0, 160), at: Date.now() };
}
