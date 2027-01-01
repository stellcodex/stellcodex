import { studioOwner } from "@/lib/server/studioOwner";
import { createHash } from "node:crypto";
import { get, put, BlobPreconditionFailedError } from "@vercel/blob";
import { schema, change, initial, envelope } from "@/lib/admin/projectBoard";

export async function POST(req: Request) {
  const owner = await studioOwner(req);
  if (!owner) return new Response(null, { status: 403 });
  const key =
    "project-progress/v1/" +
    createHash("sha256").update(owner).digest("hex") +
    ".json";
  const input = await req.text();
  if (input.length > 12000) return new Response(null, { status: 413 });
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const data = JSON.parse(input);
    const parsed = envelope.safeParse(data);
    if (!parsed.success && data?.read !== true)
      return new Response(null, { status: 422 });
    const blob = await get(key, { access: "private", useCache: false });
    const board =
      blob === null
        ? initial()
        : schema.parse(await new Response(blob.stream).json());
    const revision = blob?.blob.etag ?? "";
    if (!parsed.success) return Response.json({ board, revision }, { headers });
    if (parsed.data.revision !== revision)
      return new Response(null, { status: 409 });
    let next;
    try {
      next = change(board, parsed.data);
    } catch {
      return new Response(null, { status: 422 });
    }
    const json = JSON.stringify(next);
    if (Buffer.byteLength(json) > 2000000)
      return new Response(null, { status: 413 });
    const saved = await put(key, json, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: !!revision,
      ...(revision ? { ifMatch: revision } : {}),
      contentType: "application/json",
    });
    return Response.json({ board: next, revision: saved.etag }, { headers });
  } catch (e) {
    return new Response(null, {
      status:
        e instanceof BlobPreconditionFailedError
          ? 409
          : e instanceof SyntaxError
            ? 400
            : 503,
    });
  }
}
