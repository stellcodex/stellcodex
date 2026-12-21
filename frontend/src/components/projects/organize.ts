type Row = {
  id: string;
  name: string;
  parent: string;
  kind: string;
  trashed?: boolean;
};
const key = (s: string) => s.normalize("NFC").toLowerCase();
export function planFiles(
  rows: Row[],
  items: Row[],
  prefix: string,
  organize: boolean,
  start: number,
) {
  const occupied = new Map<string, string[]>();
  for (const f of items)
    if (!f.trashed) {
      const k = f.parent + "/" + key(f.name);
      occupied.set(k, [...(occupied.get(k) || []), f.id]);
    }
  const planned = new Set<string>();
  return rows.map((f, i) => {
    const dot = f.name.lastIndexOf(".");
    const suffix = dot > 0 ? f.name.slice(dot) : "";
    const ext = suffix.slice(1).toUpperCase();
    const folder = /^[A-Z0-9_-]{1,20}$/.test(ext) ? ext : "Diğer";
    const name = organize
      ? f.name
      : prefix.trim() + "-" + String(start + i).padStart(3, "0") + suffix;
    const targets = occupied.get(f.parent + "/" + key(folder)) || [];
    const target = targets[0];
    const dest = organize ? target || f.parent + "/new/" + folder : f.parent;
    const k = dest + "/" + key(name);
    const conflict =
      planned.has(k) || occupied.get(k)?.some((id) => id !== f.id);
    planned.add(k);
    const error =
      organize &&
      (targets.length > 1 ||
        (target && !items.some((x) => x.id === target && x.kind === "folder")))
        ? "Hedef klasör belirsiz"
        : !organize &&
            (!prefix.trim() ||
              !Number.isSafeInteger(start) ||
              start < 1 ||
              start > 999999 ||
              name.length > 200 ||
              /[\\/:*?"<>|]/.test(name))
          ? "Ad veya sıra numarası geçersiz"
          : conflict
            ? "Ad çakışması"
            : "";
    return { f, folder, target, name, error };
  });
}
