import { run, type Input } from "./run";
self.onmessage = async ({ data }: { data: Input }) => {
  try {
    const result = await run(data);
    self.postMessage(
      { result },
      {
        transfer: [
          result.positions.buffer,
          result.indices.buffer,
          result.bytes.buffer,
          ...(result.topology ? [result.topology.points.buffer] : []),
        ],
      },
    );
  } catch {
    self.postMessage({
      error:
        "İşlem başarısız. Kapalı gövdeyi, dosya biçimini ve ölçüyü kontrol edin.",
    });
  }
};
