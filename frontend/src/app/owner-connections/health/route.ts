import { get } from "@vercel/blob";
import { ready } from "@/server/socialRuntime";
import { recentProbe } from "@/lib/admin/social";

// Public aggregate only. No identifiers, counts, private timestamps or queue mutations.
export const dynamic = "force-static";
export const revalidate = 900;
export async function GET() {
  let recent = false;
  try {
    if (ready()) {
      const blob = await get("social-health/v1/latest", {
        access: "private",
        useCache: false,
        abortSignal: AbortSignal.timeout(4000),
      });
      recent =
        !!blob?.stream &&
        recentProbe(Number(await new Response(blob.stream).text()));
    }
  } catch {
    /* Missing telemetry must never imply success. */
  }
  return Response.json({ dailyQueueProbe: recent ? "recent" : "unconfirmed" });
}
