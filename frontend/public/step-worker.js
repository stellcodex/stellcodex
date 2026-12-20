// Open Cascade runs in a disposable worker, without sending CAD data to a third party.
importScripts("/occt/occt-import-js.js");
// Keep each component separate. Simplify only the display mesh, never the STEP file.
async function reducePreview(meshes, count) {
  if (!self.MeshoptSimplifier) importScripts("/occt/meshopt_simplifier.js");
  await MeshoptSimplifier.ready;
  for (const mesh of meshes) {
    const indices = mesh.index.array;
    const target = Math.max(36, 3 * Math.floor(indices.length / 3 * 70000 / count));
    if (indices.length <= target) continue;
    const vertices = new Float32Array(mesh.attributes.position.array);
    // OCCT duplicates vertices at CAD face seams. Weld exact matches within this part.
    const byPosition = new Map();
    const welded = Uint32Array.from(indices, i => {
      const key = vertices[3*i] + "," + vertices[3*i+1] + "," + vertices[3*i+2];
      if (!byPosition.has(key)) byPosition.set(key, i);
      return byPosition.get(key);
    });
    const [reduced] = MeshoptSimplifier.simplify(welded, vertices, 3, target, 0.005);
    if (reduced.length) mesh.index.array = reduced;
  }
  return meshes.reduce((n, mesh) => n + mesh.index.array.length / 3, 0);
}

self.onmessage = async ({data}) => {
  try {
    const occt = await occtimportjs({locateFile: name => "/occt/" + name});
    const source = new Uint8Array(data.bytes || data);
    const reader = /\.ige?s$/i.test(data.name) ? "ReadIgesFile" : /\.br(e)?p$/i.test(data.name) ? "ReadBrepFile" : "ReadStepFile";
    for (const tolerance of [0.001, 0.004, 0.015]) {
      const result = occt[reader](source, {
        linearUnit: "millimeter", linearDeflectionType: "bounding_box_ratio",
        linearDeflection: tolerance, angularDeflection: 0.5
      });
      if (!result.success || !result.meshes.length) throw Error();
      let count = result.meshes.reduce((n,m) => n + m.index.array.length / 3, 0);
      if (count > 80000) count = await reducePreview(result.meshes, count);
      if (count > 80000) continue;
      if (!Number.isInteger(count) || !count) throw Error();
      const buffer = new ArrayBuffer(84 + 50 * count);
      const view = new DataView(buffer);
      view.setUint32(80, count, true);
      let offset = 84;
      for (const mesh of result.meshes) {
        const points = mesh.attributes.position.array;
        const indices = mesh.index.array;
        for (let i = 0; i < indices.length; i += 3) {
          // The server computes face normals from these vertices.
          for (let j = 0; j < 9; j++) {
            const value = points[indices[i + Math.floor(j / 3)] * 3 + j % 3];
            if (!Number.isFinite(value)) throw Error();
            view.setFloat32(offset + 12 + 4 * j, value, true);
          }
          offset += 50;
        }
      }
      self.postMessage({buffer}, [buffer]);
      return;
    }
    self.postMessage({error:"Model çok ayrıntılı. Daha küçük bir alt montaj seçin."});
  } catch {
    self.postMessage({error:"STEP dosyası okunamadı. Geçerli bir STP veya STEP dosyası seçin."});
  }
};
