import {
  ACadVersion,
  DwgWriter,
  DwgReader,
  DxfReader,
} from "@node-projects/acad-ts";
self.onmessage = async ({ data: { bytes, dwg } }) => {
  try {
    let result;
    if (dwg) {
      const { LibreDwg } =
        await import("/readers/@mlightcad/libredwg-web/dist/libredwg-web.js");
      const lib = await LibreDwg.create(
        "/readers/@mlightcad/libredwg-web/wasm",
      );
      result = lib.dwg_write_dxf(bytes);
      if (!result?.length) throw Error();
    } else {
      const doc = DxfReader.readFromStream(new Uint8Array(bytes));
      const count = doc.entities.count;
      if (!count) throw Error();
      doc.createDefaults();
      doc.header.version = ACadVersion.AC1027;
      result = DwgWriter.writeToBuffer(doc);
      if (DwgReader.readFromStream(result).entities.count !== count)
        throw Error();
    }
    self.postMessage(result);
  } catch {
    self.postMessage(null);
  }
};
