export async function prepareStep(file: File): Promise<Blob> {
  if (file.size > 128 * 1024 * 1024) throw new Error("STEP dosyası en fazla 128 MiB olabilir.");
  const bytes = await file.arrayBuffer();
  const worker = new Worker("/step-worker.js");
  const timeout = setTimeout(() => worker.dispatchEvent(new Event("error")), 360_000);
  try {
    return await new Promise<Blob>((resolve, reject) => {
      worker.onerror = () => reject(new Error("STEP dönüştürücü çalıştırılamadı veya süre doldu."));
      worker.onmessage = ({ data }) => {
        if (data.error) reject(new Error(data.error));
        else resolve(new Blob([data.buffer], { type: "model/stl" }));
      };
      worker.postMessage({bytes, name:file.name}, [bytes]);
    });
  } finally {
    clearTimeout(timeout);
    worker.terminate();
  }
}
