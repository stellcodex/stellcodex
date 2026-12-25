import { appFor, type Store, type Profile } from "./connectionVault";
import { renewAccess } from "./socialAccounts";
import { periodCounters } from "../lib/admin/routing";
export type Feed = "x" | "youtube" | "instagram" | "facebook";
export async function readInbox(
  store: Store,
  p: Profile,
  feed: Feed,
  pageId: string | undefined,
  write: () => Promise<void>,
  request = fetch,
) {
  const platform = feed === "instagram" || feed === "facebook" ? "meta" : feed;
  const m = periodCounters(p.readUsage?.[platform]);
  const cap = p.readLimits?.[platform];
  if (cap && m.day.requests >= cap) throw Error("limit");
  const source = platform === "meta" ? p.meta : p.social?.[platform];
  if (!source) throw Error("missing");
  m.day.requests++;
  m.month.requests++;
  (p.readUsage ??= {})[platform] = m;
  await write();
  const rows: { id: string; author: string; text: string; time: string }[] = [];
  const add = (author: unknown, text: unknown, time: unknown, id?: string) => {
    if (typeof text === "string" && text && rows.length < 50)
      rows.push({
        id: id ?? "",
        author: typeof author === "string" ? author.slice(0, 100) : "",
        text: text.slice(0, 2000),
        time: typeof time === "string" ? time.slice(0, 40) : "",
      });
  };
  async function get(url: string, token: string) {
    const r = await request(url, {
      headers: { Authorization: "Bearer " + token },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) throw Error("read");
    return r.json();
  }
  if (platform === "meta") {
    const page = p.meta.pages.find((x) => x.id === pageId);
    if (
      !p.meta.comments ||
      !page ||
      !/^\d+$/.test(page.id) ||
      p.meta.expires <= Date.now()
    )
      throw Error("meta");
    const graph = "https://graph.facebook.com/v24.0/";
    const data = await get(
      graph + page.id + "?fields=access_token,instagram_business_account",
      p.meta.token,
    );
    if (!data.access_token) throw Error("page");
    const ig = feed === "instagram";
    if (
      ig &&
      (!page.instagramId ||
        data.instagram_business_account?.id !== page.instagramId ||
        !/^\d+$/.test(page.instagramId))
    )
      throw Error("Instagram");
    const query = new URLSearchParams({
      fields: ig
        ? "id,comments.limit(5){id,text,username,timestamp}"
        : "id,comments.limit(5){id,message,from,created_time}",
      limit: "10",
    });
    const items = await get(
      graph +
        (ig ? page.instagramId + "/media" : page.id + "/posts") +
        "?" +
        query,
      data.access_token,
    );
    for (const item of items.data)
      for (const row of item.comments?.data ?? [])
        add(
          ig ? row.username : row.from?.name,
          ig ? row.text : row.message,
          ig ? row.timestamp : row.created_time,
          row.id,
        );
  } else {
    const a = p.social[platform];
    await renewAccess(platform, a, appFor(store, platform), write, request);
    if (!a.subject || !/^[\w-]+$/.test(a.subject)) throw Error("id");
    if (platform === "youtube") {
      const data = await get(
        "https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&allThreadsRelatedToChannelId=" +
          a.subject +
          "&maxResults=30&order=time&textFormat=plainText",
        a.token,
      );
      for (const item of data.items) {
        const s = item.snippet.topLevelComment.snippet;
        add(
          s.authorDisplayName,
          s.textDisplay,
          s.publishedAt,
          item.snippet.topLevelComment.id,
        );
      }
    } else {
      const data = await get(
        "https://api.x.com/2/users/" +
          a.subject +
          "/mentions?tweet.fields=created_at&expansions=author_id&max_results=30",
        a.token,
      );
      for (const item of data.data ?? [])
        add(
          data.includes?.users?.find(
            (u: { id: string }) => u.id === item.author_id,
          )?.username,
          item.text,
          item.created_at,
          item.id,
        );
    }
  }
  return rows.sort((a, b) => b.time.localeCompare(a.time));
}
