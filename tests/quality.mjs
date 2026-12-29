// Run with node tests/quality.mjs. Wrist velocity differences in the chest frame,
// reported as mm per nominal 60 Hz frame (median, p95, max). Not a force metric.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createCapsuleMannequin} from 'character-mannequin';
import {createModelPoseRig,
  MocapLocomotionAnimator,measureSkinnedLowestPoint} from 'fws-physio/animation';
import {createLocomotionState} from 'fws-physio/engine';

function fixture({ground=false}={}){
  const body=createCapsuleMannequin({THREE}).build();
  const box=new THREE.Box3().setFromObject(body.group),scale=1.75/box.getSize(new THREE.Vector3()).y;
  body.group.scale.setScalar(scale);body.group.position.y=-box.min.y*scale;
  const root=new THREE.Group();root.add(body.group);root.updateMatrixWorld(true);
  const rig=createModelPoseRig(root);
  const animator=new MocapLocomotionAnimator({root,rig,groundAt:()=>0,measureLowestPoint:ground?measureSkinnedLowestPoint:null});
  const state=createLocomotionState();
  return {body,root,rig,animator,state};
}
function tick(f,n,options={},speed=0){
  const dt=1/60;f.state.moveVel.z=speed;
  for(let i=0;i<n;i++){
    f.root.position.z+=speed*dt;f.state.position.z=f.root.position.z;
    f.animator.update(dt,f.state,options);
  }
}
function localQ(f,name){return f.rig.bones.get(name).quaternion.clone();}
const f=fixture({ground:true});tick(f,30);const metrics={};
for(const mode of ['first','repeat','still','forward','strafe','turn','reverse','uneven']){
 if(mode==='repeat')tick(f,45);
 const times=[],jitter=[],speeds=[];let last=[],prev=[];
 for(let i=0;i<(mode==='first'||mode==='repeat'?60:240);i++){
  const dt=mode==='uneven'?[.011,.024,.017,.012][i%4]:1/60;
  const x=mode==='strafe'?1:0,z=mode==='reverse'?(i%60<30?1:-1):['forward','uneven'].includes(mode)?1:0;
  if(mode==='turn')f.root.rotation.y+=dt*2;
  f.root.position.x+=x*dt;f.root.position.z+=z*dt;Object.assign(f.state.moveVel,{x,z});
  const t=performance.now();f.animator.update(dt,f.state,{crouching:true});times.push(performance.now()-t);
  const chest=f.rig.bones.get('chest');
  for(const [j,side] of ['left','right'].entries()){
   const p=f.rig.bones.get(side+'Hand').getWorldPosition(new THREE.Vector3()).sub(chest.getWorldPosition(new THREE.Vector3())).applyQuaternion(chest.getWorldQuaternion(new THREE.Quaternion()).invert());
   if(last[j]){const v=p.clone().sub(last[j]).divideScalar(dt);if(i>35){speeds.push(v.length());jitter.push(v.clone().sub(prev[j]).length()*1000/60)}prev[j]=v}last[j]=p;
  }
 }
 const summary=a=>{a.sort((a,b)=>a-b);return [.5,.95,1].map(p=>+a[Math.floor(p*(a.length-1))].toFixed(3))};
 metrics[mode]={entry:+times[0].toFixed(2),ms:summary(times),jitter:summary(jitter),speed:summary(speeds)};
}
console.log(JSON.stringify(metrics,null,1));

assert(metrics.turn.jitter[2]<11);assert(metrics.strafe.jitter[2]<5);
assert(metrics.reverse.jitter[2]<5);assert(metrics.uneven.jitter[1]<1);
