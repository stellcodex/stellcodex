export async function convertImage(url: string, ext: string) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement("canvas");
  if (!img.width || !img.height || img.width * img.height > 16000000)
    throw Error();
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext("2d")!;
  if (ext === "jpeg" || ext === "gif") {
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, c.width, c.height);
  }
  ctx.drawImage(img, 0, 0);
  if (ext === "gif") {
    const { GIFEncoder, quantize, applyPalette } = await import("gifenc");
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const palette = quantize(d, 256),
      gif = GIFEncoder();
    gif.writeFrame(applyPalette(d, palette), c.width, c.height, { palette });
    gif.finish();
    return new Blob([gif.bytes().slice()], { type: "image/gif" });
  }
  if (ext === "pdf") {
    const { PDFDocument } = await import("pdf-lib");
    const doc = await PDFDocument.create(),
      png = await doc.embedPng(c.toDataURL());
    const page = doc.addPage([595, 842]),
      scale = Math.min(555 / c.width, 802 / c.height);
    page.drawImage(png, {
      x: (595 - c.width * scale) / 2,
      y: (842 - c.height * scale) / 2,
      width: c.width * scale,
      height: c.height * scale,
    });
    return new Blob([(await doc.save()).slice()], { type: "application/pdf" });
  }
  return new Promise<Blob>((resolve, reject) =>
    c.toBlob(
      (b) => (b && b.type === "image/" + ext ? resolve(b) : reject(Error())),
      "image/" + ext,
      0.95,
    ),
  );
}
export async function textPdf(content: string) {
  const { PDFDocument } = await import("pdf-lib");
  const fontkit = (await import("@pdf-lib/fontkit")).default;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(
    await (await fetch("/fonts/DejaVuSans.ttf")).arrayBuffer(),
    { subset: true },
  );
  let page = doc.addPage([595, 842]),
    y = 790;
  function line(s: string) {
    if (y < 48) {
      page = doc.addPage([595, 842]);
      y = 790;
    }
    page.drawText(s, { x: 42, y, font, size: 11 });
    y -= 16;
  }
  if (content.length > 200000) throw Error();
  for (const paragraph of content
    .replaceAll("\r", "")
    .replaceAll("\t", "   ")
    .split("\n")) {
    let s = "";
    for (const word of paragraph.split(/(\s+)/)) {
      if (!word) continue;
      if (s && font.widthOfTextAtSize(s + word, 11) > 508) {
        line(s);
        s = "";
      }
      if (word.length > 60)
        for (const ch of word) {
          if (font.widthOfTextAtSize(s + ch, 11) > 508) {
            line(s);
            s = "";
          }
          s += ch;
        }
      else s += word;
    }
    line(s);
  }
  return new Blob([(await doc.save()).slice()], { type: "application/pdf" });
}
export async function convertCad(url: string, dwg: boolean) {
  const r = await fetch(url);
  if (!r.ok) throw Error();
  const bytes = await r.arrayBuffer();
  return new Promise<Blob>((resolve, reject) => {
    const w = new Worker("/readers/convert-cad.js");
    const finish = (data?: Uint8Array<ArrayBuffer>) => {
      w.terminate();
      clearTimeout(timer);
      if (data?.length) resolve(new Blob([data]));
      else reject(Error());
    };
    const timer = setTimeout(() => finish(), 40000);
    w.onerror = () => finish();
    w.onmessage = (e) => finish(e.data);
    w.postMessage({ bytes, dwg }, [bytes]);
  });
}
