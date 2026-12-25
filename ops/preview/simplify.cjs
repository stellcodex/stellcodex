const fs = require("fs");
const {MeshoptSimplifier: simplify} = require("meshoptimizer");
async function run() {
  await simplify.ready;
  const stl = fs.readFileSync(process.argv[2]);
  const count = stl.readUInt32LE(80);
  if (!count || count > 3500000 || stl.length !== 84+50*count) throw Error("Invalid STL");
  if (count <= 80000) return fs.writeFileSync(1,stl);
  const positions = new Float32Array(count*9);
  const indices = new Uint32Array(count*3);
  const points = new Map();
  let size=0;
  for (let i=0; i<indices.length; ++i) {
    const pos=96+50*Math.floor(i/3)+12*(i%3);
    const x=stl.readFloatLE(pos),y=stl.readFloatLE(pos+4),z=stl.readFloatLE(pos+8);
    const key=x+','+y+','+z;
    let vertex=points.get(key);
    if (vertex === undefined) {
      vertex=size++;
      points.set(key,vertex);
      positions[vertex*3]=x; positions[vertex*3+1]=y; positions[vertex*3+2]=z;
    }
    indices[i]=vertex;
  }
  points.clear();
  const [out,error]=simplify.simplify(indices,positions.subarray(0,size*3),3,75000*3,0.02);
  if (out.length>240000 || !out.length) throw Error("Preview too complex");
  const result=Buffer.alloc(84+50*out.length/3);
  result.writeUInt32LE(out.length/3,80);
  for (let i=0;i<out.length;i++) {
    const offset=96+50*Math.floor(i/3)+12*(i%3);
    for (let j=0;j<3;j++) result.writeFloatLE(positions[out[i]*3+j],offset+j*4);
  }
  fs.writeFileSync(1,result);
}
run().catch(err=>{console.error(err.message); process.exitCode=1;});
