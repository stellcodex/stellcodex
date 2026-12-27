import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { get, put, del } from "@vercel/blob";
const name = "__Secure-stell-device";
const lifetime = 30 * 86400;
export function device(req: Request) {
  return req.headers
    .get("cookie")
    ?.split(";")
    .map((s) => s.trim())
    .find((s) => /^__Secure-stell-device=[a-f0-9]{64}$/.test(s))
    ?.split("=")[1];
}
function path(owner: string, key: string) {
  return (
    "owner-devices/" +
    createHash("sha256")
      .update(JSON.stringify([owner, key]))
      .digest("hex") +
    ".bin"
  );
}
function cookie(res: Response, key = "") {
  res.headers.set(
    "Set-Cookie",
    name +
      "=" +
      key +
      "; Secure; HttpOnly; SameSite=Strict; Path=/owner-connections/vault; Max-Age=" +
      (key ? lifetime : 0),
  );
  return res;
}
export async function forget(res: Response, owner: string, key?: string) {
  if (key) await del(path(owner, key)).catch(() => {});
  return cookie(res);
}
export async function remember(
  res: Response,
  owner: string,
  password: string,
  generation = "",
  old?: string,
) {
  const key = randomBytes(32),
    iv = randomBytes(12),
    id = key.toString("hex"),
    file = path(owner, id);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(file));
  const body = Buffer.concat([
    iv,
    cipher.update(
      JSON.stringify({
        password,
        generation,
        expires: Date.now() + lifetime * 1000,
      }),
    ),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  await put(file, body, {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: false,
    contentType: "application/octet-stream",
  });
  if (old) await del(path(owner, old)).catch(() => {});
  return cookie(res, id);
}
export async function restore(
  owner: string,
  key: string,
  abortSignal: AbortSignal,
) {
  const file = path(owner, key);
  const blob = await get(file, {
    access: "private",
    useCache: false,
    abortSignal,
  });
  if (!blob?.stream) return;
  const body = Buffer.from(await new Response(blob.stream).arrayBuffer());
  const cipher = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(key, "hex"),
    body.subarray(0, 12),
  );
  cipher.setAAD(Buffer.from(file));
  cipher.setAuthTag(body.subarray(-16));
  const session = JSON.parse(
    Buffer.concat([
      cipher.update(body.subarray(12, -16)),
      cipher.final(),
    ]).toString(),
  ) as { password: string; generation: string; expires: number };
  if (session.expires > Date.now()) return session;
}
