import { unzipSync } from "fflate";

export async function archive(sha: string) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw Error("Invalid commit");
  const r = await fetch(
    "https://codeload.github.com/stellcodex/stellcodex/zip/" + sha,
    {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(30000),
    },
  );
  if (!r.ok) throw Error("Archive unavailable");
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes.length > 32000000) throw Error("Archive too large");
  return bytes;
}
export function contents(bytes: Uint8Array) {
  let size = 0;
  const files = unzipSync(bytes, {
    filter(entry) {
      size += entry.originalSize;
      if (size > 100000000) throw Error("Uncompressed archive too large");
      return !entry.name.endsWith("/");
    },
  });
  const out = new Map<string, Buffer>();
  for (const [raw, data] of Object.entries(files)) {
    const path = raw.slice(raw.indexOf("/") + 1);
    if (
      !path.split("/").every((p) => p && p !== "." && p !== "..") ||
      /[\\\0]/.test(path)
    )
      throw Error("Invalid archive");
    out.set(path, Buffer.from(data));
  }
  return out;
}
