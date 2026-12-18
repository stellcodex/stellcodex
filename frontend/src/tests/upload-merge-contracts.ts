import assert from "node:assert/strict";
import { getFile, retryUploadProcessing, uploadFile, UploadProcessingError, type UploadProgressEvent } from "../lib/api/files";
import { shouldHandleSessionExpiry } from "../lib/api/fetch";

// Real API functions, deterministic fake XHR/fetch; no network, React or DB.
class MergeXHR {
  static current: MergeXHR;
  private progress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void;
  upload = { addEventListener: (_event: string, listener: (event: { lengthComputable: boolean; loaded: number; total: number }) => void) => {
    this.progress = listener;
  } };
  timeout = 0;
  status = 0;
  response: unknown;
  onload?: () => void;
  ontimeout?: () => void;
  onerror?: () => void;
  method = "";
  path = "";
  data?: FormData;

  constructor() { MergeXHR.current = this; }
  open(method: string, path: string) { this.method = method; this.path = path; }
  send(data: FormData) { this.data = data; }
  finishTransfer() { this.progress?.({ lengthComputable: true, loaded: 100, total: 100 }); }
  respond(status: number, response: unknown) {
    this.status = status;
    this.response = response;
    this.onload?.();
  }
}

export async function checkMergedUploadContracts() {
  const nativeXHR = globalThis.XMLHttpRequest;
  const nativeFetch = globalThis.fetch;
  globalThis.XMLHttpRequest = MergeXHR as unknown as typeof XMLHttpRequest;
  try {
    const events: UploadProgressEvent[] = [];
    const file = new File(["ISO-10303-21;"], "plate.step");
    const start = () => {
      events.length = 0;
      const pending = uploadFile(file, { projectId: "project-1", onProgress: (event) => events.push(event) });
      const xhr = MergeXHR.current;
      assert.equal(xhr.method, "POST");
      assert.ok(xhr.path.endsWith("/files/upload"));
      assert.equal(xhr.timeout, 60_000);
      assert.equal(xhr.data?.get("projectId"), "project-1");
      xhr.finishTransfer();
      assert.deepEqual(events, [{ progress: 99, transferred: true }]);
      return { xhr, pending };
    };

    const accepted = start();
    accepted.xhr.respond(200, { file_id: "scx_existing" });
    assert.deepEqual(await accepted.pending, { file_id: "scx_existing" });
    assert.deepEqual(events.at(-1), { progress: 100, fileId: "scx_existing" });

    const limit = start();
    limit.xhr.respond(413, {});
    await assert.rejects(limit.pending, /boyut sınırını aşıyor/);
    assert.equal(events.at(-1)?.progress, 99);

    const unavailable = start();
    unavailable.xhr.respond(503, { detail: "private backend failure" });
    await assert.rejects(unavailable.pending, /Yükleme hizmeti şu anda kullanılamıyor/);
    assert.equal(events.at(-1)?.fileId, undefined);

    const rules = start();
    rules.xhr.respond(503, { detail: "rule_configs is empty" });
    await assert.rejects(rules.pending, /CAD kuralları.*Dosya kaydedilmedi/);

    const saved = start();
    saved.xhr.respond(503, { detail: { code: "processing_unavailable", message: "Queue unavailable", file_id: "scx_existing" } });
    await assert.rejects(saved.pending, (error) => error instanceof UploadProcessingError && error.fileId === "scx_existing");
    assert.equal(events.at(-1)?.progress, 99);

    const timeout = start();
    timeout.xhr.ontimeout?.();
    await assert.rejects(timeout.pending, /60 saniyede yanıt vermedi/);
    const disconnected = start();
    disconnected.xhr.onerror?.();
    await assert.rejects(disconnected.pending, /bağlantısı kesildi/);

    const controller = new AbortController();
    globalThis.fetch = async (target, init) => {
      assert.ok(String(target).endsWith("/files/scx_existing"));
      assert.equal(init?.signal, controller.signal);
      return Response.json({ file_id: "scx_existing" });
    };
    assert.equal((await getFile("scx_existing", controller.signal)).file_id, "scx_existing");

    let retryCount = 0;
    globalThis.fetch = async (target, init) => {
      assert.ok(String(target).endsWith("/files/scx_existing/complete"));
      assert.equal(init?.method, "POST");
      assert.equal(init?.body, "{}");
      retryCount++;
      return Response.json({ file_id: retryCount === 1 ? "scx_existing" : "scx_other" });
    };
    assert.equal((await retryUploadProcessing("scx_existing")).file_id, "scx_existing");
    await assert.rejects(retryUploadProcessing("scx_existing"), /dosya kimliği doğrulanamadı/);
    assert.equal(retryCount, 2);

    // #54/#58: forbidden is not a loss of authentication.
    assert.equal(shouldHandleSessionExpiry("/admin/queues", 403), false);
    assert.equal(shouldHandleSessionExpiry("/files", 503), false);
    assert.equal(shouldHandleSessionExpiry("/files", 401), true);
  } finally {
    globalThis.XMLHttpRequest = nativeXHR;
    globalThis.fetch = nativeFetch;
  }
}
