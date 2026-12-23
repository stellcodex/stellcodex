// Pinned Emscripten builds define one private wasm32 memory. Change only
// the deployed copy's maximum. Preserve section sizes with padded unsigned LEB.
module.exports = function boundedMemory(input) {
  const bytes = Buffer.from(input);
  let cursor = 8;
  function u32() {
    let n = 0;
    for (let shift = 0; shift < 35 && cursor < bytes.length; shift += 7) {
      const c = bytes[cursor++];
      n += (c & 127) * 2 ** shift;
      if (c < 128) return n;
    }
    throw Error("Invalid WebAssembly section");
  }
  while (cursor < bytes.length) {
    const type = bytes[cursor++],
      length = u32();
    if (type !== 5) {
      cursor += length;
      continue;
    }
    const end = cursor + length;
    if (
      u32() !== 1 ||
      u32() !== 1 ||
      u32() > 8192 ||
      end - cursor !== 3 ||
      ![32768, 65536].includes(u32())
    )
      break;
    bytes.set([0x80, 0xc0, 0x00], end - 3); // 8192 × 64 KiB = 512 MiB
    if (!WebAssembly.validate(bytes)) break;
    return bytes;
  }
  throw Error(
    "Unexpected CAD WASM memory declaration. Review the installed kernel.",
  );
};
