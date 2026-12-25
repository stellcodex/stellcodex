import {
  head,
  list,
  BlobNotFoundError,
  get,
  put,
  BlobPreconditionFailedError,
} from "@vercel/blob";
import { begin, finish, identity, networks } from "@/server/socialAccounts";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { ids } from "@/lib/admin/connections";
import { studioOwner } from "@/lib/server/studioOwner";
import { connect, input } from "@/server/ownerConnections";
import {
  type Store,
  addProfile,
  overview,
  vaultPath,
  seal,
  unseal,
  validState,
} from "@/server/connectionVault";
import { exchange, loginUrl, pages } from "@/server/metaConnections";
export const maxDuration = 60;
const schema = z
  .object({
    action: z.enum([
      "status",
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
    password: z.string().min(14).max(256).optional(),
    service: z.enum(ids).optional(),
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
  if (text.length > 120000) return fail("İstek çok büyük.", 413);
  const parsed = schema.safeParse(
    await Promise.resolve()
      .then(() => JSON.parse(text))
      .catch(() => null),
  );
  if (!parsed.success) return fail("Alanları kontrol edin.", 422);
  const {
    action,
    password,
    service,
    key,
    model,
    messages,
    appId,
    secret,
    state,
    code,
  } = parsed.data;
  const origin = new URL(req.url).origin;
  const redirect = origin + "/owner-connections/callback";
  if (
    ["start", "finish", "socialStart", "socialFinish"].includes(action) &&
    !["https://stellcodex.com", "https://www.stellcodex.com"].includes(origin)
  )
    return fail("Yetkilendirme için StellCodex alan adını kullanın.", 403);
  const original = vaultPath(String(owner));
  const prefix = original + ".versions/";
  const generation = parsed.data.generation;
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
      return json({ ...overview(fresh, fresh.profiles[0]), generation: id });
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
    let item;
    try {
      item = await bounded(10000, async (abortSignal) => {
        const blob = await get(path, {
          access: "private",
          useCache: false,
          abortSignal,
        });
        if (!blob) return null;
        if (!blob.stream) throw Error("Missing vault stream");
        const encrypted = await new Response(blob.stream).text();
        if (!encrypted) throw Error("Empty vault");
        return { encrypted, etag: blob.blob.etag };
      });
    } catch (error) {
      return unavailable("read", error);
    }
    if (action === "create" && item) return fail("Kasa zaten var.", 409);
    if (!item && action !== "create") return fail("Önce kasa oluşturun.", 404);
    let store: Store = { profiles: [] };
    if (item) {
      try {
        store = await unseal(path, password, item.encrypted);
      } catch {
        return fail("Kasa açılamadı. Parolayı kontrol edin.", 403);
      }
    }
    const write = async () => {
      if (item && !item.etag) throw Error("Missing vault revision");
      return put(path, await seal(path, password, store), {
        access: "private",
        addRandomSuffix: false,
        contentType: "text/plain",
        ...(item ? { ifMatch: item.etag } : { allowOverwrite: false }),
      });
    };
    const { profile, label, reuseApp } = parsed.data;
    if (action === "create") addProfile(store, "Ana hesap");
    const vault =
      action === "create" || action === "unlock"
        ? store.profiles[0]
        : store.profiles.find((p) => p.id === profile);
    if (!vault) return fail("Hesap bulunamadı. Kasayı yeniden açın.", 409);
    switch (action) {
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
            result = begin(network, redirect, store.apps?.[network]);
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
          if (vault.authorization?.network === network)
            delete vault.authorization;
        } else if (action === "socialCheck") {
          if (!current || current.expires <= Date.now())
            return fail("Hesabı tekrar bağlayın.");
          try {
            current.label = await identity(network, current.token);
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
            accounts[network] = await finish(
              pending,
              code,
              fetch,
              store.apps?.[network],
            );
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
          vault.meta
        )
          return fail(
            "Yalnızca boş ek hesapları silebilirsiniz. Önce bağlantıları kaldırın.",
          );
        store.profiles = store.profiles.filter((p) => p.id !== profile);
        await write();
        return json(overview(store, store.profiles[0]));
      case "selectProfile":
      case "unlock":
        return json(overview(store, vault));
      case "create":
        break;
      case "save":
      case "models":
      case "chat": {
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
          ...(action === "chat"
            ? { action, model, messages }
            : { action: "models" }),
        });
        if (!payload.success)
          return fail("Anahtar, model veya mesaj geçersiz.", 422);
        const result = await connect(payload.data);
        if (action !== "save" || result.error) return json(result);
        vault.keys[service] = credentials!;
        await write();
        return json({ models: result.models, ...overview(store, vault) });
      }
      case "remove":
        if (!service) return fail("Servis seçin.");
        delete vault.keys[service];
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
        vault.pending = { state: nonce, expires: Date.now() + 600000 };
        await write();
        return json({
          url: loginUrl(vault.app.id, nonce, redirect),
          state: nonce,
        });
      }
      case "finish":
        if (!state || !code || !vault.app || !validState(vault, state))
          return fail("Yetkilendirme geçersiz veya süresi doldu.", 409);
        try {
          vault.meta = await exchange(vault.app, code, fetch, redirect);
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
          vault.meta.pages = await pages(vault.meta.token);
        } catch {
          return fail(
            "İzinleri kontrol edip Meta hesabını yeniden bağlayın.",
            502,
          );
        }
        break;
      case "disconnect":
        delete vault.meta;
        delete vault.pending;
        delete vault.app;
        break;
    }
    await write();
    return json(overview(store, vault));
  } catch (e) {
    if (
      e instanceof BlobPreconditionFailedError ||
      /already exists/i.test(String(e))
    )
      return fail("Kasa başka bir sekmede değişti. Tekrar açın.", 409);
    return fail("Depoya veya sağlayıcıya erişilemedi.", 503);
  }
}
