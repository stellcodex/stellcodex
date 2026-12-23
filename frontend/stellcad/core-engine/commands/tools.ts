import type { Command } from "./index";
export function positive(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0)
    throw Error("Ölçü pozitif olmalı");
  return value;
}
export function tool(c: Command, min: number[], max: number[]) {
  if (c.operation !== "Hole" && c.operation !== "Boolean")
    throw Error("Desteklenmeyen işlem");
  const mode = c.operation === "Hole" ? "cut" : c.params.mode;
  if (mode !== "cut" && mode !== "union" && mode !== "intersection")
    throw Error("Boolean türü geçersiz");
  const r = positive(c.params.diameter) / 2;
  const x = Number(c.params.x ?? (min[0] + max[0]) / 2),
    y = Number(c.params.y ?? (min[1] + max[1]) / 2);
  if (!Number.isFinite(x + y)) throw Error("Eksen geçersiz");
  return { x, y, z: min[2] - 1, h: max[2] - min[2] + 2, r, mode };
}
