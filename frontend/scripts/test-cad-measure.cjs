const assert = require("node:assert/strict");
const fs = require("node:fs");
const { buildFeatureTopology, closedLoop, fitCircle, pickFeature, edgeAngle, distance, screenSegment } = require("../src/components/viewer/cadMeasure.ts");
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol, a+" != "+b);
const identity = p => p;
const project = p => [p[0]*10,p[1]*10];
// A triangulated flat square has four real boundary edges, not its diagonal.
const square=buildFeatureTopology([0,0,0, 10,0,0, 10,10,0, 0,10,0],[0,1,2,0,2,3]);
assert.equal(square.edges.length,4);
const corner=pickFeature(square,[0,1,2],identity,project,[0,0],"distance",10);
assert.equal(corner.kind,"vertex"); assert.deepEqual(corner.point,[0,0,0]);
const edge=pickFeature(square,[0,1,2],identity,project,[50,2],"edge",10);
assert.equal(edge.kind,"edge"); near(distance(...edge.edge),10);
assert.equal(pickFeature(square,[0,1,2],identity,project,[50,50],"edge",10),null);
const welded=buildFeatureTopology([0,0,0,10,0,0,10,10,0, 0,0,0,10,10,0,0,10,0],null);
assert.equal(welded.edges.length,4);
near(edgeAngle([[0,0,0],[1,0,0]],[[0,0,0],[0,1,0]]),90);
near(edgeAngle([[0,0,0],[1,0,0]],[[0,0,0],[-1,0,0]]),0);
near(screenSegment([3,2],[0,0],[6,0]).distance,2);
assert.equal(buildFeatureTopology([0,0,0,1,0,0,0,1,0],[0,1,8]),null);
// Annular surface: both rims are independently pickable, the triangulation is not.
const positions=[], indices=[], n=32;
for(const r of [5,10]) for(let i=0;i<n;i++){const a=i*2*Math.PI/n;positions.push(r*Math.cos(a)+20,r*Math.sin(a)+30,4);}
for(let i=0;i<n;i++){const j=(i+1)%n;indices.push(i,n+i,n+j,i,n+j,j);}
const annulus=buildFeatureTopology(positions,indices);
assert.equal(annulus.edges.length,2*n);
const ring=closedLoop(annulus,0),circle=fitCircle(ring);
assert.ok(circle); near(circle.center[0],20);near(circle.center[1],30);near(circle.center[2],4);
assert.ok(Math.abs(circle.radius-5)<1e-6||Math.abs(circle.radius-10)<1e-6);
const hole=pickFeature(annulus,[0,n,n+1],identity,project,[250,300],"diameter",12);
assert.equal(hole.kind,"circle");near(hole.circle.radius,5);
const centers=pickFeature(annulus,[0,n,n+1],identity,project,[300,300],"centers",12);
near(centers.circle.radius,10);
const tilted=Array.from({length:32},(_,i)=>{const a=i*2*Math.PI/32;return [8+3*Math.cos(a),20+3*Math.sin(a)/Math.sqrt(2),4+3*Math.sin(a)/Math.sqrt(2)];});
const c=fitCircle(tilted);near(c.radius,3);near(c.center[0],8);
assert.equal(fitCircle(tilted.map(([x,y,z])=>[2*x,y,z])),null);
assert.equal(fitCircle(tilted.slice(0,12)),null);
const canvas=fs.readFileSync(require("node:path").join(__dirname,"../src/components/viewer/ViewerCanvas.tsx"),"utf8");
for(const s of ["Görünüm yönü","Ön","Arka","Sol","Sağ","Üst","Alt","İzometrik","Tel kafes (ağ)","Ağ tabanlı · yaklaşık ölçüm","Çap / radyüs","Merkezler arası","OrthoView makeDefault"]) assert.ok(canvas.includes(s),s);
console.log("cad-measure: topology, snapping, rings, radius, angles, units and viewer wiring PASS");
