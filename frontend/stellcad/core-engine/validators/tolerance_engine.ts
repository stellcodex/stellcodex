export const profiles = {
  Rijit: [0.06, 0.08, "Sıkı yakalama"],
  Sert: [0.15, 0.3, "Nominal çap · çarpılmayı raporla"],
  Esnek: [0.35, 1, "Yalnız eksen ve delik · NURBS koru"],
} as const;
export type Material = keyof typeof profiles;
export function budget(material: Material, shrink: number, flex: number) {
  if (![shrink, flex].every((v) => Number.isFinite(v) && v >= 0))
    throw Error("Geçersiz sapma");
  const [min, max, policy] = profiles[material];
  const mm = Math.round((0.05 + shrink + flex) * 1e9) / 1e9;
  return { mm, policy, inRange: mm >= min && mm <= max };
}
export function report(measured: number, target: number) {
  return (
    "Ölçülen Ø" + measured.toFixed(2) + " mm → Ø" + target.toFixed(2) + " mm"
  );
}
