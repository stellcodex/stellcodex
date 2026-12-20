// SPDX-License-Identifier: AGPL-3.0-only
// StellCodex, 2026-12-21. Standalone OpenSW converter. See /opensw/rights.html.
importScripts('/readers/python/pyodide.js');
self.onmessage=async ({data:{bytes,extension}})=>{
 try {
  if(!['SLDPRT','SLDASM','SLDDRW'].includes(extension)||bytes.byteLength>20*1024**2)throw Error();
  const [py,res]=await Promise.all([loadPyodide({indexURL:new URL('/readers/python/',self.location.href).href}),fetch('/opensw/source.zip')]);
  if(!res.ok) throw Error();
  py.unpackArchive(await res.arrayBuffer(),'zip');
  py.FS.writeFile('input.'+extension,new Uint8Array(bytes));
  const drawing=extension==='SLDDRW';
  const part=extension==='SLDPRT';
  const skipped=py.runPython(drawing?'from convert import drawing\ndrawing()':part?'from convert import part\npart()':'from convert import assembly\nassembly()');
  const output=py.FS.readFile(drawing?'output.json':part?'output.step':'output.glb');
  self.postMessage({bytes:output.buffer,skipped:Number(skipped)},[output.buffer]);
 }catch{self.postMessage({error:true})}
};
