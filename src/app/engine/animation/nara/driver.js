// Анимация приседа и подкрадывания: Nara Motion, Mateus-Az. Apache-2.0.
// https://github.com/Mateus-Az/nara-motion/tree/0d68cd70011d4cd627dd7264b7ff7136e3696755
// Nara owns pose selection, skeleton, contacts and IK. The host owns world travel.
import {leg} from "./src/motion/stance.js";
import {Bone,Group,Vector3,Quaternion,Euler,MathUtils} from 'three';
import {createBareRig} from './src/body/character.js';
import {createClearance} from './src/body/clearance.js';
import {createLibrary} from './src/motion/library.js';
import {createMatcher} from './src/motion/matcher.js';

import {bank} from './bank.js';
// Index once at module load. Keep the first rig ready for a cold C press.
let ready=createBareRig();
const library=createLibrary(...bank,ready);
// Exercise matcher and IK once against a private rig, not on the input frame.
function warm(){
 const r=createBareRig(),actor=new Group();r.model.position.y=1.633;actor.add(r.model);
 const m=createMatcher(library,actor,r),clearance=createClearance(r);
 m.reset();m.low=true;
 for(let i=0;i<3;i++){m.step(1/60,0,0,0);r.drive(1/60,false);clearance.step(1/60)}
}
warm();
const pos=n=>n.getWorldPosition(new Vector3()),rot=n=>n.getWorldQuaternion(new Quaternion());
const pairs=[['hips','Hips'],['spine','Spine'],['chest','Chest'],['neck','Neck'],['head','Head']];
for(const [side,s] of [['left','L'],['right','R']])for(const [a,b,c] of [
 ['Shoulder','Clavicle'],['UpperArm','UpperArm','LowerArm'],['LowerArm','Forearm','Hand'],['Hand','Hand'],
 ['UpperLeg','Thigh','LowerLeg'],['LowerLeg','Shin','Foot'],['Foot','Foot'],['Toes','Toe']])pairs.push([side+a,b+s,c&&side+c]);
export class NaraDriver{
 constructor(root,rig){
  this.root=root;this.target=rig;this.node=k=>rig.bones?.get(k)??rig.vrm?.humanoid?.getNormalizedBoneNode(k);
  this.actor=new Group();this.rig=ready??createBareRig();ready=null;const r=this.rig,B=r.bones;
  r.model.position.y=1.633;this.actor.add(r.model);this.actor.updateMatrixWorld(true);
  this.clearance=createClearance(r);
  rig.reset();root.updateWorldMatrix(true,true);
  const inv=rot(root).invert();this.map=[];
  // Convert between the source +Y long-bone convention and the target bind axes.
  for(const [name,source,child] of pairs){
   const n=this.node(name),b=B[source];if(!n||!b)continue;
   const bind=inv.clone().multiply(rot(n));
   let frame=rot(b);
   if(child&&this.node(child)){
    const dir=pos(this.node(child)).sub(pos(n)).applyQuaternion(inv).normalize();
    frame=new Quaternion().setFromUnitVectors(new Vector3(0,1,0).applyQuaternion(frame),dir).multiply(frame);
   }
   this.map.push({name,n,b,offset:frame.invert().multiply(bind)});
  }
  const length=(a,b,c)=>pos(a).distanceTo(pos(b))+pos(b).distanceTo(pos(c));
  this.scale=length(...['UpperLeg','LowerLeg','Foot'].map(k=>this.node('left'+k)))/length(B.ThighL,B.ShinL,B.FootL);
  // A second Nara chain uses the recipient's segment lengths. Its only
  // purpose is to keep the same world-space contact despite different tibias.
  this.chains=['left','right'].map((side,i)=>{
   const s=i?'R':'L',links=['UpperLeg','LowerLeg','Foot'].map(k=>this.map.find(m=>m.name===side+k));
   const [a,b,c]=links.map(m=>pos(m.n)),T=new Bone(),S=new Bone(),F=new Bone();
   T.add(S);S.add(F);S.position.y=b.distanceTo(a);F.position.y=c.distanceTo(b);
   return {s,links,T,joints:{['Thigh'+s]:T,['Shin'+s]:S,['Foot'+s]:F}};
  });

  this.arms=['L','R'].flatMap(s=>['Clavicle','UpperArm','Forearm','Hand'].map(k=>({
    node:B[k+s],a:new Quaternion(),b:new Quaternion()
  })));
  this.matcher=createMatcher(library,this.actor,r);this.active=false;
 }
 reset(){this.stillTime=0;this.lastHeading=null;this.filtered=false;this.active=false;this.previous=null;this.phase=0;this.matcher.host=null;this.clearance.reset()}
 step(dt,low,floor){
  const m=this.matcher,root=this.root,angle=new Euler().setFromQuaternion(rot(root),'YXZ').y;
  const end=pos(root).multiplyScalar(1/this.scale);
  if(!this.active){this.reset();m.reset(end.x,end.z,angle);this.active=true;this.previous=end;}
  const v=end.clone().sub(this.previous).multiplyScalar(1/Math.max(.00001,dt));
  // Hold the solved pose only after the last step lands. Compare against
  // the held root so even slow accumulated translation or yaw wakes it.
  const turn=angle-(this.lastHeading??angle);
  const resting=low&&this.phase===1&&Math.hypot(end.x-this.previous.x,end.z-this.previous.z)<1e-5
   &&Math.abs(Math.atan2(Math.sin(turn),Math.cos(turn)))<1e-5&&m.locks.every(l=>l.on);
  this.stillTime=resting?this.stillTime+dt:0;
  if(this.stillTime>=.2){this.floor=floor;return;}
  this.lastHeading=angle;
  m.low=low;
  const count=Math.max(1,Math.ceil(dt*60)),h=Math.max(.00001,dt/count);
  for(let i=1;i<=count;i++){
   const p=this.previous.clone().lerp(end,i/count);
   m.host={x:p.x,z:p.z,vx:v.x,vz:v.z};m.step(h,v.x,v.z,angle);
   this.rig.drive(h,false);
   this.clearance.step(h);
   // Filter in joint space, never in world space: yaw and root motion must
   // not drag hands behind. Include abrupt clearance corrections in the filter.
   const gain=-Math.expm1(-h/.022);
   for(const {node,a,b} of this.arms){
    if(!this.filtered){a.copy(node.quaternion);b.copy(a)}
    else {a.slerp(node.quaternion,gain);b.slerp(a,gain);node.quaternion.copy(b)}
   }
   this.filtered=true;
   for(const side of ['L','R'])this.rig.bones['Clavicle'+side].updateMatrixWorld(true);
  }
  this.previous=end;this.actor.updateMatrixWorld(true);
  this.phase=MathUtils.clamp(this.phase+(low?dt:-dt)/.52,0,1);
  this.floor=floor;
 }
 apply(weight){
  const hips=this.node('hips'),p=pos(this.rig.bones.Hips).multiplyScalar(this.scale);p.y+=this.floor;
  hips.position.lerp(hips.parent.worldToLocal(p),weight);
  for(const {n,b,offset} of this.map){
   const local=rot(n.parent).invert().multiply(rot(b)).multiply(offset).normalize();
   n.quaternion.slerp(local,weight);n.updateMatrixWorld(true);
  }
  const blend=MathUtils.smoothstep(this.phase,.38,.84);
  if(!blend)return;
  for(const [i,{s,links,T,joints}] of this.chains.entries()){
   const lock=this.matcher.locks[i];if(!lock?.at||lock.pitch===undefined)continue;
   const [thigh,shin,foot]=links,boot=rot(foot.b);
   const target=new Vector3(0,-.0703,.1331).applyQuaternion(boot).negate().add(lock.at).multiplyScalar(this.scale);
   target.y=pos(foot.b).y*this.scale+this.floor;
   T.position.copy(pos(thigh.n));T.updateMatrixWorld(true);
   leg(joints,s,target,boot,0,pos(shin.b).sub(pos(thigh.b)));
   for(const [j,m] of links.entries()){
    const goal=rot(m.n.parent).invert().multiply(rot(Object.values(joints)[j])).multiply(m.offset).normalize();
    m.n.quaternion.slerp(goal,blend);m.n.updateMatrixWorld(true);
   }
  }
 }
}
