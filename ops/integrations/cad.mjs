import { readFile, writeFile, stat } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { dedup } from '@gltf-transform/functions';
import validator from 'gltf-validator';
import assert from 'node:assert/strict';

async function validate(bytes) {
  if (bytes.length < 20 || bytes.readUInt32LE() !== 0x46546c67) throw Error('GLB required');
  const json = JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
  if ([...(json.buffers||[]),...(json.images||[])].some(x=>x.uri) ||
      json.extensionsUsed?.length || json.animations?.length || json.skins?.length)
    throw Error('Only self-contained static GLB without extensions is supported');
  const report = await validator.validateBytes(bytes, {maxIssues:100});
  if (report.issues.numErrors) throw Error('Invalid GLB: '+report.issues.numErrors);
  return report.issues.numWarnings;
}
function identity(doc) {
  return doc.getRoot().listNodes().map(n=>[n.getName(), n.getWorldMatrix(),
    n.getMesh()?.listPrimitives().map(p=>[p.getMode(),p.getAttribute('POSITION')?.getCount(),p.getIndices()?.getCount()])]);
}
const [source,target] = process.argv.slice(2);
if (!source || !target || !target.toLowerCase().endsWith('.glb')) throw Error('node cad.mjs source.glb new.glb');
if ((await stat(source)).size > 64*1024*1024) throw Error('64 MiB limit');
const raw=await readFile(source);
const before=await validate(raw);
const io=new NodeIO();
const doc=await io.readBinary(raw);
const expected=identity(doc);
await doc.transform(dedup({propertyTypes:['Accessor']}));
const result=Buffer.from(await io.writeBinary(doc));
const after=await validate(result);
assert.deepEqual(identity(await io.readBinary(result)),expected);
const out=result.length<raw.length && after<=before ? result : raw;
await writeFile(target,out,{flag:'wx',mode:0o600});
console.log(JSON.stringify({nodes:expected.length,original:raw.length,preview:out.length,before,after}));
