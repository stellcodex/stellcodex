export function format(name: string) {
  const ext = name.toLowerCase().split(".").pop() || "";
  if ("zip rar 7z tar tgz tbz tbz2 txz gz bz2 xz".split(" ").includes(ext))
    return "archive";
  if ("docx pptx xlsx odt odp ods".split(" ").includes(ext)) return "office";
  if ("txt csv tsv log md json xml nc cnc tap gcode".split(" ").includes(ext))
    return "text";
  if ("mp4 m4v webm ogv mov mkv avi mpg mpeg".split(" ").includes(ext))
    return "video";
  if ("mp3 m4a wav flac ogg opus aac".split(" ").includes(ext)) return "audio";
  if (
    ["png", "jpg", "jpeg", "gif", "bmp", "webp", "avif", "ico", "svg"].includes(
      ext,
    )
  )
    return "image";
  if (["dxf", "dwg", "slddrw"].includes(ext)) return "drawing";
  if (ext === "pdf") return "pdf";
  if (
    [
      "sldprt",
      "sldasm",
      "glb",
      "gltf",
      "ply",
      "vtk",
      "wrl",
      "dae",
      "3mf",
      "fbx",
      "3ds",
      "amf",
    ].includes(ext)
  )
    return "mesh";
  if (
    [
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
