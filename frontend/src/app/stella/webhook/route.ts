import { policy, ready, send, signed, claim, append } from "@/server/stella";
import { answer } from "@/lib/stella";
export const dynamic = "force-dynamic";
export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  if (
    !ready() ||
    q.get("hub.mode") !== "subscribe" ||
    q.get("hub.verify_token") !== process.env.WEBHOOK_VERIFY_TOKEN
  )
    return new Response(null, { status: 403 });
  return new Response(q.get("hub.challenge"), {
    headers: { "Cache-Control": "no-store", "Content-Type": "text/plain" },
  });
}
export async function POST(req: Request) {
  if (!ready()) return new Response(null, { status: 503 });
  const raw = new Uint8Array(await req.arrayBuffer());
  if (
    raw.length > 1048576 ||
    !signed(raw, req.headers.get("x-hub-signature-256") || "")
  )
    return new Response(null, { status: 403 });
  try {
    const data = JSON.parse(new TextDecoder().decode(raw));
    if (data.object !== "whatsapp_business_account")
      return new Response(null, { status: 400 });
    for (const entry of data.entry ?? [])
      for (const change of entry.changes ?? []) {
        const v = change.value;
        if (
          change.field !== "messages" ||
          v.metadata?.phone_number_id !== process.env.PHONE_NUMBER_ID
        )
          continue;
        for (const m of v.messages ?? []) {
          if (
            m.type !== "text" ||
            !m.id ||
            typeof m.text?.body !== "string" ||
            !m.from
          )
            continue;
          const s = await policy();
          const p = s.people.find((x) => x.phone === m.from);
          if (!p) continue;
          const reply = answer(p, "whatsapp", m.text.body);
          if (!reply || !(await claim(m.id))) continue;
          try {
            await send(p, s.version, reply);
          } catch {
            await append(p, "WhatsApp", m.text.body, "Gönderim doğrulanamadı");
            continue;
          }
          await append(p, "WhatsApp", m.text.body, reply);
        }
      }
    return Response.json({ ok: true });
  } catch {
    return new Response(null, { status: 503 });
  }
}
