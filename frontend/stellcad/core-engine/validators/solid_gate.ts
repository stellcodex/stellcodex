export type Check = {
  freeEdges: number;
  manifold: boolean;
  watertight: boolean;
  validSolid: boolean;
};
export function solidGate<T>(
  body: T,
  mesh: boolean,
  inspect: (b: T) => Check,
  sew: (b: T, mm: number) => T,
) {
  let check = inspect(body);
  const reports: string[] = [];
  if (!mesh)
    for (const mm of [0.001, 0.005, 0.01, 0.025, 0.05]) {
      if (!check.freeEdges) break;
      const candidate = sew(body, mm);
      const next = inspect(candidate);
      reports.push(
        "Sew " +
          mm +
          " mm · " +
          check.freeEdges +
          " → " +
          next.freeEdges +
          " açık kenar",
      );
      if (
        next.manifold &&
        next.freeEdges >= 0 &&
        next.freeEdges < check.freeEdges
      ) {
        body = candidate;
        check = next;
      }
    }
  const closed =
    check.freeEdges === 0 &&
    check.manifold &&
    check.watertight &&
    check.validSolid;
  return { body, check, reports, badge: mesh ? "M" : closed ? "S" : "SF" };
}

// Count coincident triangle edges without welding or changing the input.
export function meshEdges(geometry: import("three").BufferGeometry) {
  const p = geometry.getAttribute("position");
  const edges = new Map<string, number>();
  const vertex = (i: number) => {
    const j = geometry.index?.getX(i) ?? i;
    return [p.getX(j), p.getY(j), p.getZ(j)].join(",");
  };
  const size = geometry.index?.count ?? p.count;
  for (let i = 0; i < size; i += 3) {
    const points = [vertex(i), vertex(i + 1), vertex(i + 2)];
    for (let j = 0; j < 3; j++) {
      const a = points[j],
        b = points[(j + 1) % 3];
      const key = a < b ? a + "/" + b : b + "/" + a;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  let free = 0,
    nonManifold = 0;
  for (const n of edges.values()) {
    if (n === 1) free++;
    if (n > 2) nonManifold++;
  }
  return { free, nonManifold };
}
