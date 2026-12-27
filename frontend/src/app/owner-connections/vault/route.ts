import {
  namespace,
  revisions,
  decode,
  encode,
  ready,
} from "@/server/socialRuntime";
import { register, unregister, queue } from "@/server/socialQueue";
import { listenInput, listenAction } from "@/server/socialListening";
import { readInbox } from "@/server/socialInbox";
import {
  postInput,
  processPost,
  revoke,
  conflicts,
} from "@/server/socialPublish";
import { vendors } from "@/lib/admin/infrastructure";
import { inspectAccount } from "@/server/infrastructure";
import { archive } from "@/server/chatArchive";
import { executeTool, toolSchema } from "@/server/aiTools";
import { providerBalance } from "@/server/providerBalance";
import {
  head,
  list,
  BlobNotFoundError,
  get,
  put,
  BlobPreconditionFailedError,
} from "@vercel/blob";
import {
  begin,
  finish,
  checkIdentity,
  networks,
} from "@/server/socialAccounts";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { ids } from "@/lib/admin/connections";
import { studioOwner } from "@/lib/server/studioOwner";
import { device, remember, restore, forget } from "@/server/deviceSession";
import { routeChat } from "@/server/usageRouting";
import { readNotice } from "@/lib/admin/socialHealth";
import { compose, studioInput } from "@/server/socialStudio";
import { tasks, type Task, periodCounters } from "@/lib/admin/routing";
import { connect, input, model as modelId } from "@/server/ownerConnections";
import {
  type Store,
  appFor,
  addProfile,
  overview,
  vaultPath,
  seal,
  validState,
} from "@/server/connectionVault";
import { exchange, loginUrl, pages } from "@/server/metaConnections";
import { capabilities, executeAgentTool, AgentToolError, assertNoVaultSecrets } from "@/server/stellAgent";
import { conversationInstructions, conversationTask, parseConversationReply } from "@/lib/admin/stellConversation";
import { state as memoryState, editMemory, saveNote, feedback, memoryView, memoryContext, recordTool } from "@/server/stellMemory";
import { detectTask } from "@/lib/admin/routing";
import { managementContext } from "@/server/stellManagement";
import { reportContext } from "@/lib/admin/managementCore";
import { agentPrompt, parseAgentPlan, validateAction, type AgentReceipt } from "@/lib/admin/agentProtocol";
export const maxDuration = 60;
const schema = z
  .object({
    action: z.enum([
      "status",
      "resume",
      "forget",
      "prepareProfiles",
      "setPolicy",
      "automatic",
      "memoryList",
      "memorySave",
      "memoryDelete",
      "memoryToggle",
      "memoryClear",
      "memoryFeedback",
      "memoryContext",
      "agentCapabilities",
      "agentPlan",
      "agentExecute",
      "socialStudio",
      "tool",
      "openThread",
      "deleteThread",
      "balance",
      "measure",
      "infraConnect",
      "infraRemove",
      "infraCheck",
      "checkNext",
      "socialMaintain",
      "socialPost",
      "workerOn",
      "workerOff",
      "listen",
      "socialInbox",
      "socialLimit",
      "resetVault",
      "versions",
      "socialStart",
      "socialFinish",
      "socialCheck",
      "socialRemove",
      "addProfile",
      "renameProfile",
      "selectProfile",
      "deleteProfile",
      "create",
      "unlock",
      "save",
      "remove",
      "chat",
      "models",
      "configure",
      "start",
      "finish",
      "refresh",
      "disconnect",
    ]),
    readApproved: z.literal(true).optional(),
    agentApproved: z.literal(true).optional(),
    stellConversation: z.literal(true).optional(),
    stellMemory: z.literal(true).optional(),
    memoryNote: z.string().trim().min(3).max(500).optional(),
    memoryScope: z.union([z.literal("all"), z.enum(Object.keys(tasks) as Task[])]).optional(),
    memoryId: z.string().uuid().optional(),
    memoryEnabled: z.boolean().optional(),
    memoryRating: z.enum(["useful","notUseful"]).optional(),
    agentLocal: z.literal(true).optional(),
    agentAction: z.unknown().optional(),
    agentGoal: z.string().trim().min(1).max(4000).optional(),
    agentTrace: z.array(z.object({tool:z.string().max(40),ok:z.boolean(),detail:z.string().max(16000)}).strict()).max(12).optional(),
    listen: listenInput.optional(),
    studio: studioInput.optional(),
    post: postInput.optional(),
    engage: z.boolean().optional(),
    comments: z.boolean().optional(),
    feed: z.enum(["youtube", "x", "instagram", "facebook"]).optional(),
    pageId: z.string().regex(/^\d+$/).optional(),
    publishing: z.boolean().optional(),
    network: z.enum(networks).optional(),
    application: z
      .object({
        id: z.string().regex(/^[a-zA-Z0-9_.-]{3,256}$/),
        secret: z.string().regex(/^[!-~]{8,512}$/),
      })
      .strict()
      .optional(),
    generation: z
      .string()
      .regex(/^\d{13}-[a-f0-9]{24}$/)
      .optional(),
    profile: z
      .string()
      .regex(/^[a-f0-9]{32}$/)
      .optional(),
    label: z.string().trim().min(1).max(60).optional(),
    reuseApp: z.boolean().optional(),
    remember: z.boolean().optional(),
    password: z.string().min(14).max(256).optional(),
    service: z.enum(ids).optional(),
    target: z
      .string()
      .regex(/^[a-f0-9]{32}$/)
      .optional(),
    tool: toolSchema.optional(),
    thread: z.string().uuid().optional(),
    vendor: z.enum(vendors).optional(),
    credential: z
      .object({
        token: z
          .string()
          .min(8)
          .max(4096)
          .regex(/^[!-~]+$/),
        accessId: z
          .string()
          .regex(/^[A-Z0-9]{16,128}$/)
          .optional(),
        session: z
          .string()
          .max(8192)
          .regex(/^[!-~]+$/)
          .optional(),
      })
      .strict()
      .optional(),
    manual: z.boolean().optional(),
    before: z.number().int().positive().optional(),
    revision: z.number().int().nonnegative().optional(),
    economy: z.boolean().optional(),
    balanceFallback: z.boolean().optional(),
    task: z.enum(Object.keys(tasks) as Task[]).optional(),
    policy: z
      .object({
        enabled: z.boolean(),
        daily: z.number().int().min(0).max(1e8),
        monthly: z.number().int().min(0).max(1e9),
        rate: z.number().min(0).max(1e6),
        preferred: z.array(z.enum(Object.keys(tasks) as Task[])).max(6),
        model: modelId,
      })
      .strict()
      .optional(),
    platform: z.enum(["meta", ...networks]).optional(),
    limit: z.number().int().min(0).max(1e6).optional(),
    key: z.string().max(1024).optional(),
    model: z.string().optional(),
    messages: z.array(z.unknown()).optional(),
    appId: z
      .string()
      .regex(/^\d{5,30}$/)
      .optional(),
    secret: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{16,256}$/)
      .optional(),
    state: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    code: z.string().min(1).max(4096).optional(),
  })
  .strict();
function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
function conflict(e: unknown) {
  return (
    e instanceof BlobPreconditionFailedError ||
    /already exists/i.test(String(e))
  );
}
const fail = (error: string, status = 400) => json({ error }, status);
// Bound read-only work even if an SDK ignores cancellation. Never retry writes.
async function bounded<T>(
  ms: number,
  run: (signal: AbortSignal) => Promise<T>,
) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new DOMException("Deadline exceeded", "TimeoutError"));
      controller.abort();
    }, ms);
  });
  try {
    return await Promise.race([run(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function unavailable(stage: string, error: unknown) {
  const timeout = error instanceof Error && error.name === "TimeoutError";
  console.warn("vault", stage, timeout ? "timeout" : "unavailable");
  return fail(
    timeout
      ? "Kasa isteği zaman aşımına uğradı. Yeniden deneyin."
      : stage === "session"
        ? "Oturum servisine erişilemedi."
        : "Özel kasa deposuna erişilemedi. Vercel Blob bağlantısını ve izinlerini kontrol edin.",
    503,
  );
}

export async function POST(req: Request) {
  let owner;
  try {
    owner = await bounded(5000, (signal) => studioOwner(req, signal));
  } catch (error) {
    return unavailable("session", error);
  }
  if (!owner)
    return fail(
      "Ürün sahibi oturumu doğrulanamadı. Google ile yeniden giriş yapın.",
      403,
    );
  const text = await req.text();
  if (text.length > 3100000) return fail("İstek çok büyük.", 413);
  const parsed = schema.safeParse(
    await Promise.resolve()
      .then(() => JSON.parse(text))
      .catch(() => null),
  );
  if (
    text.length > 120000 &&
    parsed.success &&
    parsed.data.action !== "tool" &&
    !(parsed.data.action === "socialPost" && parsed.data.post?.kind === "chunk")
  )
    return fail("İstek çok büyük.", 413);
  if (!parsed.success) return fail("Alanları kontrol edin.", 422);
  const {
    action,
    password: supplied,
    service,
    key,
    model,
    messages,
    appId,
    secret,
    state,
    code,
  } = parsed.data;
  if (
    action === "socialMaintain" ||
    (readNotice(parsed.data) && parsed.data.readApproved !== true)
  )
    return fail("Sağlayıcı okuması için açık onay gerekli.", 403);
  const origin = new URL(req.url).origin;
  const redirect = origin + "/owner-connections/callback";
  if (
    ["start", "finish", "socialStart", "socialFinish"].includes(action) &&
    !["https://stellcodex.com", "https://www.stellcodex.com"].includes(origin)
  )
    return fail("Yetkilendirme için StellCodex alan adını kullanın.", 403);
  const original = vaultPath(String(owner));
  const prefix = original + ".versions/";
  const keyId = device(req);
  if (action === "forget") return forget(json({ ok: true }), original, keyId);
  const session =
    !supplied &&
    keyId &&
    !["status", "versions", "resetVault", "create", "unlock"].includes(action)
      ? await bounded(5000, (signal) => restore(original, keyId, signal)).catch(
          () => undefined,
        )
      : undefined;
  if (action === "resume" && !session) return json({ active: false });
  const generation =
    action === "resume"
      ? session?.generation || undefined
      : parsed.data.generation;
  const password =
    supplied ||
    (session && session.generation === (generation ?? "")
      ? session.password
      : undefined);
  async function opened(data: object, id = generation) {
    if (parsed.data.remember && supplied) {
      try {
        return await remember(
          json({ ...data, remembered: true }),
          original,
          supplied,
          id,
          keyId,
        );
      } catch {
        return json({ ...data, remembered: false });
      }
    }
    return forget(json(data), original, keyId);
  }
  const path = generation ? prefix + generation + ".json" : original;
  try {
    if (action === "versions") {
      const versions = await bounded(5000, async (abortSignal) => {
        const ids: string[] = [];
        let cursor: string | undefined;
        do {
          const page = await list({ prefix, cursor, abortSignal });
          for (const blob of page.blobs) {
            const id = blob.pathname
              .slice(prefix.length)
              .match(/^(\d{13}-[a-f0-9]{24})\.json$/)?.[1];
            if (id) ids.push(id);
          }
          cursor = page.hasMore ? page.cursor : undefined;
        } while (cursor);
        return ids.sort().reverse();
      });
      return json({ versions });
    }
    if (action === "resetVault") {
      if (!password || generation) return fail("Yeni kasa parolası gerekiyor.");
      // Never read, move or overwrite a previous vault during recovery.
      const id = Date.now() + "-" + randomBytes(12).toString("hex");
      const destination = prefix + id + ".json";
      const fresh: Store = { profiles: [] };
      addProfile(fresh, "Ana hesap");
      await put(destination, await seal(destination, password, fresh), {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType: "text/plain",
      });
      return opened(
        { ...overview(fresh, fresh.profiles[0]), generation: id },
        id,
      );
    }
    if (action === "create" && generation) return fail("Geçersiz kasa.");
    if (action === "status") {
      try {
        await bounded(5000, (abortSignal) => head(path, { abortSignal }));
        return json({ exists: true });
      } catch (error) {
        if (error instanceof BlobNotFoundError) return json({ exists: false });
        // Private reads may still work if the metadata endpoint is unavailable.
        try {
          const existing = await bounded(3500, (abortSignal) =>
            get(path, { access: "private", useCache: false, abortSignal }),
          );
          if (existing?.stream) {
            void existing.stream.cancel().catch(() => {});
            return json({ exists: true });
          }
        } catch {}
        return unavailable("metadata", error);
      }
    }
    if (!password) return fail("Kasa parolası gerekiyor.");
    const runtimeId = namespace(path),
      rev = revisions(runtimeId, path);
    const read = () => bounded(10000, (signal) => rev.read(signal));
    let item;
    try {
      item = await read();
    } catch (error) {
      return unavailable("read", error);
    }
    if (action === "create" && item) return fail("Kasa zaten var.", 409);
    if (!item && action !== "create") return fail("Önce kasa oluşturun.", 404);
    let store: Store = { profiles: [] };
    if (item) {
      try {
        store = await decode(item.file, runtimeId, item.encrypted, password);
      } catch {
        return fail("Kasa açılamadı. Parolayı kontrol edin.", 403);
      }
    }
    const write = async () => {
      const version = item ? item.version + 1 : 0;
      item = await rev.save(
        version,
        await encode(rev.slot(version), runtimeId, store, password),
      );
    };
    async function enable() {
      if (!ready()) throw Error("Worker unavailable");
      await register(runtimeId);
      store.background ??= { since: Date.now() };
      delete store.paused;
    }
    const { profile, label, reuseApp } = parsed.data;
    if (action === "create") addProfile(store, "Ana hesap");
    const vault =
      action === "create" || action === "unlock" || action === "resume"
        ? store.profiles[0]
        : store.profiles.find((p) => p.id === profile);
    if (!vault) return fail("Hesap bulunamadı. Kasayı yeniden açın.", 409);
    if (action === "refresh" || action === "socialCheck") {
      const network = action === "refresh" ? "meta" : parsed.data.network;
      if (!network) return fail("Platform seçin.");
      const account = network === "meta" ? vault.meta : vault.social?.[network];
      if (
        !account ||
        (account.expires <= Date.now() &&
          !("refresh" in account && account.refresh))
      )
        return fail("Hesabı tekrar bağlayın.");
      const meter = periodCounters(vault.readUsage?.[network]);
      const cap = vault.readLimits?.[network];
      if (cap && meter.day.requests >= cap)
        return fail("Günlük kontrol sınırına ulaşıldı.", 429);
      meter.day.requests++;
      meter.month.requests++;
      (vault.readUsage ??= {})[network] = meter;
      await write();
    }
    const chats = archive(path, password);
    // Stored inside the existing owner's encrypted vault; no key or settings migration.
    function safeMemoryContext(task:Task,agent=false) {
      const context=memoryContext(store,task,agent);
      try { assertNoVaultSecrets(store,context); return context; } catch { return ""; }
    }
    switch (action) {
      case "memoryList": return json({memory:memoryView(store)});
      case "memoryContext": return json({context:safeMemoryContext(parsed.data.task??"general")});
      case "memorySave": {
        if(!parsed.data.memoryNote || !parsed.data.memoryScope) return fail("Hafıza notu ve kapsam gerekli.",422);
        try {
          assertNoVaultSecrets(store,parsed.data.memoryNote);
          saveNote(store,parsed.data.memoryNote,parsed.data.memoryScope);
        } catch(e) { return fail(e instanceof Error?e.message:"Not kaydedilemedi.",422); }
        await write();
        return json({memory:memoryView(store)});
      }
      case "memoryDelete": {
        if(!parsed.data.memoryId)return fail("Not kimliği gerekli.",422);
        const m=editMemory(store); m.notes=m.notes.filter(n=>n.id!==parsed.data.memoryId);
        await write();return json({memory:memoryView(store)});
      }
      case "memoryToggle": {
        if(typeof parsed.data.memoryEnabled!=="boolean")return fail("Hafıza durumu gerekli.",422);
        editMemory(store).enabled=parsed.data.memoryEnabled;
        await write();return json({memory:memoryView(store)});
      }
      case "memoryClear": {
        store.stellMemory={enabled:memoryState(store).enabled,notes:[],experiences:[],tools:[]};
        await write();return json({memory:memoryView(store)});
      }
      case "memoryFeedback": {
        if(!parsed.data.memoryId||!parsed.data.memoryRating||!feedback(store,parsed.data.memoryId,parsed.data.memoryRating))return fail("Bu yanıt için etkin bir deneyim kaydı bulunamadı.",409);
        await write();return json({memory:memoryView(store)});
      }
      case "prepareProfiles": {
        for (let i = 1; store.profiles.length < 10 && i <= 25; i++)
          addProfile(store, "Hesap " + i, reuseApp ? vault : undefined);
        break;
      }
      case "infraConnect":
      case "infraRemove":
      case "infraCheck": {
        const { vendor, credential } = parsed.data;
        if (!vendor) return fail("Hizmet seçin.");
        const all = (store.integrations ??= {});
        if (action === "infraRemove") {
          delete all[vendor];
          break;
        }
        if (action === "infraConnect" && all[vendor])
          return fail("Hesap zaten bağlı.", 409);
        const c = action === "infraConnect" ? credential : all[vendor];
        if (!c) return fail("Önce hesabı bağlayın.");
        try {
          const status = await inspectAccount(vendor, c);
          all[vendor] = { ...c, status };
        } catch {
          if (action === "infraCheck" && all[vendor]) {
            all[vendor].status.failed = Date.now();
            await write();
            return json({
              ...overview(store, vault),
              error: "Doğrulama başarısız. Önceki bağlantı korundu.",
            });
          }
          return fail(
            "Hesap doğrulanamadı. Yetki ve anahtar türünü kontrol edin.",
            422,
          );
        }
        break;
      }
      case "measure": {
        const jobs: (() => Promise<void>)[] = [];
        const failed: string[] = [];
        let changed = 0;
        for (const p of store.profiles) {
          for (const service of ["deepseek", "openrouter"] as const) {
            const token = p.keys[service];
            const m = periodCounters(p.usage?.[service]);
            if (
              !token ||
              (!parsed.data.manual &&
                m.balance &&
                Date.now() - m.balance.at < 290000)
            )
              continue;
            jobs.push(async () => {
              try {
                m.balance = await providerBalance(service, token);
                (p.usage ??= {})[service] = m;
                changed++;
              } catch {
                failed.push(p.label + " · " + service);
              }
            });
          }
        }
        for (const vendor of vendors) {
          const c = store.integrations?.[vendor];
          if (
            !c ||
            (!parsed.data.manual &&
              Date.now() - Math.max(c.status.at, c.status.failed ?? 0) <
                3600000)
          )
            continue;
          jobs.push(async () => {
            try {
              c.status = await inspectAccount(vendor, c);
            } catch {
              c.status.failed = Date.now();
              failed.push(vendor);
            }
            changed++;
          });
        }
        const deadline = Date.now() + 25000;
        const worker = async () => {
          while (jobs.length && Date.now() < deadline) {
            const job = jobs.shift();
            if (job) await job();
          }
        };
        await Promise.all(Array.from({ length: 6 }, worker));
        if (changed) await write();
        return json({
          ...overview(store, vault),
          notice:
            "Son kontrol · " +
            new Date().toLocaleTimeString("tr-TR", {
              timeZone: "Europe/Istanbul",
            }) +
            " TSİ" +
            (failed.length ? " · Okunamadı: " + failed.join(", ") : "") +
            (jobs.length ? " · Kalan hesaplar sonraki kontrolde" : ""),
        });
      }
      case "balance": {
        if (service !== "deepseek" && service !== "openrouter")
          return fail("Desteklenmeyen servis.");
        const account = store.profiles.find((p) => p.id === parsed.data.target);
        const token = account?.keys[service];
        if (!account || !token) return fail("Bağlantı bulunamadı.");
        const meter = periodCounters(account.usage?.[service]);
        try {
          meter.balance = await providerBalance(service, token);
        } catch {
          return fail("Bakiye okunamadı. Önceki ölçüm değişmedi.", 502);
        }
        (account.usage ??= {})[service] = meter;
        await write();
        return json({
          ...overview(store, vault),
          notice: "Ölçüm güncellendi.",
        });
      }
      case "setPolicy": {
        const { target, policy } = parsed.data;
        const selected = store.profiles.find((p) => p.id === target);
        if (!selected || !policy || !service || !selected.keys[service])
          return fail("Bağlı bir hesap seçin.");
        (selected.rules ??= {})[service] = policy;
        break;
      }
      case "socialLimit":
      case "checkNext": {
        const { platform, limit, target } = parsed.data;
        if (!platform) return fail("Platform seçin.");
        if (action === "socialLimit") {
          const p = store.profiles.find((p) => p.id === target);
          if (!p || limit === undefined)
            return fail("Profil ve sınır gerekli.");
          (p.readLimits ??= {})[platform] = limit;
          break;
        }
        const options = store.profiles
          .filter((p) => !target || p.id === target)
          .map((p) => ({
            p,
            renewable:
              platform !== "meta" &&
              !!p.social?.[platform]?.refresh &&
              (p.social[platform].refreshExpires ?? Infinity) > Date.now(),
            expires:
              (platform === "meta" ? p.meta : p.social?.[platform])?.expires ??
              0,
            meter: periodCounters(p.readUsage?.[platform]),
            cap: p.readLimits?.[platform] ?? 0,
          }))
          .filter(
            (x) =>
              (x.expires > Date.now() || x.renewable) &&
              (!x.cap || x.meter.day.requests < x.cap),
          )
          .sort((a, b) => a.meter.day.requests - b.meter.day.requests);
        const choice = options[0];
        if (!choice)
          return fail(
            "Geçerli izin ve kullanılabilir günlük sınır bulunamadı.",
          );
        const { p, meter } = choice;
        const account = platform === "meta" ? p.meta : p.social?.[platform];
        meter.day.requests++;
        meter.month.requests++;
        (p.readUsage ??= {})[platform] = meter;
        await write();
        try {
          if (platform === "meta") {
            const fresh = await pages(p.meta.token);
            if (!fresh.length) throw Error("No pages");
            p.meta.pages = fresh;
            p.meta.checked = Date.now();
            delete p.meta.failed;
          } else
            p.social[platform].label = await checkIdentity(
              platform,
              p.social[platform],
              appFor(store, platform),
              write,
            );
        } catch {
          account.failed = Date.now();
          await write();
          return json({
            ...overview(store, vault),
            notice: p.label + " doğrulanamadı. İzin ve kotayı kontrol edin.",
          });
        }
        await write();
        return json({
          ...overview(store, vault),
          notice: p.label + " · " + platform + " doğrulandı.",
        });
      }
      case "socialInbox": {
        if (!parsed.data.feed) return fail("Platform seçin.");
        try {
          const inbox = await readInbox(
            store,
            vault,
            parsed.data.feed,
            parsed.data.pageId,
            write,
          );
          return json({ ...overview(store, vault), inbox });
        } catch {
          return fail(
            "Akış okunamadı. Hesap, izin ve günlük sınırı kontrol edin.",
            422,
          );
        }
      }
      case "workerOn": {
        await enable();
        await write();
        return json({
          ...overview(store, vault),
          notice: "Arka plan başlatıldı.",
        });
      }
      case "workerOff": {
        delete store.background;
        store.paused = true;
        for (const p of store.profiles)
          for (const post of p.posts ?? [])
            if (post.status === "scheduled") revoke(post);
        await write();
        await unregister(runtimeId).catch(() => {});
        return json({
          ...overview(store, vault),
          notice: "Arka plan durduruldu. Planlar taslaklara döndü.",
        });
      }
      case "listen": {
        if (!parsed.data.listen) return fail("İşlem eksik.");
        try {
          const result = await listenAction(
            store,
            vault,
            parsed.data.listen,
            write,
          );
          return json({ ...overview(store, vault), ...result });
        } catch {
          return fail(
            "İşlem doğrulanamadı. API iznini ve kotayı kontrol edin. Yanıt gönderdiyseniz tekrar denemeden önce platformu kontrol edin.",
            422,
          );
        }
      }
      case "socialPost": {
        const input = parsed.data.post;
        if (!input) return fail("İşlem eksik.");
        if (input.kind === "publish" && input.schedule) {
          const post = vault.posts?.find(
            (p) => p.id === input.id && p.status === "draft",
          );
          if (!post?.planned || post.planned <= Date.now())
            return fail("İleri bir tarih seçin.");
          if (input.revision !== (post.revision ?? post.id))
            return fail("Taslak değişti. Tekrar inceleyin.");
          if (conflicts(store, post, input.destination))
            return fail("Bu hesapta aynı dakikaya planlanmış bir yayın var.");
          if (post.channel !== "youtube") {
            if (!store.background) await enable();
            await queue(
              runtimeId,
              Math.max(Date.now() + 10000, post.planned),
              post.id + "-" + post.planned,
            );
          }
        }
        const result = await processPost(store, vault, input, write);
        return json({ ...overview(store, vault), ...result });
      }
      case "agentCapabilities":
        return json({ capabilities: capabilities(store) });
      case "agentPlan": {
        const { agentGoal, agentTrace, task } = parsed.data;
        if (!agentGoal || (!parsed.data.agentLocal && !task && (!service || !model))) return fail("Ajan görevi veya model seçimi eksik.", 422);
        const learnedTask=task??detectTask(agentGoal);
        const supervision=await bounded(3000,()=>managementContext(String(owner))).catch(()=>reportContext([]));
        const learnedContext=safeMemoryContext(learnedTask,true)+"\n"+supervision;
        const budget=parsed.data.agentLocal?7800:28000;
        const prompt = agentPrompt(agentGoal, (agentTrace ?? []) as AgentReceipt[], capabilities(store), budget-learnedContext.length) + learnedContext;
        try { assertNoVaultSecrets(store,prompt); } catch(error) { return fail(error instanceof AgentToolError ? error.message : "Güvenli bağlam oluşturulamadı.",422); }
        if(parsed.data.agentLocal) return prompt.length<=8000 ? json({prompt}) : fail("AWS yerleşik model bağlam sınırı. Daha kısa görev veya kayıtlı API modeli seçin.",422);
        const result = await routeChat(store, vault, {task,service,model,experienceTask:learnedTask,messages:[{role:"user",content:prompt}]}, write);
        if (!result.reply) return json({ ...overview(store,vault), ...result });
        try {
          const plan=parseAgentPlan(result.reply);
          assertNoVaultSecrets(store,plan);
          return json({ ...overview(store,vault), plan, attempts:result.attempts, notice:result.notice });
        } catch {
          return json({ ...overview(store,vault), error:"Model geçerli araç planı döndürmedi. Hiçbir araç çalıştırılmadı.", attempts:result.attempts });
        }
      }
      case "agentExecute": {
        if (parsed.data.agentApproved !== true) return fail("Ajan aracı için açık işlem onayı gerekiyor.",403);
        const validated=validateAction(parsed.data.agentAction);
        if(!validated)return fail("Geçersiz ajan aracı.",422);
        try {
          assertNoVaultSecrets(store,parsed.data.agentAction);
          const receipt = await executeAgentTool(store,parsed.data.agentAction,write);
          assertNoVaultSecrets(store,receipt);
          if(recordTool(store,validated.tool,"confirmed")) await write().catch(()=>undefined);
          return json({ receipt });
        } catch (error) {
          if(recordTool(store,validated.tool,"unconfirmed")) await write().catch(()=>undefined);
          return fail(error instanceof AgentToolError ? error.message : "İşlem doğrulanamadı. Özellikle yazma işlemlerinde tekrar denemeden önce sağlayıcı tarafını kontrol edin.",422);
        }
      }
      case "tool": {
        const { target, tool } = parsed.data;
        if (!target || !tool) return fail("Araç bilgisi eksik.");
        const result = await executeTool(store, target, tool, write).catch(
          () => ({
            error:
              "İşlem doğrulanamadı. Çift ücret riskine karşı tekrar gönderilmedi.",
          }),
        );
        return result instanceof Response
          ? result
          : json({ ...overview(store, vault), ...result });
      }
      case "openThread":
      case "deleteThread": {
        const thread = store.threads?.find((t) => t.id === parsed.data.thread);
        if (!thread) return fail("Sohbet bulunamadı.");
        if (action === "openThread") {
          if (
            parsed.data.before !== undefined &&
            thread.version !== parsed.data.revision
          )
            return fail("Sohbet değişti. Yeniden açın.", 409);
          try {
            return json({
              thread: await chats.open(thread, parsed.data.before),
            });
          } catch {
            return fail("Sohbet sayfası okunamadı. Tekrar deneyin.", 503);
          }
        }
        if (thread.version !== parsed.data.revision)
          return fail("Sohbet değişti. Yeniden açın.", 409);
        store.threads = store.threads.filter((t) => t !== thread);
        await write();
        try {
          await chats.remove(thread);
        } catch {
          return json({
            ...overview(store, vault),
            notice:
              "Kayıt kaldırıldı. Şifreli parçaların silinmesi tamamlanamadı.",
          });
        }
        return json(overview(store, vault));
      }
      case "socialStudio": {
        const result = await compose(store, vault, parsed.data.studio, write);
        return json({ ...overview(store, vault), ...result });
      }
      case "automatic":
      case "chat": {
        if (action === "automatic" && !parsed.data.task)
          return fail("Kullanım amacı seçin.");
        const { thread: id, revision } = parsed.data;
        const existing = store.threads?.find((t) => t.id === id);
        if (id && (existing?.version ?? 0) !== revision)
          return fail("Sohbet başka bir sekmede değişti. Yeniden açın.", 409);
        const conversational=parsed.data.stellConversation===true;
        const useMemory=conversational||parsed.data.stellMemory===true;
        const classified=conversational?conversationTask(messages??[]):parsed.data.task??conversationTask(messages??[]);
        const inventory=conversational?capabilities(store):undefined;
        const instructions=inventory?conversationInstructions({models:[...new Set(inventory.models.map(m=>m.service+" / "+m.model.slice(0,80)))].slice(0,12),tools:[...new Set([...inventory.infrastructure,...inventory.accounts.flatMap(a=>a.networks),"Shell","Studio","Yönetim"]) ]}):undefined;
        const remembered=useMemory?safeMemoryContext(classified??"general"):"";
        const systemMap=conversational?reportContext([]).split("\n")[0]:"";
        const routed = await routeChat(
          store,
          vault,
          {
            economy: parsed.data.economy,
            balanceFallback: parsed.data.balanceFallback,
            task: action === "automatic" ? classified : undefined,
            service,
            model,
            messages,
            system:instructions?instructions+remembered+"\n"+systemMap:remembered||undefined,
            experienceTask:useMemory?(classified??"general"):undefined,
          },
          write,
        );
        const parsedReply=conversational&&routed.reply?parseConversationReply(routed.reply,classified??"general"):undefined;
        const result=parsedReply?{...routed,reply:parsedReply.answer,suggestions:parsedReply.suggestions}:routed;
        if (id && result.reply) {
          const last = z
            .object({
              role: z.literal("user"),
              content: z.string().trim().min(1).max(32000),
            })
            .safeParse(messages?.at(-1));
          if (last.success) {
            try {
              await chats.append(
                existing ?? { id, version: 0, messages: [] },
                [last.data, { role: "assistant", content: result.reply }],
                async (next) => {
                  store.threads = [
                    next,
                    ...(store.threads ?? []).filter((t) => t.id !== id),
                  ];
                  await write();
                },
              );
              return json({
                ...overview(store, vault),
                ...result,
                revision: (revision ?? 0) + 1,
              });
            } catch {
              return json({
                ...result,
                notice:
                  "Yanıt alındı ancak arşiv kaydı doğrulanamadı. Tekrar göndermeden önce arşivi kontrol edin.",
              });
            }
          }
        }
        return json({ ...overview(store, vault), ...result });
      }
      case "socialStart":
      case "socialFinish":
      case "socialCheck":
      case "socialRemove": {
        const { network } = parsed.data;
        if (!network) return fail("Platform seçin.");
        const accounts = (vault.social ??= {});
        const current = accounts[network];
        if (action === "socialStart") {
          let result;
          try {
            if (parsed.data.application) {
              (store.apps ??= {})[network] = parsed.data.application;
              for (const profile of store.profiles)
                if (profile.authorization?.network === network)
                  delete profile.authorization;
            }
            if (
              network === "drive" &&
              !store.apps?.drive &&
              appFor(store, network)
            )
              (store.apps ??= {}).drive = appFor(store, network);
            result = begin(
              network,
              redirect,
              appFor(store, network),
              parsed.data.publishing,
              parsed.data.engage,
            );
          } catch {
            return fail(
              "Sunucuda " + network + " OAuth uygulama bilgileri eksik.",
              503,
            );
          }
          vault.authorization = result.pending;
          await write();
          return json({ url: result.url, state: result.pending.state });
        }
        if (action === "socialRemove") {
          delete accounts[network];
          vault.interactions = vault.interactions?.filter(
            (i) => i.source !== network,
          );
          if (vault.authorization?.network === network)
            delete vault.authorization;
        } else if (action === "socialCheck") {
          if (!current || (current.expires <= Date.now() && !current.refresh))
            return fail("Hesabı tekrar bağlayın.");
          try {
            current.label = await checkIdentity(
              network,
              current,
              appFor(store, network),
              write,
            );
          } catch {
            return fail("Hesap doğrulanamadı. İzinleri kontrol edin.", 502);
          }
        } else {
          const pending = vault.authorization;
          if (
            !pending ||
            pending.network !== network ||
            pending.redirect !== redirect ||
            pending.state !== state ||
            pending.expires <= Date.now() ||
            !code
          )
            return fail("Yetkilendirmeyi yeniden başlatın.", 409);
          try {
            const confirmed = await finish(
              pending,
              code,
              fetch,
              appFor(store, network),
            );
            if (
              !confirmed.refresh &&
              current?.refresh &&
              current.subject &&
              current.subject === confirmed.subject &&
              current.client === confirmed.client &&
              !!current.publishing === !!confirmed.publishing
            ) {
              confirmed.refresh = current.refresh;
              confirmed.refreshExpires = current.refreshExpires;
            }
            accounts[network] = confirmed;
          } catch {
            return fail(
              "Hesap doğrulanamadı. Uygulama izinlerini kontrol edin.",
              502,
            );
          }
          delete vault.authorization;
        }
        break;
      }
      case "addProfile": {
        const created =
          label && addProfile(store, label, reuseApp ? vault : undefined);
        if (!created)
          return fail(
            "Benzersiz bir hesap adı girin. En fazla 25 hesap eklenebilir.",
          );
        await write();
        return json(overview(store, created));
      }
      case "renameProfile":
        if (
          !label ||
          store.profiles.some(
            (p) =>
              p !== vault &&
              p.label.toLocaleLowerCase("tr") === label.toLocaleLowerCase("tr"),
          )
        )
          return fail("Benzersiz bir ad girin.");
        vault.label = label;
        break;
      case "deleteProfile":
        if (
          store.profiles.length <= 1 ||
          Object.keys(vault.keys).length ||
          vault.app ||
          Object.keys(vault.social ?? {}).length ||
          vault.meta ||
          vault.recovery?.length ||
          vault.interactions?.length ||
          vault.monitor ||
          vault.syncing ||
          vault.posts?.length
        )
          return fail(
            "Yalnızca boş ek hesapları silebilirsiniz. Önce bağlantıları kaldırın.",
          );
        store.profiles = store.profiles.filter((p) => p.id !== profile);
        await write();
        return json(overview(store, store.profiles[0]));
      case "selectProfile":
        return json(overview(store, vault));
      case "resume":
        return json({ ...overview(store, vault), active: true, generation });
      case "unlock":
        return opened(overview(store, vault));
      case "create":
        break;
      case "save":
      case "models": {
        if (!service) return fail("Servis seçin.");
        if (action === "save" && vault.keys[service])
          return fail(
            "Bu hesapta zaten bir anahtar var. Başka hesap ekleyin.",
            409,
          );
        const credentials = action === "save" ? key : vault.keys[service];
        const payload = input.safeParse({
          service,
          key: credentials,
          action: "models",
        });
        if (!payload.success)
          return fail("Anahtar, model veya mesaj geçersiz.", 422);
        const result = await connect(
          payload.data,
          fetch,
          55000,
          action === "models",
        );
        if (action !== "save" || result.error) return json(result);
        // Retry only this additive change, never the external request or stale store.
        for (let attempt = 0; attempt < 3; attempt++) {
          const target = store.profiles.find((p) => p.id === profile);
          if (!target)
            return fail("Seçili hesap kaldırıldı. Başka bir hesap seçin.", 409);
          if (target.keys[service] && target.keys[service] !== credentials)
            return fail(
              "Bu profilde farklı bir anahtar kayıtlı. Başka bir profil seçin.",
              409,
            );
          if (!target.keys[service]) {
            target.keys[service] = credentials!;
            try {
              await write();
            } catch (error) {
              if (!conflict(error) || attempt === 2) throw error;
              const fresh = await read();
              if (!fresh) throw error;
              item = fresh;
              store = await decode(
                fresh.file,
                runtimeId,
                fresh.encrypted,
                password,
              );
              continue;
            }
          }
          return json({ models: result.models, ...overview(store, target) });
        }
        return fail("Anahtar kaydedilemedi.", 409);
      }
      case "remove":
        if (!service) return fail("Servis seçin.");
        delete vault.keys[service];
        if (vault.usage?.[service]) delete vault.usage[service].balance;
        delete vault.rules?.[service];
        break;
      case "configure":
        if (!appId || !secret) return fail("Meta uygulama bilgileri gerekli.");
        if (vault.meta) return fail("Önce mevcut Meta bağlantısını kesin.");
        vault.app = { id: appId, secret };
        delete vault.pending;
        break;
      case "start": {
        if (!vault.app) return fail("Meta uygulaması gerekli.");
        const nonce = randomBytes(32).toString("hex");
        vault.pending = {
          messages: parsed.data.engage,
          comments: parsed.data.comments,
          publishing: parsed.data.publishing,
          state: nonce,
          expires: Date.now() + 600000,
        };
        await write();
        return json({
          url: loginUrl(
            vault.app.id,
            nonce,
            redirect,
            parsed.data.publishing,
            parsed.data.comments,
            parsed.data.engage,
          ),
          state: nonce,
        });
      }
      case "finish":
        if (!state || !code || !vault.app || !validState(vault, state))
          return fail("Yetkilendirme geçersiz veya süresi doldu.", 409);
        try {
          vault.meta = {
            ...(await exchange(vault.app, code, fetch, redirect)),
            messages: vault.pending?.messages,
            comments: vault.pending?.comments,
            publishing: vault.pending?.publishing,
          };
        } catch {
          return fail(
            "Meta bağlantısı kurulamadı. Uygulama bilgilerini, izinleri ve seçili Facebook Sayfasını kontrol edin.",
            502,
          );
        }
        delete vault.pending;
        break;
      case "refresh":
        if (!vault.meta || vault.meta.expires <= Date.now())
          return fail("Meta hesabını tekrar bağlayın.");
        try {
          const fresh = await pages(vault.meta.token);
          if (!fresh.length) throw Error("No pages");
          vault.meta.pages = fresh;
          vault.meta.checked = Date.now();
          delete vault.meta.failed;
        } catch {
          return fail(
            "İzinleri kontrol edip Meta hesabını yeniden bağlayın.",
            502,
          );
        }
        break;
      case "disconnect":
        delete vault.meta;
        vault.interactions = vault.interactions?.filter(
          (i) => !["facebook", "instagram"].includes(i.source),
        );
        delete vault.pending;
        delete vault.app;
        break;
    }
    await write();
    if (action === "create") return opened(overview(store, vault));
    return json(overview(store, vault));
  } catch (e) {
    if (action === "socialPost")
      return fail(
        "İşlem doğrulanamadı. Tekrar göndermeden önce platformu ve arşivi kontrol edin.",
        409,
      );
    if (conflict(e))
      return fail(
        action === "save"
          ? "Yeni sürüm doğrulanamadı. Bağlantı durumunu kontrol edin."
          : "Kayıt güncellenemedi. İşlemi tekrar deneyin.",
        409,
      );
    return fail("Depoya veya sağlayıcıya erişilemedi.", 503);
  }
}
