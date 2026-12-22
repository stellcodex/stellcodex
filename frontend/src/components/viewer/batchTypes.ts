export const raster = ["png", "jpg", "jpeg", "gif", "webp", "bmp"];
export const office = ["docx", "xlsx", "pptx", "odt", "ods", "odp"];
export const plain = ["txt", "md", "csv", "tsv", "log"];
export const extOf = (name: string) =>
  name.split(".").pop()?.toLowerCase() || "";
export function targets(name: string) {
  const ext = extOf(name);
  if (!name.includes(".") || /[\\/\u202a-\u202e\u2066-\u2069]/u.test(name))
    return [];
  return raster.includes(ext)
    ? ["pdf", "png", "jpeg", "webp", "gif"]
    : office.includes(ext) || plain.includes(ext)
      ? ["pdf", "txt"]
      : [];
}
export function entryName(name: string, index: number) {
  const clean = name
    .replace(/[\\/:*?"<>|\u202a-\u202e\u2066-\u2069]/gu, "_")
    .replace(/^\.+/, "_");
  return String(index + 1).padStart(3, "0") + "-" + clean;
}
export function validHeader(ext: string, b: Uint8Array) {
  const starts = (...nums: number[]) => nums.every((x, i) => b[i] === x);
  const word = (start: number, n: number) =>
    String.fromCharCode(...b.slice(start, start + n));
  if (office.includes(ext)) return starts(80, 75, 3, 4);
  if (plain.includes(ext)) return !b.includes(0) && !starts(77, 90);
  switch (ext) {
    case "jpg":
    case "jpeg":
      return starts(255, 216, 255);
    case "png":
      return starts(137, 80, 78, 71, 13, 10, 26, 10);
    case "bmp":
      return starts(66, 77);
    case "gif":
      return ["GIF87a", "GIF89a"].includes(word(0, 6));
    case "webp":
      return word(0, 4) === "RIFF" && word(8, 4) === "WEBP";
    default:
      return false;
  }
}
