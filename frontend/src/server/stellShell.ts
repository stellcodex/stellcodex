import { createHash } from "node:crypto";
import { z } from "zod";

export const shellTTL = 275000;
export const root = "/vercel/sandbox/workspace";
export const shellInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }).strict(),
  ...(["stop", "list"] as const).map((action) =>
    z
      .object({
        action: z.literal(action),
        session: z.string().regex(/^[a-f0-9]{48}$/),
      })
      .strict(),
  ),
  z
    .object({
      action: z.literal("run"),
      session: z.string().regex(/^[a-f0-9]{48}$/),
      command: z
        .string()
        .trim()
        .min(1)
        .max(8192)
        .refine((v) => !v.includes("\0")),
    })
    .strict(),
  z
    .object({
      action: z.literal("upload"),
      session: z.string().regex(/^[a-f0-9]{48}$/),
      name: z
        .string()
        .min(1)
        .max(180)
        .regex(/^[^/\\\x00-\x1f]+$/)
        .refine((n) => n !== "." && n !== ".."),
      data: z
        .string()
        .max(4000000)
        .regex(/^[A-Za-z0-9+/]*={0,2}$/),
    })
    .strict(),
  z
    .object({
      action: z.literal("download"),
      session: z.string().regex(/^[a-f0-9]{48}$/),
      name: z
        .string()
        .min(1)
        .max(1024)
        .refine(
          (n) =>
            !/[\\\x00-\x1f]/.test(n) &&
            n.split("/").every((part) => part && part !== "." && part !== ".."),
        ),
    })
    .strict(),
]);
export function machine(owner: string, session: string) {
  return (
    "stell-" +
    createHash("sha256")
      .update(JSON.stringify([owner, session]))
      .digest("hex")
      .slice(0, 40)
  );
}
export const runScript = `cd /vercel/sandbox/workspace || exit 1
if [[ -s /tmp/stell-cwd ]]; then cd -- "$(cat /tmp/stell-cwd)" 2>/dev/null || true; fi
bash -c "$1" stell </dev/null 2>&1 | { head -c 65536; cat >/dev/null; }
exit "\${PIPESTATUS[0]}"`;
