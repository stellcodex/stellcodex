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
