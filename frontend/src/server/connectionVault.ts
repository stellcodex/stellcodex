import {
  createHash,
  randomBytes,
  createCipheriv,
  createDecipheriv,
  scrypt,
} from "node:crypto";
import type { Service } from "../lib/admin/connections";

export type PageInfo = { id: string; name: string; instagram?: string };
export type Vault = {
  keys: Partial<Record<Service, string>>;
  app?: { id: string; secret: string };
  pending?: { state: string; expires: number };
  meta?: { token: string; expires: number; pages: PageInfo[] };
};
export function vaultPath(owner: string) {
  return (
    "owner-connections/v1/" +
    createHash("sha256").update(owner).digest("hex") +
    ".json"
  );
}
function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password,
      salt,
      32,
      { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 },
      (err, key) => (err ? reject(err) : resolve(key)),
    ),
  );
}
export async function seal(path: string, password: string, value: Vault) {
  const salt = randomBytes(16),
    iv = randomBytes(12);
  const cipher = createCipheriv(
    "aes-256-gcm",
    await derive(password, salt),
    iv,
  );
  cipher.setAAD(Buffer.from(path));
  const data = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([salt, iv, cipher.getAuthTag(), data]).toString(
    "base64",
  );
}
export async function unseal(
  path: string,
  password: string,
  encoded: string,
): Promise<Vault> {
  const raw = Buffer.from(encoded, "base64");
  const cipher = createDecipheriv(
    "aes-256-gcm",
    await derive(password, raw.subarray(0, 16)),
    raw.subarray(16, 28),
  );
  cipher.setAAD(Buffer.from(path));
  cipher.setAuthTag(raw.subarray(28, 44));
  return JSON.parse(
    Buffer.concat([cipher.update(raw.subarray(44)), cipher.final()]).toString(
      "utf8",
    ),
  );
}
export function summary(v: Vault) {
  return {
    saved: Object.keys(v.keys),
    appId: v.app?.id,
    pages: v.meta?.pages,
    expires: v.meta?.expires,
  };
}
export function validState(v: Vault, state: string) {
  return (
    !!v.pending && v.pending.expires > Date.now() && v.pending.state === state
  );
}
