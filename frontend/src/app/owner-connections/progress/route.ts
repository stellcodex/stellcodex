import { storage } from "@/server/projectStorage";
import { studioOwner } from "@/lib/server/studioOwner";
import { createHash } from "node:crypto";
import { schema, change, envelope } from "@/lib/admin/projectBoard";

const headers = { "Cache-Control": "private, no-store" };
const failure = (status: number, stage = "request") =>
  new Response(null, {
    status,
    headers: { ...headers, "X-Panel-Stage": stage },
  });

// During the web migration, only the production site may relay to the
// owner-checked AWS route. Never forward arbitrary headers or redirects.
async function relay(req: Request, input: string, cookie: string) {
  const origin = new URL(req.url).origin;
  if (
    !["https://www.stellcodex.com", "https://stellcodex.com"].includes(
      origin,
    ) ||
    req.headers.get("origin") !== origin
  )
    return failure(403, "origin");
  const res = await fetch("https://13.62.18.174/stell-owner/progress", {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(26000),
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      Cookie: cookie,
    },
    body: input,
  });
  if (!res.ok)
    return failure(
      [400, 403, 409, 413, 422, 429].includes(res.status) ? res.status : 503,
      "aws",
    );
  const data = await res.json();
  if (
    typeof data.revision !== "string" ||
    !/^([a-f0-9]{32})?$/.test(data.revision)
  )
    return failure(503);
  return Response.json(
    { board: schema.parse(data.board), revision: data.revision },
    { headers },
  );
}
export async function POST(req: Request) {
  try {
    const remote =
      !process.env.STELL_PROGRESS_API_ORIGIN &&
      !process.env.STELL_PROGRESS_SERVICE_TOKEN;
    // Match the API cookie parser when a domain and a host cookie overlap.
    // Authenticate the exact cookie that is sent upstream.
    const cookie = (req.headers.get("cookie") || "")
      .split(";")
      .map((c) => c.trim())
      .filter((c) => c.startsWith("stellcodex_session="))
      .pop();
    if (remote && !cookie) return failure(403, "session");
    const authHeaders = new Headers(req.headers);
    if (remote && cookie) authHeaders.set("cookie", cookie);
    const owner = await studioOwner(
      remote
        ? new Request(req.url, { method: "POST", headers: authHeaders })
        : req,
    );
    if (!owner) return failure(403, "owner");
    const key = createHash("sha256").update(owner).digest("hex");
    const input = await req.text();
    if (Buffer.byteLength(input) > 12000) return failure(413);
    let data;
    try {
      data = JSON.parse(input);
    } catch {
      return failure(400);
    }
    const parsed = envelope.safeParse(data);
    if (
      !parsed.success &&
      !(data?.read === true && Object.keys(data).length === 1)
    )
      return failure(422);
    if (remote && cookie) return await relay(req, input, cookie);
    const current = await storage(key, { read: true });
    if (!current) return failure(409);
    if (!parsed.success) return Response.json(current, { headers });
    if (parsed.data.revision !== current.revision) return failure(409);
    let board;
    try {
      board = schema.parse(change(current.board, parsed.data));
    } catch {
      return failure(422);
    }
    if (Buffer.byteLength(JSON.stringify(board)) > 2000000) return failure(413);
    const saved = await storage(key, { board, revision: current.revision });
    if (!saved) return failure(409);
    if (!saved.revision || saved.revision === current.revision)
      return failure(503);
    return Response.json(saved, { headers });
  } catch {
    return failure(503);
  }
}
