// Movement preview using the same Resonance gait and airborne state as play.
// POWER TRIP © 2026 Caleb Zinabu. See LICENSE-RESONANCE.txt.
import * as THREE from 'three';
import {mocapData,mocapEntry} from '../mocap-catalog.js';
import {ResonanceAnimator} from './animator.js';

// One-shot previews include a short recovery back to the same grounded idle
// used after the action in play; otherwise the final tucked pose floats forever.
export function blendToIdle(from,to,u){
  const w=Math.max(0,Math.min(1,u)),d=THREE.MathUtils.degToRad;
  const rotation=angles=>new THREE.Quaternion().setFromEuler(new THREE.Euler(...(angles??[0,0,0]).map(d),'YXZ'));
  const bones={};for(const n of new Set([...Object.keys(from.bones??{}),...Object.keys(to.bones??{})])){
    const q=rotation(from.bones?.[n]).slerp(rotation(to.bones?.[n]),w),e=new THREE.Euler().setFromQuaternion(q,'YXZ');
    bones[n]=[e.x/d(1),e.y/d(1),e.z/d(1)];
  }
  const offsets={};for(const n of new Set([...Object.keys(from.offsets??{}),...Object.keys(to.offsets??{})])){
    const a=from.offsets?.[n]??[0,0,0],b=to.offsets?.[n]??[0,0,0];offsets[n]=[0,1,2].map(i=>(a[i]??0)+((b[i]??0)-(a[i]??0))*w);
  }
  return {...to,bones,offsets};
}

/** Lays the shared gait/animation solver over an in-place timeline of one clip. */
export class ResonancePreview {
  constructor({id,root,rig}) {
    this.id=id;this.root=root;this.rig=rig;this.entry=mocapEntry(id);
    this.clip={duration:this.entry.duration};this.time=0;this.lastTime=0;
    this.animator=new ResonanceAnimator({root,rig});this.pose=null;
    const dim=this.animator.info.DIM;
    this.speed=(mocapData(this.entry.mocapKind)?.speed||1)*(dim.thigh+dim.shin)*this.animator.scale;
  }
  advance(dt){const n=this.time+Math.max(0,dt);this.time=this.entry.loop?n%this.clip.duration:Math.min(this.clip.duration,n);}
  _frame(base,time,dt){
    const gait=this.entry.playback==='gait';
    const q=this.root.getWorldQuaternion(new THREE.Quaternion());
    const forward=new THREE.Vector3(0,0,1).applyQuaternion(q);forward.y=0;forward.normalize();
    const origin=this.root.getWorldPosition(new THREE.Vector3());
    const speed=gait?this.speed:0;
    const position={x:origin.x+forward.x*speed*time,y:origin.y,z:origin.z+forward.z*speed*time};
    const flight=gait?false:time<.55;
    const vy=flight?2.9*(1-2*Math.min(1,time/.55)):0;
    const state={position,previewTreadmill:true,grounded:gait||!flight,walking:this.entry.mocapKind==='walk',vy,
      moveVel:{x:forward.x*speed,z:forward.z*speed},vel:{x:0,z:0},landDip:.1};
    this.pose=this.animator.apply(base,dt,state,{clip:gait?this.entry.mocapKind:null});
  }
  apply(base,dt){
    const previous=this.time;const sought=Math.abs(previous-this.lastTime)>1e-8;
    this.advance(dt);const end=this.time;
    if(sought||end<previous){this.animator.reset();this.lastTime=0;this.pose=null;}
    if(!this.pose)this._frame(base,0,0);
    let t=this.lastTime;
    while(t<end-1e-9){const step=Math.min(1/60,end-t);t+=step;this._frame(base,t,step);}
    this.lastTime=end;
    return this.pose;
  }
}
