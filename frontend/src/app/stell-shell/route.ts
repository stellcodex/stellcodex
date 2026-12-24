import { Sandbox } from "@vercel/sandbox";
import { randomBytes } from "node:crypto";
import { studioOwner } from "@/lib/server/studioOwner";
import {
  shellInput,
  machine,
  shellTTL,
  root,
  runScript,
} from "@/server/stellShell";
export const maxDuration = 300;
const fail = (error: string, status: number) =>
  Response.json({ error }, { status });
export async function POST(req: Request) {
  const owner = await studioOwner(req);
  if (!owner) return new Response(null, { status: 403 });
  const body = await req.text();
  if (Buffer.byteLength(body) > 4100000) return fail("Dosya çok büyük.", 413);
  const parsed = shellInput.safeParse(
    await Promise.resolve()
      .then(() => JSON.parse(body))
      .catch(() => null),
  );
  if (!parsed.success) return fail("Komut veya dosya geçersiz.", 422);
  const data = parsed.data;
  const session =
    data.action === "start" ? randomBytes(24).toString("hex") : data.session;
  const name = machine(String(owner), session);
  let vm: Sandbox | undefined;
  try {
    if (data.action === "start") {
      const expires = Date.now() + shellTTL;
      vm = await Sandbox.create({
        name,
        networkPolicy: "deny-all",
        persistent: false,
        timeout: shellTTL,
      });
      const init = await vm.runCommand("mkdir", ["-p", root]);
      if (init.exitCode !== 0) throw Error();
      return Response.json({ session, expires, cwd: root, files: [] });
    }
    vm = await Sandbox.get({ name });
    if (data.action === "stop") {
      await vm.stop();
      return Response.json({ stopped: true });
    }
    let output = "",
      code = 0;
    if (data.action === "run") {
      const run = await vm.runCommand("bash", [
        "-c",
        runScript,
        "stell",
        'trap "pwd -P > /tmp/stell-cwd" EXIT\n' + data.command,
      ]);
      output = await run.output();
      code = run.exitCode;
    }
    if (data.action === "upload") {
      const temp = "/tmp/stell-" + randomBytes(16).toString("hex");
      await vm.writeFiles([
        { path: temp, content: Buffer.from(data.data, "base64") },
      ]);
      const moved = await vm.runCommand("bash", [
        "-c",
        'mv -nT -- "$1" "$2" && test ! -e "$1" || { rm -f -- "$1"; exit 1; }',
        "stell",
        temp,
        root + "/" + data.name,
      ]);
      if (moved.exitCode)
        return fail(
          "Dosya mevcut veya yazılamadı. Başka bir ad kullanın.",
          409,
        );
    }
    if (data.action === "download") {
      const path = root + "/" + data.name;
      const safe = await vm.runCommand("bash", [
        "-c",
        'test -f "$1" && test "$(realpath -- "$1")" = "$1" && test "$(stat -c %s -- "$1")" -le 3000000',
        "stell",
        path,
      ]);
      if (safe.exitCode)
        return fail(
          "Yalnızca 3 MB altındaki normal dosyalar indirilebilir.",
          422,
        );
      const file = await vm.readFileToBuffer({ path });
      if (!file || file.length > 3000000) return fail("Dosya alınamadı.", 404);
      return Response.json({ data: file.toString("base64") });
    }
    const ls = await vm.runCommand("bash", [
      "-c",
      'head -c 1024 /tmp/stell-cwd 2>/dev/null || true; printf "\\0"; cd /vercel/sandbox/workspace && find . -type f -printf "%s\\t%P\\0" | head -c 65536',
    ]);
    const [dir, ...rows] = (await ls.output()).split("\0");
    const files = rows
      .slice(0, -1)
      .slice(0, 200)
      .map((line) => ({
        name: line.slice(line.indexOf("\t") + 1),
        size: Number(line.split("\t")[0]),
      }));
    return Response.json({ cwd: dir.trim() || root, output, code, files });
  } catch {
    if (data.action === "start") await vm?.stop().catch(() => {});
    return fail(
      "Linux makinesine erişilemedi. Oturum süresini kontrol edin.",
      503,
    );
  }
}
