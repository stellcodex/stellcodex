export function labels(text: string) {
  return Array.from(
    new Set(
      text
        .split(",")
        .map((t) => t.trim().normalize("NFC"))
        .filter(Boolean),
    ),
  );
}
export async function fingerprint(bytes: ArrayBuffer) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}
export function matches(hashes: string[]) {
  const groups = new Map<string, number[]>();
  hashes.forEach((h, i) => {
    if (h) groups.set(h, [...(groups.get(h) || []), i]);
  });
  return [...groups.values()].filter((g) => g.length > 1);
}

/** Minimal runtime contract for the personal drive. Never interpret a failed API as an empty disk. */
type DriveEntry = {
  id: string;
  kind: "file" | "folder";
  name: string;
  parent: string;
  date: string;
  size?: number;
  model?: boolean;
  thumbnail?: boolean;
  trashed?: boolean;
  status?: string;
};
type DriveIndex = { used: number; quota: number; items: DriveEntry[] };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function nonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
function driveEntry(value: unknown): value is DriveEntry {
  return record(value)
    && typeof value.id === "string" && value.id.length > 0
    && (value.kind === "file" || value.kind === "folder")
    && typeof value.name === "string"
    && typeof value.parent === "string"
    && typeof value.date === "string"
    && (value.size === undefined || nonNegative(value.size))
    && (value.status === undefined || typeof value.status === "string")
    && ["model", "thumbnail", "trashed"].every(key => value[key] === undefined || typeof value[key] === "boolean");
}
export function readDriveIndex(value: unknown): DriveIndex {
  if (!record(value) || !nonNegative(value.used) || !nonNegative(value.quota)
    || value.quota === 0 || !Array.isArray(value.items) || !value.items.every(driveEntry)) {
    throw new Error("Invalid drive index");
  }
  return { used: value.used, quota: value.quota, items: value.items };
}

export function canUploadTo(index: DriveIndex | undefined, target: string): boolean {
  return !!index && (target === "default" || index.items.some(item =>
    item.id === target && item.kind === "folder" && !item.trashed
  ));
}

/** Only remove inputs whose upload returned a confirmed file_id. */
export function unconfirmedFiles<T>(files: readonly T[], saved: readonly (string | undefined)[]): T[] {
  return files.filter((_, i) => !saved[i]);
}
