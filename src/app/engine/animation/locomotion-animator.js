import * as THREE from 'three';
import { CORE_BONES } from './pose-rig.js';
import {NaraDriver} from './nara/driver.js';
import { ResonanceAnimator } from './resonance/animator.js';
import { blendToIdle } from './resonance/preview.js';
import {clamp} from '../math/scalar.js';

const positionOf=(rig,name)=>rig?.bones?.get(name)??rig?.vrm?.humanoid?.getNormalizedBoneNode(name)??null;
const speedOf=s=>Math.hypot((s.moveVel?.x??0)+(s.vel?.x??0),(s.moveVel?.z??0)+(s.vel?.z??0));

/** Lowest sampled *skinned* vertex in world coordinates, not a static Box3.
 * Hosts can instead supply a more exact terrain/shoe-aware measurement. */
export function measureSkinnedLowestPoint(root,{step=16}={}) {
  if(!root?.traverse)return null;
  // SkinnedMesh updates its attached bindMatrixInverse in updateMatrixWorld,
  // not updateWorldMatrix. Refresh that inverse after the physical root moves.
  root.updateWorldMatrix(true,false);root.updateMatrixWorld(true);
  const p=new THREE.Vector3();let lowest=Infinity;
  root.traverse(mesh=>{
    if(!mesh.isSkinnedMesh || !mesh.skeleton || mesh.userData?.framingExclude)return;
    const position=mesh.geometry?.attributes?.position;if(!position)return;
    mesh.skeleton.update();
    for(let i=0;i<position.count;i+=Math.max(1,Math.floor(step)||1)){
      p.fromBufferAttribute(position,i);mesh.applyBoneTransform(i,p);p.applyMatrix4(mesh.matrixWorld);
      lowest=Math.min(lowest,p.y);
    }
  });
  return Number.isFinite(lowest)?lowest:null;
}

// Neutral arms and the unavailable-in-the-catalog prone/crawl fallback are
// procedural; do not label these as captured motion.
function neutralPose(signs){
  const left=signs?.left??1,right=signs?.right??-1;
  return {id:'idle',bones:{leftUpperArm:[0,0,-74*left],rightUpperArm:[0,0,-74*right],
    leftLowerArm:[-8,0,0],rightLowerArm:[-8,0,0],leftHand:[0,0,0],rightHand:[0,0,0]}};
}
function pronePose(signs,phase,moving){
  const left=signs?.left??1,right=signs?.right??-1;
  const wave=moving?Math.sin(phase*.75):0;
  return {id:'procedural-prone',bones:{hips:[90,0,0],spine:[-7,0,0],chest:[-5,0,0],neck:[-15,0,0],head:[-8,0,0],
    leftUpperArm:[-22+wave*24,0,-42*left],rightUpperArm:[-22-wave*24,0,-42*right],
    leftLowerArm:[-55-Math.max(0,wave)*15,0,0],rightLowerArm:[-55-Math.max(0,-wave)*15,0,0],
    leftUpperLeg:[-8-wave*20,0,-5],rightUpperLeg:[-8+wave*20,0,5],
    leftLowerLeg:[22+Math.max(0,wave)*25,0,0],rightLowerLeg:[22+Math.max(0,-wave)*25,0,0],
    leftFoot:[-10,0,0],rightFoot:[-10,0,0]}};
}
function ordered(pose){
  const bones={};for(const name of CORE_BONES)if(pose.bones?.[name])bones[name]=pose.bones[name];
  for(const [name,angle] of Object.entries(pose.bones??{}))if(!Object.hasOwn(bones,name))bones[name]=angle;
  return {...pose,bones};
}
export class MocapLocomotionAnimator {
  constructor({root,rig,groundAt,measureLowestPoint=measureSkinnedLowestPoint}={}) {
    if(!root?.updateWorldMatrix || !rig?.apply || !rig?.reset)throw new TypeError('Mocap animation needs a Three.js root and a PoseRig');
    this.root=root;this.rig=rig;this.groundAt=groundAt;this.measureLowestPoint=measureLowestPoint;
    this.resonance=new ResonanceAnimator({root,rig,groundAt});
    this.nara=null;
    this.crouchMix=0;this.proneMix=0;this.phase=0;
    this.previousRoot=null;
    this.lastState=Object.freeze({mode:'idle',sources:[],phase:0});
  }
  reset(){
    this.nara?.reset();this.resonance.reset();this.crouchMix=this.proneMix=this.phase=0;
    this.previousRoot=null;
    this.rig.reset();this.lastState=Object.freeze({mode:'idle',sources:[],phase:0});
  }
  update(delta,state,{crouching=false,prone=false,running=false,forcedGait=null,cameraCoupled=false,backwardInput=false}={}){
    if(!state?.position || !state?.moveVel || !state?.vel)throw new TypeError('A Physio locomotion state is required');
    if(forcedGait!=null&&!['walk','jog','run','sprint'].includes(forcedGait))throw new RangeError('Unknown captured gait');
    const current=this.root.getWorldPosition(new THREE.Vector3());
    // A teleport must not leave world-space foot locks at the old location.
    if(this.previousRoot&&current.distanceTo(this.previousRoot)>1)this.reset();
    this.previousRoot=current;
    const dt=clamp(Number.isFinite(delta)?delta:0,0,.1),grounded=!!state.grounded,speed=speedOf(state),moving=speed>.08;
    const wantCrouch=grounded&&crouching&&!prone,wantProne=grounded&&prone;
    const toward=(v,target,rate)=>clamp(v+clamp(target-v,-dt*rate,dt*rate),0,1);
    this.proneMix=toward(this.proneMix,wantProne?1:0,grounded?4:6);
    this.phase+=dt*8.5;

    const base=neutralPose(this.rig.signs);
    // Walking without Shift holds the captured walk. With Shift the original
    // Gait blending follows actual speed and leg length.
    const motionState={...state,walking:grounded&&!running&&!crouching&&!prone};
    const floor=Number.isFinite(state.groundY)?state.groundY:0;
    if(wantCrouch&&!this.nara)this.nara=new NaraDriver(this.root,this.rig);
    if(this.nara&&(wantCrouch||this.nara.active)&&grounded&&!prone){
      this.nara.step(dt,wantCrouch,floor);
      if(!wantCrouch&&this.nara.phase===0)this.nara.reset();
    }else this.nara?.reset();
    this.crouchMix=this.nara?.active?THREE.MathUtils.smoothstep(this.nara.phase,0,.38):0;
    const source=moving?'crouch-walk':'crouch-idle';
    let pose=this.crouchMix===1?base:this.resonance.apply(base,dt,motionState,{combat:false,clip:forcedGait});
    if(this.proneMix>0)pose=blendToIdle(pose,pronePose(this.rig.signs,this.phase,moving),this.proneMix);
    this.rig.apply(ordered(pose));

    const gait=this.resonance.player._gait,cycle=((gait?.cyc??0)%1+1)%1;
    // Respect the source heel-contact intervals: a running flight phase may
    // legitimately lift both feet, while a planted stride must touch ground.
    const gaitContact=!!(gait?.w>0&&(cycle<(gait.dutyF?.[0]??gait.duty)||
      (cycle+.5)%1<(gait.dutyF?.[1]??gait.duty)));
    if(this.crouchMix>0)this.nara.apply(this.crouchMix);
    if(grounded&&typeof this.measureLowestPoint==='function'){
      const isContact=wantCrouch||this.crouchMix>.01||this.proneMix>.01||!moving||gaitContact;
      const lowest=this.measureLowestPoint(this.root,{step:isContact?8:32});
      if(Number.isFinite(lowest)&&(isContact||lowest<floor))this.#adjustHipsY(floor-lowest);
    }
    this.root.updateWorldMatrix(true,true);

    const g=this.resonance.player._gait;
    // Match the actual gait's body-relative decomposition. A lateral/back
    // stride uses directional footwork, not a forward CMU clip.
    const yaw=new THREE.Euler().setFromQuaternion(this.resonance.group.quaternion,'YXZ').y;
    const vx=(state.moveVel.x??0)+(state.vel.x??0),vz=(state.moveVel.z??0)+(state.vel.z??0);
    const gaitInfo=Object.freeze({
      forward:moving?(vx*Math.sin(yaw)+vz*Math.cos(yaw))/speed:0,
      right:moving?(-vx*Math.cos(yaw)+vz*Math.sin(yaw))/speed:0,
      backwardWeight:g?.backW??0,strafeWeight:g?.strafeW??0,captured:wantCrouch||!!g?.mc,
    });
    const mode=wantProne?'prone-procedural':wantCrouch?source:!grounded?'mocap-jump':
      this.resonance.landT>0?'mocap-land':moving?(g?.mc?'mocap-gait':'directional-gait'):'idle';
    const sources=wantProne?[]:wantCrouch?['nara-motion',this.nara.matcher.state.clip]:!grounded||this.resonance.landT>0?['jump']:
      moving&&g?.mc?.W?g.mc.W.filter(([,weight])=>weight>1e-4).map(([clip,weight])=>({source:clip.src,weight})):[];
    this.lastState=Object.freeze({mode,sources,phase:wantCrouch?this.nara.matcher.cursor/60:g?.cyc??0,
      crouchMix:this.crouchMix,proneMix:this.proneMix,speed,grounded,gait:gaitInfo});
    return this.lastState;
  }
  #adjustHipsY(amount){
    if(!Number.isFinite(amount)||Math.abs(amount)<1e-8)return;
    const hips=positionOf(this.rig,'hips');if(!hips?.parent)return;
    hips.updateWorldMatrix(true,false);
    const target=hips.getWorldPosition(new THREE.Vector3());target.y+=amount;
    hips.position.copy(hips.parent.worldToLocal(target));hips.updateWorldMatrix(false,true);
  }
}
