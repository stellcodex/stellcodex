import type { OcctKernel, ShapeHandle } from "occt-wasm";
export type XY = [number, number];
export type Sketch = {
  plane: "XY" | "XZ" | "YZ";
  tool: "Rectangle" | "Circle" | "Arc" | "Polyline";
  method: "Extrude" | "Loft" | "Sweep" | "Revolve" | "Surface";
  width: number;
  height: number;
  extra: number;
  points: XY[];
};
export function sketchBody(k: OcctKernel, profile: string, size: number) {
  const {
    plane,
    tool,
    method,
    width: w,
    height: h,
    extra,
    points,
  }: Sketch = JSON.parse(profile);
  const p = (x: number, y: number, z = 0) => ({ x, y, z });
  if (
    ![w, h, size, extra].every(
      (v) => Number.isFinite(v) && Math.abs(v) <= 10000,
    ) ||
    Math.min(w, h, size) <= 0 ||
    !["XY", "XZ", "YZ"].includes(plane)
  )
    throw Error("Geçersiz ölçü");
  const origin = p(0, 0),
    z = p(0, 0, 1);
  let edges: ShapeHandle[];
  if (tool === "Circle") edges = [k.makeCircleEdge(p(w / 2, w / 2), z, w / 2)];
  else if (tool === "Arc")
    edges = [
      k.makeLineEdge(origin, p(w, 0)),
      k.makeArcEdge(p(w, 0), p(w / 2, w / 2), origin),
    ];
  else {
    const polygon: XY[] =
      tool === "Rectangle"
        ? [
            [0, 0],
            [w, 0],
            [w, h],
            [0, h],
          ]
        : points;
    if (
      !["Rectangle", "Polyline"].includes(tool) ||
      !Array.isArray(polygon) ||
      polygon.length < 3 ||
      polygon.length > 128 ||
      polygon.some(
        (a) =>
          a.length !== 2 ||
          !a.every((v) => Number.isFinite(v) && v >= 0 && v <= 10000),
      )
    )
      throw Error("Geçersiz profil");
    edges = polygon.map(([x, y], i) =>
      k.makeLineEdge(p(x, y), p(...polygon[(i + 1) % polygon.length])),
    );
  }
  const wire = k.makeWire(edges),
    face = k.makeFace(wire);
  if (!k.isValid(face) || k.getSurfaceArea(face) < 1e-7)
    throw Error("Geçersiz yüz");
  let b: ShapeHandle;
  switch (method) {
    case "Extrude":
      b = k.extrude(face, 0, 0, size);
      break;
    case "Surface":
      b = face;
      break;
    case "Revolve":
      b = k.revolve(
        face,
        { point: p(-size, 0), direction: p(0, 1) },
        2 * Math.PI,
      );
      break;
    case "Sweep":
      b = k.sweepPipeShell(
        wire,
        k.makeWire([k.makeLineEdge(origin, p(extra, 0, size))]),
      );
      break;
    case "Loft":
      if (extra <= 0 || extra > 1000) throw Error("Ölçek sınırı");
      b = k.loft(
        [wire, k.translate(k.scale(wire, origin, extra / 100), 0, 0, size)],
        true,
        true,
      );
      break;
    default:
      throw Error("Yöntem tanınmadı");
  }
  if (plane !== "XY")
    b = k.rotate(
      b,
      { point: origin, direction: plane === "XZ" ? p(1, 0) : p(0, 1) },
      Math.PI / 2,
    );
  if (!k.isValid(b)) throw Error("Geçersiz sonuç");
  return { body: b, surface: method === "Surface" };
}
