type Entry = {
  id: string;
  kind: string;
  name: string;
  trashed?: boolean;
  size?: number;
};
export function cadFile(item: Entry) {
  return (
    item.kind === "file" &&
    !item.trashed &&
    /\.(stp|step|stl|3mf|glb|igs|iges)$/i.test(item.name)
  );
}

export async function readDriveFile(id: string, signal: AbortSignal) {
  const get = (path: string) =>
    fetch("/api/v1/" + path, {
      signal,
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
    });
  const listing = await get("drive");
  if (!listing.ok) throw Error("Diskim açılamadı. Oturumunuzu kontrol edin.");
  const { items }: { items: Entry[] } = await listing.json();
  const item = items.find((row) => row.id === id && cadFile(row));
  if (!item || !/^[\w-]+$/.test(id))
    throw Error("Diskim’de erişilebilir bir CAD dosyası bulunamadı.");
  const limit = 10 * 1024 * 1024;
  if ((item.size ?? 0) > limit) throw Error("Dosya sınırı 10 MiB");
  const response = await get("files/" + encodeURIComponent(id) + "/content");
  if (!response.ok || !response.body)
    throw Error(
      "Diskim dosyası okunamadı. Dosyanın hazır olduğundan emin olun.",
    );
  const reader = response.body.getReader();
  const chunks: ArrayBuffer[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel();
      throw Error("Dosya sınırı 10 MiB");
    }
    chunks.push(value.slice().buffer);
  }
  return new File(chunks, item.name);
}
