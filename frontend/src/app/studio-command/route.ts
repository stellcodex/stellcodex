import { Sandbox } from "@vercel/sandbox";
import { z } from "zod";
import { studioOwner } from "@/lib/server/studioOwner";
import { archive, contents } from "@/lib/server/studioArchive";
export const maxDuration = 300;
const schema = z.object({
  sha: z
    .string()
    .regex(/^([a-f0-9]{40})?$/)
    .optional(),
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
  if (!(await studioOwner(req))) return new Response(null, { status: 403 });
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
    const snapshot = parsed.data.sha
      ? contents(await archive(parsed.data.sha))
      : new Map<string, Buffer>();
    for (const [path, text] of Object.entries(parsed.data.files))
      snapshot.set(path, Buffer.from(text));
    vm = await Sandbox.create({
      networkPolicy: "deny-all",
      persistent: false,
      timeout: 275000,
    });
    const files = Array.from(snapshot, ([path, content]) => ({
      path: "workspace/" + path,
      content,
    }));
    await vm.runCommand("mkdir", ["-p", "workspace"]);
    for (let i = 0; i < files.length; i += 150)
      await vm.writeFiles(files.slice(i, i + 150));
    const result = await vm.runCommand("bash", [
      "-c",
      'cd workspace || exit 1; bash -c "$1" 2>&1 | { head -c 65536; cat >/dev/null; }; exit "${PIPESTATUS[0]}"',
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
