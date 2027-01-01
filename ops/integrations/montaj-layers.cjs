const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=process.argv[2]||__dirname+'/../../frontend/public/montaj';
const elements={},noop=()=>{},ctx=new Proxy({},{get:()=>noop});
const select=k=>elements[k]??={getContext:()=>ctx,clientWidth:800,clientHeight:600};
let data;
const box=vm.createContext({document:{querySelector:select,querySelectorAll:()=>[]},window:{addEventListener:noop},devicePixelRatio:1,requestAnimationFrame:()=>0,fetch:async()=>({ok:true,json:async()=>data})});
vm.runInContext(fs.readFileSync(root+'/view.js','utf8'),box);
(async()=>{
for(const [z,counts] of [[[-5,18,18,42],[1,3,4]],[[0,0.000001,30],[1,2,3]]]){
 data={dims:[10,10,50],parts:z.map(v=>[0,0,v,5,5,5])};
 await box.load(String(z.length));
 assert.equal(select('#layers').max,counts.length);
 counts.forEach((count,i)=>{
 select('#layers').value=i+1;box.draw();
 assert.equal(select('#status').textContent.split(' ')[0],String(count));
 });
 console.log(z,'OK');
}
for(const n of [3,1000,5000,10000]){
 data=n===3?{dims:[10,10,50],parts:[42,0,18].map(z=>[0,0,z,5,5,5])}:JSON.parse(fs.readFileSync(root+'/'+n+'.json'));
 await box.load(String(n));
 const steps=n===3?3:n/1000;
 assert.equal(select('#layers').max,steps);
 for(let i=1;i<=steps;i++){
 select('#layers').value=i;box.draw();
 assert.equal(select('#status').textContent.split(' ')[0].replaceAll('.',''),String(i*n/steps));
 }
 console.log(n,steps,'OK');
}
})().catch(e=>{console.error(e);process.exitCode=1});
