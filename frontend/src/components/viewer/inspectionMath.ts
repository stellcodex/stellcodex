// Read-only geometry inspection. Coordinates are in the loaded scene's units.
export type Axis = "x" | "y" | "z";
export type Vec = readonly [number, number, number];
export type Bounds = { min: Vec; max: Vec };
export type Segment = readonly [Vec, Vec];
export type Unit = "native" | "mm" | "cm" | "m" | "inch";
export type Section = { axis: Axis; percent: number; reversed: boolean };
const axes: Record<Axis, number> = { x: 0, y: 1, z: 2 };
export const units: Record<Unit, { factor: number; label: string }> = {
  native: { factor: 1, label: "model birimi" },
  mm: { factor: 1, label: "mm" },
  cm: { factor: 10, label: "mm" },
  m: { factor: 1000, label: "mm" },
  inch: { factor: 25.4, label: "mm" },
};
export function defaultUnit(name: string, direct: boolean): Unit {
  if (!direct) return "native"; // Converted previews may use a different scale.
  if (/\.(step|stp|sldprt)$/i.test(name)) return "mm"; // OCCT worker requests millimetres.
  if (/\.(glb|gltf)$/i.test(name)) return "m"; // Native glTF coordinates are metres.
  return "native";
}
export function numberLabel(value: number) {
  return value !== 0 && (Math.abs(value) < 0.001 || Math.abs(value) >= 1e7)
    ? value.toPrecision(5)
    : new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3, useGrouping: false }).format(value);
}
export function lengthLabel(value: number, unit: Unit) {
  return numberLabel(value * units[unit].factor) + " " + units[unit].label;
}
export function validBounds(b: Bounds) {
  return b.min.every((v, i) => Number.isFinite(v) && Number.isFinite(b.max[i]) && b.max[i] >= v);
}
export function sectionPlane(b: Bounds, s: Section): { normal: Vec; constant: number; at: number } {
  if (!validBounds(b)) throw new Error("Geometri sınırları geçersiz.");
  const index = axes[s.axis];
  const p = Math.max(0, Math.min(100, Number.isFinite(s.percent) ? s.percent : 50)) / 100;
  const at = b.min[index] + (b.max[index] - b.min[index]) * p;
  const sign = s.reversed ? -1 : 1;
  const normal: [number, number, number] = [0, 0, 0];
  normal[index] = sign;
  return { normal, constant: -sign * at, at };
}
export function visiblePoint(p: Vec, plane: { normal: Vec; constant: number } | null) {
  return plane === null || p.reduce((sum, v, i) => sum + v * plane.normal[i], plane.constant) >= 0;
}
const escape = (s: string) => s.replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&apos;" }[c]!));
const coord = (n: number) => Number(n.toFixed(2));
export type DrawingSheetMeta = {
  sourceName: string;
  occurrenceId: string;
  confirmed: boolean;
  sourceBasis: string;
};
export function canMakeSupplierSheet(unit: Unit, confirmed: boolean) {
  return unit !== "native" && confirmed;
}
export function unitBasis(name: string, direct: boolean, unit: Unit) {
  const declared = defaultUnit(name, direct);
  if (direct && declared === unit && unit === "mm" && /\.(step|stp|sldprt)$/i.test(name)) return "OCCT STEP geometri aktarımı: 1 birim = 1 mm";
  if (direct && declared === unit && unit === "m") return "glTF metre birimi: 1 birim = 1000 mm";
  return "Kullanıcının seçtiği dönüşüm: 1 birim = "+lengthLabel(1,unit);
}
export const SHEET_PIXELS = { width: 3508, height: 2480 };
export const A4_LANDSCAPE_POINTS = { width: 841.89, height: 595.28 };
export function drawingSvg(title: string, bounds: Bounds, edges: Segment[], unit: Unit, silhouettes: Segment[][] = [], meta?: DrawingSheetMeta) {
  if (meta && !canMakeSupplierSheet(unit,meta.confirmed)) throw new Error("Üretici paftası için model birimini doğrulayın.");
  if (!validBounds(bounds) || (!edges.length && !silhouettes.some(s => s.length))) throw new Error("Ölçülebilir kenar bulunamadı.");
  const ext = bounds.max.map((v, i) => v - bounds.min[i]);
  const span = Math.max(...ext);
  if (!(span > 0) || !Number.isFinite(span)) throw new Error("Ölçülebilir geometri yok.");
  // All three orthographic projections use one scale. No fabricated tolerances,
  // holes or hidden-line classification. Bounds are in the scene coordinate axes.
  const scale = 260 / span;
  const views = [
    { title: "ÖN · X/Y", x: 0, y: 1, cx: 220, cy: 325 },
    { title: "ÜST · X/Z", x: 0, y: 2, cx: 600, cy: 325 },
    { title: "SAĞ · Z/Y", x: 2, y: 1, cx: 980, cy: 325 },
  ];
  const body = views.map((v, index) => {
    const halfX = ext[v.x] * scale / 2, halfY = ext[v.y] * scale / 2;
    const left = v.cx - halfX, right = v.cx + halfX, top = v.cy - halfY, bottom = v.cy + halfY;
    const project = (p: Vec) => [
      coord(v.cx + (p[v.x] - (bounds.min[v.x] + ext[v.x] / 2)) * scale),
      coord(v.cy - (p[v.y] - (bounds.min[v.y] + ext[v.y] / 2)) * scale),
    ];
    const lines = new Set<string>();
    for (const [a,b] of edges.concat(silhouettes[index] ?? [])) {
      const pa = project(a), pb = project(b);
      if (!pa.every(Number.isFinite) || !pb.every(Number.isFinite)) throw new Error("Geometri geçersiz.");
      const first = pa.join(","), second = pb.join(",");
      if (first === second) continue;
      lines.add(first < second ? "M"+first+"L"+second : "M"+second+"L"+first);
    }
    const dy = Math.max(bottom + 27, 473), dx = Math.min(left - 23, v.cx - 154);
    const h = ext[v.x] > 0 ? '<line x1="'+left+'" y1="'+bottom+'" x2="'+left+'" y2="'+(dy+7)+'"/><line x1="'+right+'" y1="'+bottom+'" x2="'+right+'" y2="'+(dy+7)+'"/><line x1="'+left+'" y1="'+dy+'" x2="'+right+'" y2="'+dy+'" marker-start="url(#arr)" marker-end="url(#arr)"/>' : "";
    const d = ext[v.y] > 0 ? '<line x1="'+left+'" y1="'+top+'" x2="'+(dx-7)+'" y2="'+top+'"/><line x1="'+left+'" y1="'+bottom+'" x2="'+(dx-7)+'" y2="'+bottom+'"/><line x1="'+dx+'" y1="'+top+'" x2="'+dx+'" y2="'+bottom+'" marker-start="url(#arr)" marker-end="url(#arr)"/>' : "";
    return '<g><text x="'+v.cx+'" y="145" text-anchor="middle" class="head">'+v.title+'</text><path d="'+Array.from(lines).join("")+'" fill="none" stroke="#263647" stroke-width="1.2" stroke-linejoin="round"/><g stroke="#2563a0" stroke-width="1" fill="none">'+h+d+'</g><text x="'+v.cx+'" y="'+(dy+22)+'" text-anchor="middle" class="dim">'+escape(lengthLabel(ext[v.x], unit))+'</text><text x="'+(dx-8)+'" y="'+v.cy+'" transform="rotate(-90 '+(dx-8)+' '+v.cy+')" text-anchor="middle" class="dim">'+escape(lengthLabel(ext[v.y], unit))+'</text></g>';
  }).join("");
  const label = escape(title.length>62 ? title.slice(0,59)+"…" : title);
  const sizes = ext.map((v, i) => "XYZ"[i]+": "+lengthLabel(v, unit)).join("   ·   ");
  const pageHeight = meta ? 848.43 : 660;
  const paper = meta ? '<text x="36" y="650" font-size="15" font-weight="bold">ÖLÇÜ KAYNAĞI</text><text x="36" y="674" font-size="14">Dosya: '+escape(meta.sourceName.length>76 ? meta.sourceName.slice(0,73)+"…" : meta.sourceName)+'</text><text x="36" y="698" font-size="14">Parça kimliği: '+escape(meta.occurrenceId.length>76 ? meta.occurrenceId.slice(0,73)+"…" : meta.occurrenceId)+'</text><text x="36" y="722" font-size="14">'+escape(meta.sourceBasis.slice(0,84))+' · Birim kullanıcı tarafından doğrulandı</text><line x1="18" y1="743" x2="1182" y2="743" stroke="#94a3b8"/><text x="36" y="770" font-size="14">A4 yatay · Çıktı ölçeği NTS (resimden cetvelle ölçmeyin). Ölçüler mm cinsindedir.</text><text x="36" y="796" font-size="14">Tolerans, malzeme, yüzey kalitesi ve iç unsur ölçüleri tanımlı değildir; imalat öncesi orijinal CAD doğrulaması gerekir.</text>' : '';
  return '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="'+pageHeight+'" viewBox="0 0 1200 '+pageHeight+'"><defs><marker id="arr" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="#2563a0"/></marker></defs><style>text{font-family:Arial,sans-serif;fill:#1e293b}.head{font-size:17px;font-weight:600}.dim{font-size:15px;fill:#2563a0}</style><rect width="1200" height="'+pageHeight+'" fill="#fff"/><rect x="18" y="18" width="1164" height="'+(pageHeight-36)+'" fill="none" stroke="#94a3b8"/><text x="36" y="52" font-size="23" font-weight="bold">'+(meta?"STELLCODEX · Parça ölçü paftası":"STELLCODEX · Ölçülü parça önizlemesi")+'</text><text x="36" y="82" font-size="18">'+label+'</text><line x1="18" y1="100" x2="1182" y2="100" stroke="#94a3b8"/>'+body+'<line x1="18" y1="538" x2="1182" y2="538" stroke="#94a3b8"/><text x="36" y="565" font-size="18">'+escape(sizes)+'</text><text x="36" y="591" font-size="14">Ortak ölçek · Dünya eksenlerinde dış ölçüler · Kenar ve kontur izdüşümü (gizli çizgi ayıklaması yok)</text><text x="36" y="619" font-size="14">Geometri örneklemesinden hesaplandı; CAD B-rep tolerans veya üretim onayı değildir.</text>'+paper+'</svg>';
}
