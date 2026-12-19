const {createServer}=require('node:http');
// Loopback-only fixture. No real credentials or production resources.
const points = [-2,-.5,-1.3, 2,-.5,-1.3, 2,.5,-1.3, -2,.5,-1.3, -2,-.5,1.3, 2,-.5,1.3, 2,.5,1.3, -2,.5,1.3];
const indices = [0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,3,7,6,3,6,2,0,4,7,0,7,3,1,2,6,1,6,5];
const payload = Buffer.alloc(points.length * 4 + indices.length * 2);
points.forEach((point, i) => payload.writeFloatLE(point, i * 4));
indices.forEach((index, i) => payload.writeUInt16LE(index, points.length * 4 + i * 2));
const data = JSON.stringify({
  asset: {version: "2.0"}, scene: 0, scenes: [{nodes: [0]}], nodes: [{name: "Plate", mesh: 0}],
  meshes: [{primitives: [{attributes: {POSITION: 0}, indices: 1}]}],
  buffers: [{byteLength: payload.length}],
  bufferViews: [{buffer: 0, byteLength: points.length * 4}, {buffer: 0, byteOffset: points.length * 4, byteLength: indices.length * 2}],
  accessors: [{bufferView: 0, componentType: 5126, count: 8, type: "VEC3", min: [-2,-.5,-1.3], max: [2,.5,1.3]},
    {bufferView: 1, componentType: 5123, count: 36, type: "SCALAR"}],
});
const json = Buffer.from(data.padEnd(Math.ceil(data.length / 4) * 4));
const header = Buffer.alloc(20);
header.write("glTF"); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + json.length + payload.length, 8);
header.writeUInt32LE(json.length, 12); header.write("JSON", 16);
const chunk = Buffer.alloc(8); chunk.writeUInt32LE(payload.length); chunk.write("BIN", 4);
const model = Buffer.concat([header, json, chunk, payload]);
const file={file_id:'scx_visual',original_name:'Fixture plate.step',kind:'3d',created_at:'2026-12-10T09:30:00Z',content_type:'application/step',size_bytes:20226,status:'ready',visibility:'private',gltf_url:'/api/v1/test-fixture.glb'};
let active=true, googleEnabled=true;const audit=[];
createServer(async(req,res)=>{
const p=new URL(req.url,'http://127.0.0.1').pathname.replace(/^\/api\/v1/,'');
const role=/stellcodex_session=admin/.test(req.headers.cookie||'')?'admin':/stellcodex_session=member/.test(req.headers.cookie||'')?'member':null;
function ok(data,code=200){res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(data));}
if(p==='/auth/me')return ok(role?{authenticated:true,role,user:{id:role,email:role+'@example.test',full_name:role==='admin'?'Test Administrator':'Test Engineer',role,auth_provider:'local',is_active:true}}:{authenticated:false,role:null,user:null});
if(p==='/__qa/google' && req.method==='POST'){googleEnabled=new URL(req.url,'http://127.0.0.1').searchParams.get('status')==='on';return ok({googleEnabled});}
if(p==='/auth/google/start'){if(!googleEnabled)return ok({detail:'Test OAuth unavailable'},404);res.writeHead(302,{location:'https://accounts.google.com/o/oauth2/v2/auth'});return res.end();}
if(!role)return ok({detail:'Not signed in'},401);
if(p.startsWith('/admin')&&role!=='admin')return ok({detail:'Not allowed'},403);
if(p==='/admin/health')return ok({api:'ok',db:'ok',redis:'ok',worker:'ok',rq:'ok',storage:'ok',queue_depth:0,failed_jobs:0,checked_at:'2026-12-12T22:37:00Z'});
if(p==='/admin/users')return ok({items:[{id:'visual-member',email:'engineer@example.test',role:'member',is_suspended:!active,is_active:active,created_at:'2026-12-10T08:00:00Z'}]});
if(/^\/admin\/users\/visual-member\/(un)?suspend$/.test(p)){active=p.endsWith('/unsuspend');audit.push({id:String(audit.length),event_type:'admin.user.'+(active?'unsuspend':'suspend'),created_at:new Date().toISOString(),actor_user_id:'admin',data:{target_user_id:'visual-member'}});return ok({status:'ok'});}
if(p==='/admin/audit')return ok({items:audit});
if(p==='/projects')return ok([{id:'fixture-project',name:'Toolroom commissioning',created_at:'2026-12-10T09:30:00Z'}]);
if(p==='/files/upload'){let bytes=0; for await(const s of req)bytes+=s.length; if(bytes<500)return ok({detail:'No test file'},400);return ok(file);}
if(p==='/files')return ok({items:[file]});
if(p.endsWith('/status'))return ok({state:'succeeded'});
if(p.endsWith('/manifest'))return ok({model_id:'fixture',assembly_tree:[{id:'Plate',name:'Fixture plate',occurrence_id:'Plate',part_count:1,gltf_nodes:['Plate'],children:[]}]});
if(p==='/files/scx_visual')return ok(file);
if(p==='/test-fixture.glb'){res.writeHead(200,{'Content-Type':'model/gltf-binary'});return res.end(model);}
return ok({items:[],detail:'Isolated UI test fixture'});
}).listen(3091,'127.0.0.1');
