export function format(name: string) {
  const ext = name.toLowerCase().split(".").pop() || "";
  if (
    ["png", "jpg", "jpeg", "gif", "bmp", "webp", "avif", "ico", "svg"].includes(
      ext,
    )
  )
    return "image";
  if (["dxf", "dwg"].includes(ext)) return "drawing";
  if (ext === "pdf") return "pdf";
  if (
    [
      "sldprt",
      "sldasm",
      "glb",
      "gltf",
      "ply",
      "3mf",
      "fbx",
      "3ds",
      "amf",
    ].includes(ext)
  )
    return "mesh";
  if (
    [
      "slddrw",
      "ipt",
      "iam",
      "prt",
      "asm",
      "catpart",
      "catproduct",
      "x_t",
      "x_b",
      "jt",
      "par",
      "psm",
      "fcstd",
      "skp",
      "dwf",
    ].includes(ext)
  )
    return "native";
  return null;
}
