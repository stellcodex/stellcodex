import { studioOwner } from "@/lib/server/studioOwner";
import { input, connect } from "@/server/ownerConnections";
export const maxDuration = 60;
export async function POST(req: Request) {
  if (!(await studioOwner(req))) return new Response(null, { status: 403 });
  const text = await req.text();
  if (text.length > 120000) return new Response(null, { status: 413 });
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  const parsed = input.safeParse(body);
  if (!parsed.success) return new Response(null, { status: 422 });
  try {
    const data = await connect(parsed.data);
    return Response.json(data, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return Response.json(
      { error: "Sağlayıcı yanıt vermedi. Bağlantıyı kontrol edin." },
      { status: 502 },
    );
  }
}
