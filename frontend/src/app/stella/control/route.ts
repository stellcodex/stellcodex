import { fetchSessionState, resolveApiBase } from "@/lib/auth/session";
import { canOpenOwnerAdministration } from "@/lib/admin/owner-access";
import { answer } from "@/lib/stella";
import { policy, ready, save, send, history, append } from "@/server/stella";
const json = (x: unknown, status = 200) =>
  Response.json(x, {
    status,
    headers: { "Cache-Control": "private,no-store" },
  });
export async function POST(req: Request) {
  if (
    req.headers.get("origin") !== new URL(req.url).origin ||
    !req.headers.get("content-type")?.startsWith("application/json")
  )
    return json({}, 403);
  const session = await fetchSessionState(
    resolveApiBase("https://stellcodex.com"),
    req.headers.get("cookie"),
    AbortSignal.timeout(5000),
  );
  if (!session.authenticated || !session.user?.is_active) return json({}, 403);
  const owner = canOpenOwnerAdministration(
    session,
    process.env.STELLCODEX_PLATFORM_OWNER_EMAIL,
  );
  const raw = await req.text();
  if (raw.length > 8192) return json({}, 413);
  try {
    const b = JSON.parse(raw);
    if (!owner && !["chat", "mine"].includes(b.action)) return json({}, 403);
    if (b.action === "save") {
      await save(b.person, b.version);
      return json({ ok: true });
    }
    const s = await policy();
    if (b.action === "mine" || b.action === "chat") {
      const p = s.people.find(
        (v) => v.user === session.user!.id && v.rights.includes("web"),
      );
      if (!p) return json({}, 403);
      if (b.action === "chat") {
        if (
          typeof b.text !== "string" ||
          !b.text.trim() ||
          b.text.length > 1500
        )
          return json({}, 422);
        const reply = answer(p, "web", b.text);
        if (!reply || (await policy()).version !== s.version)
          return json({}, 403);
        await append(p, "Uygulama", b.text, reply);
      }
      return json({
        messages: (await history(p.id)).messages.filter(
          (v) => v.channel === "Uygulama",
        ),
        rights: p.rights.filter(
          (k) => !["web", "outbound", "whatsapp"].includes(k),
        ),
      });
    }
    if (b.action === "state") {
      const conversations = await Promise.all(
        s.people.map((p) => history(p.id)),
      );
      return json({
        ...s,
        ready: ready(),
        inviteReady: ready() && !!process.env.APPROVED_TR_TEMPLATE,
        messages: conversations
          .flatMap((c) => c.messages)
          .sort((a, b) => b.time - a.time)
          .slice(0, 100),
      });
    }
    if (b.action === "invite") {
      const p = s.people.find((v) => v.id === b.id);
      if (
        !p ||
        s.version !== b.version ||
        !p.rights.includes("outbound") ||
        !p.consent
      )
        return json({}, 403);
      await send(p, s.version);
      await append(p, "WhatsApp", "Davet", "Meta tarafından kabul edildi");
      return json({ ok: true });
    }
    return json({}, 400);
  } catch {
    return json({}, 409);
  }
}
