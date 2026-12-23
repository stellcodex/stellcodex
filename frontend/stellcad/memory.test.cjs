const test = require("node:test");
const assert = require("node:assert/strict");
const limit = require("./memory.cjs");
test("browser worker memory cannot grow past 512 MiB", () => {
  const src = Buffer.from(
    "0061736d01000000050701018002808004070501016d0200",
    "hex",
  );
  const { m } = new WebAssembly.Instance(new WebAssembly.Module(limit(src)))
    .exports;
  assert.throws(() => m.grow(8193 - 256), RangeError);
  assert.throws(() => limit(Buffer.alloc(8)));
});
