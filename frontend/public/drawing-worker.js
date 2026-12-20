// LibreDWG-Web 0.9.16 (GPL-3.0) https://github.com/mlightcad/libredwg-web
importScripts("/readers/dxf/dist/dxf.js");
self.onmessage = async ({ data: { bytes, dwg } }) => {
  try {
    if (dwg) {
      const { LibreDwg } =
        await import("/readers/@mlightcad/libredwg-web/dist/libredwg-web.js");
      const lib = await LibreDwg.create(
        "/readers/@mlightcad/libredwg-web/wasm",
      );
      bytes = lib.dwg_write_dxf(bytes);
      if (!bytes) throw Error();
    }
    const text = new TextDecoder().decode(bytes);
    const svg = new self.dxf.Helper(text).toSVG();
    if (!/<(path|circle|ellipse|polyline|line)\b/.test(svg)) throw Error();
    const padded = svg
      .replace(/viewBox="([^"]+)"/, (_, box) => {
        const [x, y, w, h] = box.split(/\s+/).map(Number);
        const pad = Math.max(w, h, 0.001) * 0.05;
        return (
          'viewBox="' +
          [x - pad, y - pad, w + 2 * pad, h + 2 * pad].join(" ") +
          '"'
        );
      })
      .replace("xMinYMin", "xMidYMid")
      .replaceAll('stroke-width="0.1%"', 'stroke-width="0.18%"');
    self.postMessage(padded);
  } catch {
    self.postMessage(null);
  }
};
