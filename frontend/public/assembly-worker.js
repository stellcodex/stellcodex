/* Read original STEP geometry independently of the flattened upload thumbnail. */
importScripts("/occt/occt-import-js.js");
self.onmessage = async ({ data }) => {
  try {
    const occt = await occtimportjs({ locateFile: (name) => "/occt/" + name });
    const result = occt.ReadStepFile(new Uint8Array(data), {
      linearUnit: "millimeter",
      linearDeflectionType: "bounding_box_ratio",
      linearDeflection: data.byteLength > 16000000 ? 0.001 : 0.00035,
      angularDeflection: 0.24,
    });
    if (!result.success || !result.meshes.length) throw Error();
    const names = new Map();
    const clean = (s) =>
      s && !/^Open CASCADE STEP translator/i.test(s) ? s.trim() : "";
    function visit(node, parents, id) {
      const name = clean(node.name);
      const path = name ? [...parents, { id, name }] : parents;
      for (const i of node.meshes) names.set(i, path);
      node.children.forEach((child, i) => visit(child, path, id + "." + i));
    }
    visit(result.root, [], "root");
    const buffers = [];
    const parts = result.meshes.map((mesh, i) => {
      const path = names.get(i) || [];
      const label = clean(mesh.name) || path.at(-1)?.name || "Parça";
      const positions = new Float32Array(mesh.attributes.position.array);
      const normals = mesh.attributes.normal
        ? new Float32Array(mesh.attributes.normal.array)
        : null;
      const indices = new Uint32Array(mesh.index.array);
      buffers.push(positions.buffer, indices.buffer);
      if (normals) buffers.push(normals.buffer);
      return {
        positions,
        normals,
        indices,
        label,
        path: path.slice(0, -1),
        group: path.slice(0, -1).map(node => node.name).join(" / "),
        color: mesh.color,
      };
    });
    self.postMessage({ parts }, buffers);
  } catch {
    self.postMessage({ error: true });
  }
};
