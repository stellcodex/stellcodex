import { get, list } from "@vercel/blob";
import { queue, registry } from "@/server/socialQueue";
import { authorizedCron } from "@/server/socialRuntime";
export const maxDuration = 60;
export async function GET(req: Request) {
  if (!authorizedCron(req))
    return new Response(null, { status: 401 });
  const mode = new URL(req.url).searchParams.get("probe");
  const now = Date.now();
  if (mode === "status") {
    const blob = await get("social-health/v1/latest", {
      access: "private",
      useCache: false,
    });
    return Response.json(
      {
        at: blob?.stream
          ? Number(await new Response(blob.stream).text())
          : null,
      },
      { headers: { "cache-control": "no-store" } },
    );
  }
  await queue("probe", now, "probe-" + now);
  let count = 0;
  if (mode !== "only") {
    let cursor: string | undefined;
    do {
      const page = await list({ prefix: registry, cursor });
      for (const b of page.blobs) {
        const id = b.pathname.slice(registry.length);
        if (!/^[a-f0-9]{64}$/.test(id)) continue;
        await queue(id, now, "daily-" + Math.floor(now / 86400000));
        count++;
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  }
  return Response.json({ accepted: true, now, count });
}
