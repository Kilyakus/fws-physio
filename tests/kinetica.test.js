import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from 'framework-preparatorio/kinetica';
import * as S from 'framework-preparatorio/kinetica/compat.js';
test('Spring IK shares the same constructors and data',()=>{
 for(const key of Object.keys(S))assert.strictEqual(K[key],S[key]);
 assert.equal(K.KineticaRig,S.SpringRig);assert.equal(K.createRig,S.createSpringIkRig);
});
const chain=()=>K.createChain({points:[[0,0,0],[1,0,0],[2,0,0]],iterations:20});
test('Fixed timestep, pinned anchor and link lengths',()=>{
 const a=chain(),b=chain();for(let i=0;i<60;i++)a.advance(1/60);for(let i=0;i<120;i++)b.advance(1/120);
 const p=a.positions();assert.deepEqual(p,b.positions());assert.deepEqual(p[0],[0,0,0]);assert.ok(p[2][1]<0);
 for(let i=1;i<p.length;i++)assert.ok(Math.abs(Math.hypot(...p[i].map((x,j)=>x-p[i-1][j]))-1)<.001);
});
test('Grab, capsule contact and release',()=>{
 const a=chain();a.setColliders([{a:[0,-1,-1],b:[0,-1,1],radius:.3}]);a.grab(1,[0,-1,0]);
 for(let i=0;i<50;i++)a.advance(1/60);const [x,y]=a.positions()[1];assert.ok(Math.hypot(x,y+1)>=.29999);a.release();a.reset();assert.deepEqual(a.positions()[1],[1,0,0]);
});
test('Clock guard, contact baseline, reset and invalid inputs',()=>{
 const a=chain();assert.equal(a.advance(10),8);assert.throws(()=>a.advance(NaN));assert.throws(()=>a.grab(0,[1,2,3]));assert.throws(()=>a.setGravity([Infinity,0,0]));assert.equal(K.contactDepth(2,1,.75),.25);
});
