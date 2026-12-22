import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { XMLParser } from "fast-xml-parser";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { BufferGeometry, BufferAttribute, Mesh } from "three";

type Point = { x: number; y: number; z: number };
export type Group = {
  anchor?: Point;
  normal?: Point;
  point?: { x: number; y: number; z: number };
  start: number;
  count: number;
  key: string;
};
export type Topology = {
  corners: { x: number; y: number; z: number }[];
  surfaces: Group[];
  curves: Group[];
  points: Float32Array;
};
export type Triangles = {
  topology?: Topology;
  positions: Float32Array;
  indices: Uint32Array;
};
export function geometryOf(t: Triangles) {
  return new BufferGeometry()
    .setAttribute("position", new BufferAttribute(t.positions, 3))
    .setIndex(new BufferAttribute(t.indices, 1));
}
function check(t: Triangles) {
  if (
    !t.positions.length ||
    !t.indices.length ||
    t.indices.length % 3 ||
    t.positions.length % 3 ||
    !t.positions.every(Number.isFinite) ||
    t.indices.some((i) => i >= t.positions.length / 3)
  )
    throw Error("Geçersiz üçgen ağı");
  return t;
}
export function decode(bytes: Uint8Array, format: "stl" | "3mf") {
  if (format === "stl") {
    // Reject inconsistent binary headers before STLLoader allocates by face count.
    const header = String.fromCharCode(...bytes.subarray(0, 9));
    if (
      bytes.length < 84 ||
      84 +
        50 *
          new DataView(
            bytes.buffer,
            bytes.byteOffset,
            bytes.byteLength,
          ).getUint32(80, true) !==
        bytes.length
    ) {
      if (!header.includes("solid") || bytes.includes(0))
        throw Error("Geçersiz STL boyutu");
    }
    const positions = new STLLoader()
      .parse(bytes.slice().buffer)
      .getAttribute("position").array as Float32Array;
    return check({
      positions,
      indices: Uint32Array.from({ length: positions.length / 3 }, (_, i) => i),
    });
  }
  let count = 0;
  const files = unzipSync(bytes, {
    filter: (f) => {
      if (!/\.model$/i.test(f.name)) return false;
      if (++count > 1 || f.originalSize > 16 * 1024 * 1024)
        throw Error("Tek 3MF model bekleniyor (en fazla 16 MB)");
      return true;
    },
  });
  const source = Object.values(files)[0];
  if (!source) throw Error("3MF modeli eksik");
  const xml = strFromU8(source);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error("DTD desteklenmiyor");
  const { model } = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@",
    processEntities: false,
    removeNSPrefix: true,
  }).parse(xml);
  const obj = model.resources.object,
    item = model.build.item;
  if (
    !obj?.mesh ||
    Array.isArray(item) ||
    item?.["@objectid"] !== obj["@id"] ||
    item["@transform"] ||
    model["@requiredextensions"]
  )
    throw Error("3MF tek, dönüşümsüz ağ gerektirir");
  const scale: Record<string, number> = {
    millimeter: 1,
    micron: 0.001,
    centimeter: 10,
    inch: 25.4,
    foot: 304.8,
    meter: 1000,
  };
  const factor = scale[model["@unit"] ?? "millimeter"];
  if (typeof factor !== "number") throw Error("3MF birimi geçersiz");
  type Row = Record<string, string>;
  const positions = new Float32Array(
    obj.mesh.vertices.vertex.flatMap((v: Row) =>
      ["x", "y", "z"].map((k) => Number(v["@" + k]) * factor),
    ),
  );
  const indices = new Uint32Array(
    obj.mesh.triangles.triangle.flatMap((v: Row) =>
      ["v1", "v2", "v3"].map((k) => {
        const n = Number(v["@" + k]);
        if (!Number.isSafeInteger(n) || n < 0 || n >= positions.length / 3)
          throw Error("Geçersiz 3MF indisi");
        return n;
      }),
    ),
  );
  return check({ positions, indices });
}
export function encode(t: Triangles, format: "stl" | "3mf") {
  check(t);
  if (format === "stl") {
    const data = new STLExporter().parse(new Mesh(geometryOf(t)), {
      binary: true,
    });
    return new Uint8Array(data.buffer);
  }
  const { positions: p, indices: f } = t;
  const rows = [
    '<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xml:lang="tr-TR"><resources><object id="1" type="model"><mesh><vertices>',
  ];
  for (let i = 0; i < p.length; i += 3)
    rows.push(`<vertex x="${p[i]}" y="${p[i + 1]}" z="${p[i + 2]}"/>`);
  rows.push("</vertices><triangles>");
  for (let i = 0; i < f.length; i += 3)
    rows.push(`<triangle v1="${f[i]}" v2="${f[i + 1]}" v3="${f[i + 2]}"/>`);
  rows.push(
    '</triangles></mesh></object></resources><build><item objectid="1"/></build></model>',
  );
  const xml = strToU8(rows.join(""));
  if (xml.length > 16 * 1024 * 1024) throw Error("3MF XML sınırı");
  return zipSync({
    "3D/3dmodel.model": xml,
    "_rels/.rels": strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
    ),
    "[Content_Types].xml": strToU8(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>',
    ),
  });
}
