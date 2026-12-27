const fs = require('fs');
const init = require('occt-import-js');
global.occtimportjs = () => init();
global.self = global;
global.MeshoptSimplifier = require('meshoptimizer').MeshoptSimplifier;
global.importScripts = () => {};
global.postMessage = ({buffer}) => {
  if (!buffer) process.exitCode = 1;
  else fs.writeFileSync(1, Buffer.from(buffer));
};
console.log = console.warn;
require('./step-worker.js');
const source = fs.readFileSync(0);
const bytes = process.argv[2] === 'gzip' ? require('zlib').gunzipSync(source, {maxOutputLength:134217728}) : source;
self.onmessage({data:{bytes, name:'model.step'}});
