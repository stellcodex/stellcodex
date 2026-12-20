import { buildAssembly } from "./stepAssembly";

function run<T>(
  url: string,
  bytes: ArrayBuffer,
  signal: AbortSignal,
  extension?: string,
) {
  return new Promise<T>((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(url);
    function stop() {
      clearTimeout(timer);
      worker.terminate();
      signal.removeEventListener("abort", fail);
    }
    function fail() {
      stop();
      reject(new Error("Conversion failed"));
    }
    const timer = setTimeout(fail, 240000);
    signal.addEventListener("abort", fail, { once: true });
    worker.onmessageerror = worker.onerror = fail;
    worker.onmessage = ({ data }) => {
      if (!data || data.error) return fail();
      stop();
      resolve(data);
    };
    worker.postMessage(extension ? { bytes, extension } : bytes, [bytes]);
  });
}

export async function solidFile(
  bytes: ArrayBuffer,
  extension: string,
  signal: AbortSignal,
) {
  const out = await run<{ bytes: ArrayBuffer; skipped: number }>(
    "/opensw/worker.js",
    bytes,
    signal,
    extension,
  );
  if (!out.bytes?.byteLength) throw Error();
  if (extension === "SLDASM") {
    const { parseMesh } = await import("./localMesh");
    return {
      ...(await parseMesh(out.bytes, "assembly.glb")),
      skipped: out.skipped,
    };
  }
  const { parts } = await run<{ parts: Parameters<typeof buildAssembly>[0] }>(
    "/assembly-worker.js",
    out.bytes,
    signal,
  );
  if (!parts?.length) throw Error();
  return { ...buildAssembly(parts), skipped: out.skipped };
}

export async function solidDrawing(bytes: ArrayBuffer, signal: AbortSignal) {
  const out = await run<{ bytes: ArrayBuffer; skipped: number }>(
    "/opensw/worker.js",
    bytes,
    signal,
    "SLDDRW",
  );
  const sheets: { name: string; active: boolean; svg: string }[] = JSON.parse(
    new TextDecoder().decode(out.bytes),
  );
  if (!sheets.length) throw Error();
  return { sheets, partial: !!out.skipped };
}
