import { archive } from "@/lib/server/studioArchive";
import { studioOwner } from "@/lib/server/studioOwner";
export async function POST(req: Request) {
  if (!(await studioOwner(req))) return new Response(null, { status: 403 });
  try {
    const bytes = await archive((await req.json()).sha);
    return new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(bytes);
          c.close();
        },
      }),
      { headers: { "Content-Type": "application/zip" } },
    );
  } catch {
    return new Response(null, { status: 502 });
  }
}
