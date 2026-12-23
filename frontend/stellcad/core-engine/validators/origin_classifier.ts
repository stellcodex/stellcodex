import { Triangle, Vector3, type BufferGeometry } from "three";
export function classify(g: BufferGeometry) {
  const p = g.getAttribute("position"),
    index = g.index;
  const t = new Triangle(),
    n = new Vector3();
  const normals = new Map<string, number>();
  let count = 0,
    total = 0,
    squares = 0,
    aligned = 0;
  const length = index?.count ?? p.count;
  for (let i = 0; i + 2 < length; i += 3) {
    const read = (j: number) => (index ? index.getX(j) : j);
    t.a.fromBufferAttribute(p, read(i));
    t.b.fromBufferAttribute(p, read(i + 1));
    t.c.fromBufferAttribute(p, read(i + 2));
    const area = t.getArea();
    if (!area) continue;
    count++;
    total += area;
    squares += area * area;
    t.getNormal(n);
    const key = n
      .toArray()
      .map((v) => Math.round(v * 100))
      .join(",");
    normals.set(key, (normals.get(key) ?? 0) + 1);
    if (Math.max(Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)) > 0.9999)
      aligned++;
  }
  if (!count || !Number.isFinite(total)) throw Error("Geçersiz ağ");
  const variation = Math.sqrt(
    Math.max(0, (count * squares) / (total * total) - 1),
  );
  const roughness = normals.size / count;
  return {
    count,
    variation,
    roughness,
    origin:
      aligned / count > 0.6 || roughness < 0.25
        ? "CAD"
        : variation > 0.85 && roughness > 0.45
          ? "Tarama"
          : "AI",
  };
}
