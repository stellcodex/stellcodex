import { get, put, BlobPreconditionFailedError } from "@vercel/blob";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { ids } from "@/lib/admin/connections";
import { studioOwner } from "@/lib/server/studioOwner";
import { connect, input } from "@/server/ownerConnections";
import {
  type Vault,
  summary,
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
export async function POST(req: Request) {
  const owner = await studioOwner(req);
  if (!owner) return new Response(null, { status: 403 });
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
  const path = vaultPath(String(owner));
  try {
    const item = await get(path, { access: "private", useCache: false });
    if (action === "status") {
      await item?.stream?.cancel();
      return json({ exists: !!item });
    }
    if (!password) return fail("Kasa parolası gerekiyor.");
    if (action === "create" && item) return fail("Kasa zaten var.", 409);
    if (!item && action !== "create") return fail("Önce kasa oluşturun.", 404);
    let vault: Vault = { keys: {} };
    if (item) {
      try {
        vault = await unseal(
          path,
          password,
          await new Response(item.stream).text(),
        );
      } catch {
        return fail("Kasa açılamadı. Parolayı kontrol edin.", 403);
      }
    }
    const write = async () =>
      put(path, await seal(path, password, vault), {
        access: "private",
        addRandomSuffix: false,
        contentType: "text/plain",
        ...(item ? { ifMatch: item.blob.etag } : { allowOverwrite: false }),
      });
    switch (action) {
      case "unlock":
        return json(summary(vault));
      case "create":
        break;
      case "save":
      case "models":
      case "chat": {
        if (!service) return fail("Servis seçin.");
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
        return json({ models: result.models, ...summary(vault) });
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
        return json({ url: loginUrl(vault.app.id, nonce), state: nonce });
      }
      case "finish":
        if (!state || !code || !vault.app || !validState(vault, state))
          return fail("Yetkilendirme geçersiz veya süresi doldu.", 409);
        try {
          vault.meta = await exchange(vault.app, code);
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
    return json(summary(vault));
  } catch (e) {
    if (
      e instanceof BlobPreconditionFailedError ||
      /already exists/i.test(String(e))
    )
      return fail("Kasa başka bir sekmede değişti. Tekrar açın.", 409);
    return fail("Depoya veya sağlayıcıya erişilemedi.", 503);
  }
}
