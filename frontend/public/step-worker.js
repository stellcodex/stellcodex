// Open Cascade runs in a disposable worker, without sending CAD data to a third party.
importScripts("/occt/occt-import-js.js");
self.onmessage = async ({data}) => {
  try {
    const occt = await occtimportjs({locateFile: name => "/occt/" + name});
    const source = new Uint8Array(data);
    for (const tolerance of [0.001, 0.004, 0.015]) {
      const result = occt.ReadStepFile(source, {
        linearUnit: "millimeter", linearDeflectionType: "bounding_box_ratio",
        linearDeflection: tolerance, angularDeflection: 0.5
      });
      if (!result.success || !result.meshes.length) throw Error();
      const count = result.meshes.reduce((n,m) => n + m.index.array.length / 3, 0);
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
