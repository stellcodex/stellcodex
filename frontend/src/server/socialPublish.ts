import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { channels, chunkSize, maxText, type Post } from "../lib/admin/social";
import { appFor, type Profile, type Store } from "./connectionVault";
import { renewAccess } from "./socialAccounts";
const draftFields = z
  .object({
    campaign: z.string().trim().min(1).max(80).optional(),
    planned: z.number().int().min(1).max(8640000000000000).optional(),
    channel: z.enum(channels),
    text: z.string().trim().min(1).max(5000),
    title: z.string().trim().min(1).max(100).optional(),
    media: z
      .string()
      .url()
      .max(2048)
      .refine((x) => {
        if (!URL.canParse(x)) return false;
        const url = new URL(x);
        return url.protocol === "https:" && !url.username && !url.password;
      })
      .optional(),
    visibility: z.enum(["private", "public", "unlisted"]).optional(),
  })
  .strict();
export const postInput = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("recoverable"),
      id: z.string().uuid(),
      draft: draftFields.extend({
        title: z.string().max(100).optional(),
        text: z.string().max(5000),
        media: z.string().max(2048).optional(),
      }),
      variants: z
        .object({
          x: z.string().max(5000).optional(),
          linkedin: z.string().max(5000).optional(),
          facebook: z.string().max(5000).optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({ kind: z.literal("discardRecovery"), id: z.string().uuid() })
    .strict(),
  draftFields.extend({ kind: z.literal("save") }),
  z
    .object({
      kind: z.literal("batch"),
      items: z.array(draftFields).min(1).max(12),
    })
    .strict(),
  z
    .object({
      kind: z.literal("revise"),
      id: z.string().uuid(),
      revision: z.string().uuid(),
      draft: draftFields,
    })
    .strict(),
  z.object({ kind: z.literal("dispatch"), id: z.string().uuid() }).strict(),
  z.object({ kind: z.literal("cancel"), id: z.string().uuid() }).strict(),
  z.object({ kind: z.literal("remove"), id: z.string().uuid() }).strict(),
  z
    .object({
      kind: z.literal("publish"),
      id: z.string().uuid(),
      destination: z.string().min(1).max(256),
      approved: z.literal(true),
      revision: z.string().uuid(),
      chunks: z
        .array(z.string().regex(/^[a-f0-9]{64}$/))
        .min(1)
        .max(128)
        .optional(),
      schedule: z.boolean().optional(),
      size: z
        .number()
        .int()
        .positive()
        .max(256 * 1024 * 1024)
        .optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("chunk"),
      id: z.string().uuid(),
      offset: z.number().int().nonnegative(),
      data: z
        .string()
        .max(2800000)
        .regex(/^[A-Za-z0-9+/]+=*$/),
    })
    .strict(),
]);
const graph = "https://graph.facebook.com/v24.0/";
const google = "https://www.googleapis.com/upload/youtube/v3/videos";
const safeId = (id: unknown) => {
  if (typeof id !== "string" || !/^[a-zA-Z0-9_.:-]{1,200}$/.test(id))
    throw Error("id");
  return id;
};
async function send(
  post: Post,
  token: string,
  subject: string,
  page: string,
  size: number | undefined,
  request: typeof fetch,
) {
  const call = async (url: string, body?: object, access = token) => {
    const r = await request(url, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + access,
        "Content-Type": "application/json",
        ...(post.channel === "linkedin"
          ? { "X-Restli-Protocol-Version": "2.0.0" }
          : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) throw Error("provider");
    if (post.channel === "linkedin" && r.headers.get("x-restli-id"))
      return { id: r.headers.get("x-restli-id") };
    return r.json();
  };
  const text = post.text;
  switch (post.channel) {
    case "x":
      return safeId(
        (await call("https://api.x.com/2/tweets", { text })).data.id,
      );
    case "linkedin":
      return safeId(
        (
          await call("https://api.linkedin.com/v2/ugcPosts", {
            author: "urn:li:person:" + subject,
            lifecycleState: "PUBLISHED",
            specificContent: {
              "com.linkedin.ugc.ShareContent": {
                shareCommentary: { text },
                shareMediaCategory: "NONE",
              },
            },
            visibility: {
              "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC",
            },
          })
        ).id,
      );
    case "facebook":
    case "instagram": {
      const data = await call(
        graph +
          safeId(page) +
          "?fields=access_token,instagram_business_account",
      );
      if (typeof data.access_token !== "string" || !data.access_token)
        throw Error("page");
      if (post.channel === "facebook")
        return safeId(
          (
            await call(
              graph + page + "/feed",
              { message: text },
              data.access_token,
            )
          ).id,
        );
      if (data.instagram_business_account?.id !== subject)
        throw Error("identity");
      const container = safeId(
        (
          await call(
            graph + safeId(subject) + "/media",
            { image_url: post.media, caption: text },
            data.access_token,
          )
        ).id,
      );
      for (let i = 0; i < 4; i++) {
        const check = await call(
          graph + container + "?fields=status_code",
          undefined,
          data.access_token,
        );
        if (check.status_code === "FINISHED")
          return safeId(
            (
              await call(
                graph + subject + "/media_publish",
                { creation_id: container },
                data.access_token,
              )
            ).id,
          );
        if (check.status_code !== "IN_PROGRESS") break;
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }
      throw Error("container");
    }
    case "tiktok": {
      const r = await call(
        "https://open.tiktokapis.com/v2/post/publish/inbox/video/init/",
        { source_info: { source: "PULL_FROM_URL", video_url: post.media } },
      );
      if (r.error?.code !== "ok") throw Error("inbox");
      return safeId(r.data.publish_id);
    }
    case "youtube": {
      if (!size) throw Error("size");
      const r = await request(
        google + "?uploadType=resumable&part=snippet,status",
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + token,
            "Content-Type": "application/json",
            "X-Upload-Content-Length": String(size),
            "X-Upload-Content-Type": "video/mp4",
          },
          body: JSON.stringify({
            snippet: { title: post.title, description: text, categoryId: "22" },
            status: post.nativeSchedule
              ? {
                  privacyStatus: "private",
                  publishAt: new Date(post.planned).toISOString(),
                }
              : { privacyStatus: post.visibility },
          }),
          redirect: "error",
          cache: "no-store",
          signal: AbortSignal.timeout(15000),
        },
      );
      if (!r.ok) throw Error("upload");
      const url = new URL(r.headers.get("location") || "");
      if (
        url.origin !== "https://www.googleapis.com" ||
        url.pathname !== new URL(google).pathname ||
        !url.searchParams.has("upload_id")
      )
        throw Error("location");
      post.upload = { url: url.href, offset: 0, size };
      return undefined;
    }
  }
}
export function conflicts(store: Store, post: Post, destination: string) {
  return store.profiles.some((profile) =>
    profile.posts?.some(
      (other) =>
        other.status === "scheduled" &&
        other.scheduledFor === destination &&
        other.channel === post.channel &&
        Math.floor(other.planned / 60000) === Math.floor(post.planned / 60000),
    ),
  );
}
export function revoke(post: Post) {
  (post.history ??= []).push({
    at: Date.now(),
    action: "Onay geri çekildi",
    target: post.scheduledFor,
  });
  post.revision = randomUUID();
  delete post.approvalHash;
  post.status = "draft";
  delete post.scheduledFor;
  delete post.destination;
  delete post.approved;
}

export function approvalHash(profile: string, post: Post, target: string) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        profile,
        post.id,
        post.revision,
        post.channel,
        target,
        post.text,
        post.title,
        post.media,
        post.visibility,
        post.planned,
        post.approved,
        post.nativeSchedule,
        post.chunks,
      ]),
    )
    .digest("hex");
}

function record(p: Profile, post: Post, target: string, scheduled: boolean) {
  post.approved = Date.now();
  post.approvalHash = approvalHash(p.id, post, target);
  (post.history ??= []).push({
    at: post.approved,
    action: scheduled ? "Plan onaylandı" : "Gönderim onaylandı",
    target,
    planned: scheduled ? post.planned : undefined,
    hash: post.approvalHash,
  });
}

export async function processPost(
  store: Store,
  p: Profile,
  input: z.infer<typeof postInput>,
  write: () => Promise<void>,
  request = fetch,
) {
  if (input.kind === "recoverable" || input.kind === "discardRecovery") {
    const rest = (p.recovery ?? []).filter((x) => x.id !== input.id);
    if (input.kind === "recoverable")
      rest.unshift({
        id: input.id,
        at: Date.now(),
        draft: input.draft,
        variants: input.variants,
      });
    p.recovery = rest.slice(0, 5);
    await write();
    return {
      notice:
        input.kind === "recoverable"
          ? "Kurtarma kopyası kaydedildi."
          : "Kurtarma kopyası kaldırıldı.",
    };
  }
  const posts = (p.posts ??= []);
  if (
    input.kind === "save" ||
    input.kind === "batch" ||
    input.kind === "revise"
  ) {
    const drafts =
      input.kind === "batch"
        ? input.items
        : input.kind === "revise"
          ? [input.draft]
          : [draftFields.strip().parse(input)];
    for (const d of drafts) {
      if (
        d.text.length > maxText[d.channel] ||
        (["instagram", "tiktok"].includes(d.channel) && !d.media) ||
        (d.channel === "youtube" && (!d.title || !d.visibility))
      )
        return { error: "Metin, medya veya görünürlük alanını kontrol edin." };
    }
    if (input.kind === "revise") {
      const index = posts.findIndex((x) => x.id === input.id);
      const current = posts[index];
      if (
        !current ||
        current.status !== "draft" ||
        input.revision !== (current.revision ?? current.id)
      )
        return { error: "Taslak değişti. Planlıysa önce onayı geri çekin." };
      const previous = {
        ...draftFields.strip().parse(current),
        at: Date.now(),
      };
      posts[index] = {
        ...input.draft,
        id: current.id,
        created: current.created,
        status: "draft",
        revision: randomUUID(),
        history: current.history,
        versions: [previous, ...(current.versions ?? [])].slice(0, 5),
      };
    } else {
      if (posts.length + drafts.length > 100)
        return { error: "Bu işlem profilin 100 kayıt sınırını aşar." };
      posts.unshift(
        ...drafts.map((d) => ({
          ...d,
          id: randomUUID(),
          created: Date.now(),
          status: "draft" as const,
        })),
      );
    }
    await write();
    return {
      notice: drafts.length + " taslak kaydedildi. Paylaşım yapılmadı.",
    };
  }
  const post = posts.find((x) => x.id === input.id);
  if (!post) return { error: "Kayıt bulunamadı." };
  if (input.kind === "cancel") {
    if (post.status !== "scheduled" && post.status !== "blocked")
      return { error: "Plan değişti. Yeniden kontrol edin." };
    revoke(post);
    await write();
    return { notice: "Zamanlanmış gönderim iptal edildi." };
  }
  if (input.kind === "remove") {
    if (["scheduled", "uploading"].includes(post.status))
      return { error: "Önce planı iptal edin veya yüklemeyi tamamlayın." };

    p.posts = posts.filter((x) => x !== post);
    await write();
    return { notice: "Yalnızca yerel kayıt kaldırıldı." };
  }
  if (input.kind === "chunk") {
    const upload = post.upload;
    if (
      post.channel !== "youtube" ||
      post.status !== "uploading" ||
      !upload ||
      input.offset !== upload.offset
    )
      return { error: "Yükleme oturumu veya konum geçersiz." };
    const bytes = Buffer.from(input.data, "base64");
    if (bytes.length !== Math.min(chunkSize, upload.size - upload.offset))
      return { error: "Video parçası eksik." };
    if (
      post.chunks?.[upload.offset / chunkSize] !==
        createHash("sha256").update(bytes).digest("hex") ||
      post.approvalHash !==
        approvalHash(p.id, post, p.social?.youtube?.subject ?? "")
    )
      return { error: "Video veya hesap onayla eşleşmiyor." };
    const end = upload.offset + bytes.length;
    post.status = "sending";
    await write();
    try {
      const res = await request(upload.url, {
        method: "PUT",
        headers: {
          "Content-Type": "video/mp4",
          "Content-Range":
            "bytes " + input.offset + "-" + (end - 1) + "/" + upload.size,
        },
        body: new Uint8Array(bytes),
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(30000),
      });
      if (
        end < upload.size &&
        res.status === 308 &&
        res.headers.get("range") === "bytes=0-" + (end - 1)
      ) {
        upload.offset = end;
        post.status = "uploading";
      } else if (end === upload.size && res.ok) {
        post.remote = safeId((await res.json()).id);
        delete post.upload;
        post.status = "uploaded";
        post.completed = Date.now();
      } else throw Error("upload");
    } catch {
      post.status = "uncertain";
      delete post.upload;
    }
  } else {
    const dispatch = input.kind === "dispatch";
    if (dispatch) {
      if (
        post.status !== "scheduled" ||
        !post.scheduledFor ||
        !post.approved ||
        post.approvalHash !== approvalHash(p.id, post, post.scheduledFor) ||
        !post.planned ||
        Date.now() < post.planned ||
        Date.now() - post.planned > 900000
      )
        return {
          error: "Plan etkin değil veya süre geçti. Yeniden onaylayın.",
        };
    } else if (post.status !== "draft")
      return { error: "İşleme alınmış bir kayıt tekrar gönderilemez." };
    if (input.kind === "publish") {
      if (
        input.approved !== true ||
        input.revision !== (post.revision ?? post.id)
      )
        return { error: "Taslak değişti. Güncel içeriği yeniden onaylayın." };
      if (
        post.channel === "youtube" &&
        (!input.size ||
          input.chunks?.length !== Math.ceil(input.size / chunkSize))
      )
        return { error: "Video doğrulanamadı. Dosyayı yeniden seçin." };
    }
    const n = post.channel;
    let token: string,
      subject =
        input.kind === "dispatch" ? post.scheduledFor : input.destination,
      page = "";
    if (n === "facebook" || n === "instagram") {
      const meta = p.meta,
        selected = meta?.pages.find(
          (x) => (n === "facebook" ? x.id : x.instagramId) === subject,
        );
      if (!selected || !meta.publishing || meta.expires <= Date.now())
        return { error: "Sayfa veya yayın izni geçersiz." };
      token = meta.token;
      page = selected.id;
      post.destination = n === "instagram" ? selected.instagram : selected.name;
    } else {
      const a = p.social?.[n];
      if (
        !a?.publishing ||
        !a.subject ||
        a.subject !== subject ||
        (n === "youtube" && (input.kind !== "publish" || !input.size))
      )
        return { error: "Hedef değişti veya yayın izni eksik." };
      try {
        await renewAccess(n, a, appFor(store, n), write, request);
      } catch {
        return { error: "Erişim yenilenemedi. Bağlantıyı kontrol edin." };
      }
      if (!a.publishing)
        return { error: "Yayın izni yenilenmedi. Hesabı kontrol edin." };
      token = a.token;
      post.destination = a.label;
    }
    if (input.kind === "publish" && input.schedule && n === "youtube") {
      if (
        post.visibility !== "public" ||
        !post.planned ||
        post.planned <= Date.now()
      )
        return {
          error:
            "YouTube zamanlaması için ileri bir saat ve herkese açık görünürlük seçin.",
        };
      post.nativeSchedule = true;
    } else if (input.kind === "publish" && input.schedule) {
      if (!post.planned || post.planned <= Date.now())
        return { error: "Bu içerik için gelecekte bir zaman seçin." };
      post.scheduledFor = subject;
      post.status = "scheduled";
      record(p, post, subject, true);
      await write();
      return {
        notice: "Onaylandı. Zamanlanmış iş sunucu kuyruğuna alındı.",
      };
    }
    if (input.kind === "publish") {
      if (n === "youtube") post.chunks = input.chunks;
      record(p, post, subject, !!input.schedule);
    }
    post.status = "sending";
    // Claim this draft in the immutable vault revision before contacting a publishing endpoint.
    await write();
    try {
      post.remote = await send(
        post,
        token,
        subject,
        page,
        input.kind === "publish" ? input.size : undefined,
        request,
      );
      post.status =
        n === "tiktok" ? "inbox" : n === "youtube" ? "uploading" : "published";
      if (post.status === "published" || post.status === "inbox")
        post.completed = Date.now();
    } catch {
      post.status = "uncertain";
    }
  }
  await write();
  return post.status === "uncertain"
    ? {
        error:
          "Sonuç doğrulanamadı. Tekrar göndermeden önce platformu kontrol edin.",
      }
    : {
        notice:
          post.status === "uploaded"
            ? "Video YouTube’a aktarıldı. İşleme ve görünürlüğü Studio’dan kontrol edin."
            : post.status === "inbox"
              ? "Aktarım başlatıldı. Yayını TikTok gelen kutusunda tamamlayın."
              : post.status === "published"
                ? "Paylaşım yayınlandı."
                : "Video aktarılıyor…",
      };
}
