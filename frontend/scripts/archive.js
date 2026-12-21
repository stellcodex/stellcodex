import { ArchiveReader, libarchiveWasm } from "libarchive-wasm";
import { strToU8, zipSync } from "fflate";
self.onmessage = async ({ data: { buffer, office, changes, filename } }) => {
  try {
    if (filename && /\.gz$/i.test(filename) && !/\.tar\.gz$/i.test(filename)) {
      const stream = new Blob([buffer])
        .stream()
        .pipeThrough(new DecompressionStream("gzip"));
      const chunks = [];
      let length = 0;
      for await (const chunk of stream) {
        if ((length += chunk.length) > 20971520) throw Error();
        chunks.push(chunk);
      }
      const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
      const name = filename.slice(0, -3);
      if (!name || /[\\/:]/.test(name) || name === "__proto__") throw Error();
      buffer = zipSync({ [name]: bytes }, { level: 0 }).buffer;
    }
    const mod = await libarchiveWasm({
      locateFile: () => "/readers/libarchive.wasm",
    });
    const reader = new ArchiveReader(mod, new Int8Array(buffer));
    const entries = [],
      names = new Set(),
      output = Object.create(null);
    let total = 0,
      count = 0;
    for (const e of reader.entries()) {
      if (++count > 1500) throw Error();
      if (e.getFiletype() === "Directory") continue;
      const name = e
        .getPathname()
        .replaceAll("\\", "/")
        .replace(/^(\.\/)+/, "");
      const size = e.getSize();
      if (
        !name ||
        name.length > 512 ||
        name
          .split("/")
          .some((p) => !p || p === ".." || p === "." || p === "__proto__") ||
        /[:\u0000-\u001f\u202e]/.test(name) ||
        names.has(name) ||
        e.isEncrypted() ||
        e.getFiletype() !== "File" ||
        e.getHardlinkTarget() ||
        e.getSymlinkTarget() ||
        size < 0 ||
        size > 20971520 ||
        (total += size) > 52428800
      )
        throw Error();
      names.add(name);
      if (
        /\.(exe|dll|com|cmd|bat|msc|msi|ps1|jar|vbs|js|hta|lnk|scr|sh|docm|xlsm|pptm)$|vbaProject\.bin$/i.test(
          name,
        )
      )
        throw Error();
      const bytes = new Uint8Array(e.readData() || 0);
      if (
        bytes.length !== size ||
        (bytes[0] === 77 && bytes[1] === 90) ||
        (bytes[0] === 127 &&
          bytes[1] === 69 &&
          bytes[2] === 76 &&
          bytes[3] === 70) ||
        new TextDecoder("latin1")
          .decode(bytes)
          .includes("EICAR-STANDARD-ANTIVIRUS-TEST-FILE")
      )
        throw Error();
      if (changes)
        output[name] = Object.hasOwn(changes, name)
          ? strToU8(changes[name])
          : bytes;
      else if (
        !office ||
        /^(word\/document|ppt\/slides\/slide\d+|xl\/(worksheets\/sheet\d+|sharedStrings|workbook)|content)\.xml$/i.test(
          name,
        )
      )
        entries.push({ name, bytes });
    }
    reader.free();
    if (!names.size || (!changes && !entries.length)) throw Error();
    self.postMessage(changes ? zipSync(output) : entries);
  } catch {
    self.postMessage(null);
  }
};
