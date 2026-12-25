import { z } from "zod";
import { type Entry, type Interaction } from "../lib/admin/listening";
import { type Store, type Profile, appFor } from "./connectionVault";
import { periodCounters } from "../lib/admin/routing";
import { renewAccess } from "./socialAccounts";
import { readInbox, type Feed } from "./socialInbox";
const feeds = z.enum(["x", "facebook", "instagram", "youtube"]);
export const listenInput = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("watch"),
    terms: z.array(z.string().trim().min(2).max(70)).max(8),
    sources: z.array(z.enum(["youtube", "x"])).max(2),
    enabled: z.boolean(),
  }),
  z.object({ kind: z.literal("sync"), enabled: z.boolean() }),
  z.object({ kind: z.literal("scan") }),
  z.object({
    kind: z.literal("collect"),
    private: z.boolean(),
    feed: feeds,
    page: z.string().regex(/^\d+$/).optional(),
  }),
  z.object({
    kind: z.literal("reply"),
    id: z.string().max(300),
    text: z.string().trim().min(1).max(2000),
    approved: z.literal(true),
  }),
  z
    .object({
      kind: z.literal("mark"),
      id: z.string().min(1).max(600),
      flag: z.enum(["read", "priority", "archived"]),
      value: z.boolean(),
    })
    .strict(),
  z.object({ kind: z.literal("clear") }),
]);
const graph = "https://graph.facebook.com/v24.0/";
type Write = () => Promise<void>;
const safe = (x: unknown) =>
  typeof x === "string" && /^[a-zA-Z0-9_.:-]{1,180}$/.test(x);
async function call(url: string, token: string, body?: unknown) {
  const r = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(9000),
  });
  if (!r.ok) throw Error("Provider unavailable");
  const data = await r.json();
  if (data.error) throw Error("Permission denied");
  return data;
}
async function reserve(p: Profile, n: Feed, write: Write) {
  const k = n === "facebook" || n === "instagram" ? "meta" : n;
  const m = periodCounters(p.readUsage?.[k]);
  const cap = p.readLimits?.[k];
  if (cap && m.day.requests >= cap) throw Error("limit");
  m.day.requests++;
  m.month.requests++;
  (p.readUsage ??= {})[k] = m;
  await write();
}
async function access(
  s: Store,
  p: Profile,
  n: Feed,
  page: string | undefined,
  write: Write,
) {
  if (n === "x" || n === "youtube") {
    const a = p.social?.[n];
    if (!a?.subject) throw Error("account");
    await renewAccess(n, a, appFor(s, n), write);
    return a.token;
  }
  if (
    !page ||
    !p.meta?.pages.some((q) => q.id === page) ||
    p.meta.expires <= Date.now()
  )
    throw Error("page");
  const data = await call(
    graph + page + "?fields=access_token,instagram_business_account",
    p.meta.token,
  );
  if (
    !data.access_token ||
    (n === "instagram" &&
      (!data.instagram_business_account?.id ||
        data.instagram_business_account.id !==
          p.meta.pages.find((q) => q.id === page)?.instagramId))
  )
    throw Error("identity");
  return data.access_token;
}
export async function scan(store: Store, p: Profile, write: Write) {
  const m = p.monitor;
  if (!m?.terms.length || !m.sources.length) return;
  m.last = Date.now();
  delete m.error;
  const index = m.cursor ?? 0;
  const term = m.terms[index % m.terms.length];
  m.cursor = (index + 1) % m.terms.length;
  await write();
  const rows: Entry[] = [];
  const failed: string[] = [];
  for (const source of m.sources) {
    try {
      if (!p.social?.[source]) throw Error("account");
      await reserve(p, source, write);
      const token = await access(store, p, source, undefined, write);
      if (source === "x") {
        const data = await call(
          "https://api.x.com/2/tweets/search/recent?" +
            new URLSearchParams({
              query: term,
              "tweet.fields": "created_at",
              expansions: "author_id",
              max_results: "10",
            }),
          token,
        );
        for (const t of data.data ?? [])
          if (safe(t.id))
            rows.push({
              source,
              id: t.id,
              topic: term,
              author: String(
                data.includes?.users?.find(
                  (u: { id: string }) => u.id === t.author_id,
                )?.username ?? "X",
              ),
              text: String(t.text).slice(0, 600),
              time: t.created_at,
              link: "https://x.com/i/status/" + t.id,
            });
      } else {
        const data = await call(
          "https://www.googleapis.com/youtube/v3/search?" +
            new URLSearchParams({
              q: term,
              part: "snippet",
              type: "video",
              order: "date",
              maxResults: "10",
            }),
          token,
        );
        for (const v of data.items ?? [])
          if (safe(v.id?.videoId))
            rows.push({
              source,
              id: v.id.videoId,
              topic: term,
              author: v.snippet.channelTitle,
              text: (v.snippet.title + " " + v.snippet.description).slice(
                0,
                600,
              ),
              time: v.snippet.publishedAt,
              link: "https://www.youtube.com/watch?v=" + v.id.videoId,
            });
      }
    } catch {
      failed.push(source);
    }
  }
  m.rows = [...rows, ...m.rows]
    .filter(
      (v, i, all) =>
        i ===
        all.findIndex(
          (a) => a.id === v.id && a.topic === v.topic && a.source === v.source,
        ),
    )
    .slice(0, 100);
  if (failed.length) m.error = "Okunamadı · " + failed.join(", ");
  await write();
}
function identity(p: Profile, n: Feed, page?: string) {
  if (n === "x" || n === "youtube") return p.social?.[n]?.subject;
  const a = p.meta?.pages.find((x) => x.id === page);
  return n === "instagram" ? a?.instagramId : a?.id;
}
async function collect(
  s: Store,
  p: Profile,
  n: Feed,
  page: string | undefined,
  dm: boolean,
  write: Write,
) {
  const account = identity(p, n, page);
  if (!account) throw Error("Account missing");
  const entries: Interaction[] = [];
  const add = (id: string, author: string, text: string, time: string) => {
    if (
      typeof id !== "string" ||
      !id ||
      id.length > 220 ||
      !text ||
      (!dm && !safe(id))
    )
      return;
    entries.push({
      id: n + ":" + account + ":" + (dm ? "dm" : "public") + ":" + id,
      source: n,
      author: String(author || "").slice(0, 100),
      text: String(text).slice(0, 1200),
      time: String(time ?? "").slice(0, 40),
      account,
      page,
      private: dm,
    });
  };
  if (!dm) {
    const result = await readInbox(s, p, n, page, write);
    for (const r of result) add(r.id, r.author, r.text, r.time);
  } else {
    if (n === "youtube") throw Error("No inbox");
    await reserve(p, n, write);
    const token = await access(s, p, n, page, write);
    if (n === "x") {
      const data = await call(
        "https://api.x.com/2/dm_events?dm_event.fields=created_at,sender_id,text&max_results=30",
        token,
      );
      for (const message of data.data ?? [])
        if (message.sender_id !== account)
          add(message.id, message.sender_id, message.text, message.created_at);
    } else {
      if (!p.meta?.messages) throw Error("No permission");
      const data = await call(
        graph +
          page +
          "/conversations?" +
          new URLSearchParams({
            platform: n === "instagram" ? "instagram" : "messenger",
            fields: "messages.limit(5){id,from,message,created_time}",
            limit: "10",
          }),
        token,
      );
      for (const conv of data.data ?? [])
        for (const msg of conv.messages?.data ?? [])
          if (msg.from?.id !== account)
            add(
              msg.id,
              msg.from?.name || msg.from?.username,
              msg.message,
              msg.created_time,
            );
    }
  }
  const old = p.interactions ?? [];
  for (const e of entries) {
    const previous = old.find((x) => x.id === e.id);
    if (!previous) continue;
    e.answer = previous.answer;
    e.answeredAt = previous.answeredAt;
    e.priority = previous.priority;
    if (previous.text === e.text) {
      e.read = previous.read;
      e.archived = previous.archived;
    }
  }
  p.interactions = [
    ...entries,
    ...old.filter((x) => !entries.some((y) => y.id === x.id)),
  ]
    .sort((a, b) => b.time.localeCompare(a.time))
    .slice(0, 100);
  await write();
  return { notice: entries.length + " etkileşim okundu." };
}
export async function listenAction(
  s: Store,
  p: Profile,
  input: z.infer<typeof listenInput>,
  write: Write,
) {
  if (input.kind === "sync") {
    if (input.enabled && !s.background)
      return { error: "Önce 7/24 çalışmayı başlatın." };
    p.syncing = input.enabled
      ? { approvedAt: Date.now(), last: 0, cursor: 0 }
      : undefined;
    await write();
    return {
      notice: p.syncing
        ? "Otomatik kutu denetimi açık."
        : "Otomatik kutu denetimi kapalı.",
    };
  }
  if (input.kind === "clear") {
    delete p.interactions;
    await write();
    return { notice: "Paneldeki etkileşimler temizlendi." };
  }
  if (input.kind === "watch") {
    if (
      input.enabled &&
      (!input.terms.length || !input.sources.length || !s.background)
    )
      return { error: "Önce 7/24 çalışmayı açın, konu ve kaynak seçin." };
    p.monitor = {
      terms: input.terms,
      sources: input.sources,
      enabled: input.enabled,
      approvedAt: input.enabled ? Date.now() : undefined,
      rows: p.monitor?.rows.filter((r) => input.terms.includes(r.topic)) ?? [],
    };
    await write();
    return { notice: "İzleme ayarları kaydedildi." };
  }
  if (input.kind === "scan") {
    await scan(s, p, write);
    return { notice: p.monitor?.error || "Tarama tamamlandı." };
  }
  if (input.kind === "collect")
    return collect(s, p, input.feed, input.page, input.private, write);
  const item = p.interactions?.find((x) => x.id === input.id);
  if (input.kind === "mark") {
    if (!item) return { error: "Etkileşim bulunamadı." };
    item[input.flag] = input.value;
    await write();
    return { notice: "Kutu güncellendi. Platforma bildirim gönderilmedi." };
  }
  if (!item || item.private || item.answer || input.approved !== true)
    return { error: "Yanıtlanabilir bir yorum seçin." };
  const n = feeds.parse(item.source),
    id = item.id.split(":").at(-1);
  if (!safe(id) || item.account !== identity(p, n, item.page))
    return { error: "Hedef hesap değişti." };
  if (
    (n === "x" && (!p.social?.x?.publishing || input.text.length > 280)) ||
    (n === "youtube" && !p.social?.youtube?.engage) ||
    (n === "facebook" && !p.meta?.messages) ||
    (n === "instagram" && !p.meta?.comments)
  )
    return { error: "Yanıt iznini ve uzunluğu kontrol edin." };
  const token = await access(s, p, n, item.page, write);
  item.answer = "Gönderim başlatıldı";
  await write();
  try {
    if (n === "youtube")
      await call(
        "https://www.googleapis.com/youtube/v3/comments?part=snippet",
        token,
        { snippet: { parentId: id, textOriginal: input.text } },
      );
    else if (n === "x")
      await call("https://api.x.com/2/tweets", token, {
        text: input.text,
        reply: { in_reply_to_tweet_id: id },
      });
    else
      await call(
        graph + id + (n === "instagram" ? "/replies" : "/comments"),
        token,
        { message: input.text },
      );
    item.answer = "Yanıt gönderildi";
    item.answeredAt = Date.now();
    item.read = true;
  } catch {
    item.answer = "Sonuç belirsiz. Platformu kontrol edin.";
  }
  await write();
  return { notice: item.answer };
}

export async function syncNext(s: Store, p: Profile, write: Write) {
  const sync = p.syncing;
  if (!sync) return;
  const feeds: [Feed, string | undefined, boolean][] = [];
  if (p.social?.youtube?.subject) feeds.push(["youtube", undefined, false]);
  if (p.social?.x?.subject) {
    feeds.push(["x", undefined, false]);
    if (p.social.x.engage) feeds.push(["x", undefined, true]);
  }
  for (const page of p.meta?.pages ?? []) {
    for (const dm of [false, true]) {
      if (dm ? !p.meta?.messages : !p.meta?.comments) continue;
      feeds.push(["facebook", page.id, dm]);
      if (page.instagramId) feeds.push(["instagram", page.id, dm]);
    }
  }
  sync.last = Date.now();
  if (!feeds.length) {
    sync.failed = true;
    await write();
    return;
  }
  const item = feeds[sync.cursor % feeds.length];
  sync.cursor = (sync.cursor + 1) % feeds.length;
  try {
    delete sync.failed;
    await collect(s, p, item[0], item[1], item[2], write);
  } catch {
    sync.failed = true;
    await write();
  }
}
