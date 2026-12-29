import test from 'node:test';
import assert from 'node:assert/strict';
import {Quaternion,Vector3} from 'three';
import {rigidChain} from 'fws-physio/ragdoll';
const segment=(name,y)=>({name,origin:new Vector3(0,y,0),rotation:new Quaternion(),half:[.08,.16,.07],center:[0,-.16,0],mass:1});
for(const hz of [15,30,60,120])test(`Fixed substeps, support at ${hz} Hz`,()=>{
 const c=rigidChain([segment('a',1)],0);let count=0;
 for(let i=0;i<2*hz;i++)c.step(1/hz,0,()=>count++);
 assert.equal(count,240);assert(Math.abs(c.byName.a.body.position.y-.16)<.002);assert(c.byName.a.load>8&&c.byName.a.load<12);
});
test('Active motor is internal; passive hinge and end stops',()=>{
 const c=rigidChain([segment('a',3),{...segment('b',2.68),parent:'a',bounds:[0,1,0,0,0,0],axis:[1,0,0]}],-10);
 c.world.gravity.setZero();let peak=0;
 for(let i=0;i<60;i++)c.step(1/60,i<30?1:0,({b})=>b.target.setFromAxisAngle(new Vector3(1,0,0),1.4),({a,b})=>{
  const angle=2*Math.atan2(b.local.x,b.local.w);peak=Math.max(angle,peak);assert(angle>=0&&angle<=1.00001);assert(Math.abs(b.local.y)+Math.abs(b.local.z)<1e-7);
  assert(a.body.velocity.vadd(b.body.velocity).length()<1e-5);
 });assert(peak>.5);
});
