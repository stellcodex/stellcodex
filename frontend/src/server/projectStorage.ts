import "server-only";
import { schema, initial } from "@/lib/admin/projectBoard";

export async function storage(owner: string, operation: object) {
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
