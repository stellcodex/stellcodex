import { studioOwner } from "@/lib/server/studioOwner";
import { createHash } from "node:crypto";
import { schema, change, initial, envelope } from "@/lib/admin/projectBoard";

const headers = { "Cache-Control": "private, no-store" };
const failure = (status: number) => new Response(null, { status, headers });

async function storage(owner: string, operation: object) {
  const token = process.env.STELL_PROGRESS_SERVICE_TOKEN;
  const url = new URL(
    "/api/v1/project-progress",
    process.env.STELL_PROGRESS_API_ORIGIN,
  );
  if (
    !token ||
    token.length < 32 ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "backend", "stell-f1-backend-1"].includes(
          url.hostname,
        )
      ))
  )
    throw new Error("Panel servisi yapılandırılmadı");
  const res = await fetch(url, {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify({ owner, ...operation }),
  });
  if (res.status === 409) return null;
  if (!res.ok) throw new Error("Panel servisine erişilemedi");
  const data = await res.json();
  if (
    typeof data.revision !== "string" ||
    data.revision.length > 150 ||
    (data.board === null) !== (data.revision === "")
  )
    throw new Error("Geçersiz sürüm");
  return {
    revision: data.revision,
    board: data.board === null ? initial() : schema.parse(data.board),
  };
}

// During the web migration, only the production site may relay to the
// owner-checked AWS route. Never forward arbitrary headers or redirects.
async function relay(req: Request, input: string) {
  const origin = new URL(req.url).origin;
  if (
    !["https://www.stellcodex.com", "https://stellcodex.com"].includes(
      origin,
    ) ||
    req.headers.get("origin") !== origin
  )
    return failure(403);
  const cookies = (req.headers.get("cookie") || "")
    .split(";")
    .map((c) => c.trim())
    .filter((c) => c.startsWith("stellcodex_session="));
  if (cookies.length !== 1) return failure(403);
  const res = await fetch("https://13.62.18.174/stell-owner/progress", {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(26000),
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      Cookie: cookies[0],
    },
    body: input,
  });
  if (!res.ok)
    return failure(
      [400, 403, 409, 413, 422, 429].includes(res.status) ? res.status : 503,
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
    const owner = await studioOwner(req);
    if (!owner) return failure(403);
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
    if (
      !process.env.STELL_PROGRESS_API_ORIGIN &&
      !process.env.STELL_PROGRESS_SERVICE_TOKEN
    )
      return await relay(req, input);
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
