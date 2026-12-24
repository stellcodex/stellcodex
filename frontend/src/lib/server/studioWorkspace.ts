import { get, put, BlobPreconditionFailedError } from "@vercel/blob";
import { studioOwner } from "@/lib/server/studioOwner";
import { createHash } from "node:crypto";
import { z } from "zod";

const workspace = z.object({
  name: z.string().max(512),
  sha: z.string().regex(/^([a-f0-9]{40})?$/),
  tree: z.array(z.string().max(512)).max(30000),
  docs: z.record(
    z.string().max(512),
    z.object({
      base: z.string().nullable(),
      text: z.string(),
      remote: z.boolean().optional(),
    }),
  ),
});
export function workspacePath(id: string | number, area: "main" | "test") {
  const prefix = area === "test" ? "studio-test/" : "studio/";
  return (
    prefix + createHash("sha256").update(String(id)).digest("hex") + ".json"
  );
}

export async function handleWorkspace(req: Request, area: "main" | "test") {
  const id = await studioOwner(req);
  if (!id) return new Response(null, { status: 403 });
  const path = workspacePath(id, area);
  const body = await req.json().catch(() => null);
  try {
    if (body?.action === "load") {
      const item = await get(path, { access: "private", useCache: false });
      if (!item) return Response.json({ version: null });
      return Response.json(
        {
          version: item.blob.etag,
          data: await new Response(item.stream).json(),
        },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }
    const parsed = workspace.safeParse(body?.data);
    if (
      body?.action !== "save" ||
      !parsed.success ||
      !(body.version === null || typeof body.version === "string")
    )
      return new Response(null, { status: 422 });
    const json = JSON.stringify(parsed.data);
    if (Buffer.byteLength(json) > 4000000)
      return new Response(null, { status: 413 });
    const result = await put(path, json, {
      access: "private",
      addRandomSuffix: false,
      contentType: "application/json",
      ...(body.version ? { ifMatch: body.version } : { allowOverwrite: false }),
    });
    return Response.json({ version: result.etag });
  } catch (e) {
    if (
      e instanceof BlobPreconditionFailedError ||
      /already exists/i.test(String(e))
    )
      return new Response(null, { status: 409 });
    return new Response(null, { status: 503 });
  }
}
