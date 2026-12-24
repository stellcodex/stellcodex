import { Sandbox } from "@vercel/sandbox";
import { z } from "zod";
import { fetchSessionState, resolveApiBase } from "@/lib/auth/session";
import { canOpenOwnerAdministration } from "@/lib/admin/owner-access";
export const maxDuration = 60;
const schema = z.object({
  command: z.string().trim().min(1).max(4096),
  files: z
    .record(
      z
        .string()
        .min(1)
        .max(512)
        .refine(
          (p) =>
            !/[\\\0\r\n]/.test(p) &&
            p.split("/").every((s) => s && s !== "." && s !== ".."),
        ),
      z.string().max(500000),
    )
    .refine((f) => Object.keys(f).length <= 100),
});
export async function POST(req: Request) {
  const origin = new URL(req.url).origin;
  if (
    req.headers.get("origin") !== origin ||
    !req.headers.get("content-type")?.startsWith("application/json")
  )
    return new Response(null, { status: 403 });
  const session = await fetchSessionState(
    resolveApiBase("https://stellcodex.com"),
    req.headers.get("cookie"),
  );
  if (
    !canOpenOwnerAdministration(
      session,
      process.env.STELLCODEX_PLATFORM_OWNER_EMAIL,
    )
  )
    return new Response(null, { status: 403 });
  const body = await req.text();
  if (Buffer.byteLength(body) > 4000000)
    return new Response(null, { status: 413 });
  const parsed = schema.safeParse(
    await Promise.resolve()
      .then(() => JSON.parse(body))
      .catch(() => null),
  );
  if (!parsed.success) return new Response(null, { status: 422 });
  let vm: Sandbox | undefined;
  try {
    vm = await Sandbox.create({
      networkPolicy: "deny-all",
      persistent: false,
      timeout: 35000,
    });
    const files = Object.entries(parsed.data.files).map(([path, text]) => ({
      path: "workspace/" + path,
      content: Buffer.from(text),
    }));
    await vm.runCommand("mkdir", ["-p", "workspace"]);
    if (files.length) await vm.writeFiles(files);
    const result = await vm.runCommand("bash", [
      "-c",
      'cd workspace || exit 1; timeout -k 1 15 bash -c "$1" 2>&1 | head -c 65536; exit "${PIPESTATUS[0]}"',
      "studio",
      parsed.data.command,
    ]);
    return Response.json({
      output: await result.output(),
      code: result.exitCode,
    });
  } catch {
    return new Response(null, { status: 503 });
  } finally {
    await vm?.stop().catch(() => undefined);
  }
}
