import type { Vault, PageInfo } from "./connectionVault";
import { z } from "zod";
const version = "v24.0";
const graph = "https://graph.facebook.com/" + version;
export const callback = "https://www.stellcodex.com/owner-connections/callback";
export function loginUrl(
  id: string,
  state: string,
  redirect = callback,
  publishing = false,
  comments = false,
  messages = false,
) {
  return (
    "https://www.facebook.com/" +
    version +
    "/dialog/oauth?" +
    new URLSearchParams({
      client_id: id,
      redirect_uri: redirect,
      state,
      response_type: "code",
      scope:
        "pages_show_list,pages_read_engagement,instagram_basic" +
        (publishing ? ",pages_manage_posts,instagram_content_publish" : "") +
        (messages
          ? ",pages_messaging,instagram_manage_messages,pages_manage_engagement"
          : "") +
        (comments ? ",pages_read_user_content,instagram_manage_comments" : ""),
    })
  );
}
async function call(
  endpoint: string,
  options: RequestInit,
  request: typeof fetch,
) {
  const res = await request(graph + endpoint, {
    ...options,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw Error("Meta");
  return res.json();
}
export async function pages(token: string, request = fetch) {
  const result: PageInfo[] = [];
  let after = "";
  for (let i = 0; i < 10; i++) {
    const query = new URLSearchParams({
      fields: "id,name,instagram_business_account{id,username}",
      limit: "100",
      ...(after ? { after } : {}),
    });
    const response = await call(
      "/me/accounts?" + query,
      { headers: { Authorization: "Bearer " + token } },
      request,
    );
    for (const page of response.data) {
      result.push({
        id: String(page.id),
        name: String(page.name),
        instagramId: page.instagram_business_account?.id,
        instagram:
          page.instagram_business_account?.username ||
          page.instagram_business_account?.id,
      });
    }
    after = response.paging?.cursors?.after;
    if (!response.paging?.next || !after) break;
  }
  return result;
}
export async function exchange(
  app: NonNullable<Vault["app"]>,
  code: string,
  request = fetch,
  redirect = callback,
) {
  const grant = async (extra: Record<string, string>) =>
    z
      .object({
        access_token: z.string().min(1),
        expires_in: z.number().positive().optional(),
      })
      .parse(
        await call(
          "/oauth/access_token",
          {
            method: "POST",
            body: new URLSearchParams({
              client_id: app.id,
              client_secret: app.secret,
              ...extra,
            }),
          },
          request,
        ),
      );
  const short = await grant({ code, redirect_uri: redirect });
  const long = await grant({
    grant_type: "fb_exchange_token",
    fb_exchange_token: short.access_token,
  });
  const accounts = await pages(long.access_token, request);
  if (!accounts.length) throw Error("No pages");
  return {
    checked: Date.now(),
    token: long.access_token,
    expires: Date.now() + (long.expires_in ?? 5184000) * 1000,
    pages: accounts,
  };
}
