import * as THREE from 'three';
import { CORE_BONES } from './pose-rig.js';
import { MocapPlayer } from './mocap-player.js';
import { solveCrouchLegs, orientCrouchLegs, CROUCH_LATERAL_STRIDE } from './crouch-ik.js';
import { CrouchFooting } from './crouch-footing.js';
import { ResonanceAnimator } from './resonance/animator.js';
import { blendToIdle } from './resonance/preview.js';

const clamp=THREE.MathUtils.clamp;
const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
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
// procedural, as in Morphia; do not label these as captured motion.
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
function copyLegs(legs){
  if(!legs)return null;const out={};for(const side of ['left','right']){
    const s=legs[side];if(s)out[side]={knee:[...s.knee],foot:[...s.foot],contact:s.contact};
  }return out;
}
function blendLegs(a,b,t){
  if(!a||!b)return b;const out={};for(const side of ['left','right']){
    if(!a[side]||!b[side]){out[side]=b[side];continue;}
    out[side]={contact:b[side].contact};for(const n of ['knee','foot'])out[side][n]=b[side][n].map((v,i)=>THREE.MathUtils.lerp(a[side][n][i],v,t));
  }return out;
}

/**
 * Retarget Morphia's actual CMU gait/jump and sampled FBX crouches to a
 * humanoid PoseRig. Physics remains the sole owner of root position/rotation.
 *
 * update(dt, state, options) reads the Physio LocomotionState (position,
 * moveVel, vel, vy, grounded, groundY, landDip) and options {crouching,
 * prone, running}. The root must be positioned by the caller first. It only
 * writes bone transforms; a supplied ground sampler is in world metres.
 * `forcedGait` may be walk/jog/run/sprint for explicit selection, otherwise
 * the same source clips are blended by physical speed as in Morphia. Hosts
 * can also supply {cameraCoupled, backwardInput} for its reversed crouch walk.
 */
export class MocapLocomotionAnimator {
  constructor({root,rig,groundAt,measureLowestPoint=measureSkinnedLowestPoint}={}) {
    if(!root?.updateWorldMatrix || !rig?.apply || !rig?.reset)throw new TypeError('Mocap animation needs a Three.js root and a PoseRig');
    this.root=root;this.rig=rig;this.groundAt=groundAt;this.measureLowestPoint=measureLowestPoint;
    this.resonance=new ResonanceAnimator({root,rig,groundAt});
    this.crouchMix=0;this.proneMix=0;this.phase=0;this.crouchPlayer=null;this.captured=null;
    this.transition=null;this.footing=null;this.crouchStrideDirection=null;this.previousRoot=null;
    this.lastState=Object.freeze({mode:'idle',sources:[],phase:0});
  }
  reset(){
    this.resonance.reset();this.crouchMix=this.proneMix=this.phase=0;
    this.crouchPlayer=this.captured=this.transition=this.footing=this.crouchStrideDirection=this.previousRoot=null;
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
    this.crouchMix=toward(this.crouchMix,wantCrouch?1:0,grounded?4:6);
    this.proneMix=toward(this.proneMix,wantProne?1:0,grounded?4:6);
    this.phase+=dt*8.5;

    const base=neutralPose(this.rig.signs);
    // Walking without Shift holds the captured walk. With Shift the original
    // Resonance code blends walk/jog/run/sprint by real speed and leg length.
    const motionState={...state,walking:grounded&&!running&&!crouching&&!prone};
    let pose=this.resonance.apply(base,dt,motionState,{combat:false,clip:forcedGait});
    let legs=null,legScale=1,source=null;
    if(wantCrouch){
      const id=moving?'mocap-crouch-walk':'mocap-crouch-idle';
      if(this.crouchPlayer?.id!==id){
        if(this.captured)this.transition={from:this.captured.pose,legs:this.captured.legs,time:0};
        this.crouchPlayer=new MocapPlayer({id,root:this.root,rig:this.rig});
        this.footing=null;this.crouchStrideDirection=null;
      }
      let advance=dt*1.1;
      if(moving){
        const data=this.crouchPlayer.data,nominal=data.rootTravel*this.crouchPlayer.legScale/this.crouchPlayer.clip.duration;
        const vx=(state.moveVel.x??0)+(state.vel.x??0),vz=(state.moveVel.z??0)+(state.vel.z??0);
        // Morphia reverses the sampled crouch cycle for S while aiming and
        // eases the foot-path direction through sharp momentum changes.
        const reverse=!!cameraCoupled&&!!backwardInput,sign=reverse?-1:1;
        const target=Math.atan2(vx*sign,vz*sign),prior=this.crouchStrideDirection?.angle;
        const turn=Number.isFinite(prior)?Math.atan2(Math.sin(target-prior),Math.cos(target-prior)):0;
        const angle=Number.isFinite(prior)?prior+clamp(turn,-8*dt,8*dt):target;
        this.crouchStrideDirection={angle,moveVel:{x:Math.sin(angle),z:Math.cos(angle)}};
        const direction=this.crouchStrideDirection.moveVel;
        const local=new THREE.Vector3(direction.x,0,direction.z).applyQuaternion(this.root.getWorldQuaternion(new THREE.Quaternion()).invert());
        const stride=1-(1-CROUCH_LATERAL_STRIDE)*clamp(Math.abs(local.x),0,1);
        advance=dt*clamp(speed/Math.max(nominal*stride,.001),0,3)*sign;
      }
      let capturedPose=this.crouchPlayer.apply(base,advance);
      legs=copyLegs(this.crouchPlayer.sampledLegs);legScale=this.crouchPlayer.legScale;
      if(this.transition){
        this.transition.time=Math.min(.25,this.transition.time+dt);
        const t=smooth(this.transition.time/.25);
        capturedPose=blendToIdle(this.transition.from,capturedPose,t);legs=blendLegs(this.transition.legs,legs,t);
        if(t>=1)this.transition=null;
      }
      this.captured={pose:capturedPose,legs:copyLegs(legs),legScale};
      source=id.slice('mocap-'.length);
    } else if(this.captured&&this.crouchMix>0){
      legs=this.captured.legs;legScale=this.captured.legScale;
    }
    if(this.captured&&this.crouchMix>0)pose=blendToIdle(pose,this.captured.pose,this.crouchMix);
    if(this.crouchMix<=0&&!wantCrouch){this.captured=this.transition=this.footing=this.crouchStrideDirection=null;this.crouchPlayer=null;}
    if(this.proneMix>0)pose=blendToIdle(pose,pronePose(this.rig.signs,this.phase,moving),this.proneMix);
    this.rig.apply(ordered(pose));

    // Captured FBX foot targets are retargeted to the actual thigh/shin
    // lengths. Root translation stays physical, not the source FBX travel.
    const strideState=this.crouchStrideDirection??state;
    const strideWeight=this.transition?smooth(this.transition.time/.25):1;
    if(legs&&this.crouchMix>0&&this.proneMix<.99){
      const oriented=wantCrouch&&moving?orientCrouchLegs(legs,this.root,strideState,false,strideWeight):legs;
      solveCrouchLegs(this.rig,this.root,oriented,legScale,this.crouchMix*(1-this.proneMix));
    }
    const floor=Number.isFinite(state.groundY)?state.groundY:0;
    const gait=this.resonance.player._gait,cycle=((gait?.cyc??0)%1+1)%1;
    // Respect the source heel-contact intervals: a running flight phase may
    // legitimately lift both feet, while a planted stride must touch ground.
    const gaitContact=!!(gait?.w>0&&(cycle<(gait.dutyF?.[0]??gait.duty)||
      (cycle+.5)%1<(gait.dutyF?.[1]??gait.duty)));
    if(grounded&&typeof this.measureLowestPoint==='function'){
      const isContact=wantCrouch||this.crouchMix>.01||this.proneMix>.01||!moving||gaitContact;
      const lowest=this.measureLowestPoint(this.root,{step:isContact?8:32});
      if(Number.isFinite(lowest)&&(isContact||lowest<floor))this.#adjustHipsY(floor-lowest);
    }
    if(wantCrouch&&moving&&legs&&this.crouchMix>.98&&this.proneMix<.01){
      if(!this.footing)this.footing=new CrouchFooting({root:this.root,rig:this.rig});
      const oriented=orientCrouchLegs(legs,this.root,strideState,false,strideWeight);
      const targets=this.footing.update({legs:oriented,dt,floor,groundAt:this.groundAt});
      solveCrouchLegs(this.rig,this.root,oriented,legScale,this.crouchMix,targets);
      // Foot-lock IK can rotate a sole below the plane after the first floor
      // correction. Recheck the final skinned pose and lift only penetrations;
      // never snap a legitimately lifted foot down or move the physics root.
      if(typeof this.measureLowestPoint==='function'){
        const lowest=this.measureLowestPoint(this.root,{step:8});
        if(Number.isFinite(lowest)&&lowest<floor)this.#adjustHipsY(floor-lowest);
      }
    } else this.footing=null;
    this.root.updateWorldMatrix(true,true);

    const g=this.resonance.player._gait;
    // Match the actual gait's body-relative decomposition. A lateral/back
    // stride is Resonance's directional footwork, not a forward CMU clip.
    const yaw=new THREE.Euler().setFromQuaternion(this.resonance.group.quaternion,'YXZ').y;
    const vx=(state.moveVel.x??0)+(state.vel.x??0),vz=(state.moveVel.z??0)+(state.vel.z??0);
    const gaitInfo=Object.freeze({
      forward:moving?(vx*Math.sin(yaw)+vz*Math.cos(yaw))/speed:0,
      right:moving?(-vx*Math.cos(yaw)+vz*Math.sin(yaw))/speed:0,
      backwardWeight:g?.backW??0,strafeWeight:g?.strafeW??0,captured:!!g?.mc,
    });
    const mode=wantProne?'prone-procedural':wantCrouch?source:!grounded?'mocap-jump':
      this.resonance.landT>0?'mocap-land':moving?(g?.mc?'mocap-gait':'directional-gait'):'idle';
    const sources=wantProne?[]:wantCrouch?[source]:!grounded||this.resonance.landT>0?['jump']:
      moving&&g?.mc?.W?g.mc.W.filter(([,weight])=>weight>1e-4).map(([clip,weight])=>({source:clip.src,weight})):[];
    this.lastState=Object.freeze({mode,sources,phase:wantCrouch?(this.crouchPlayer?.time??0)/(this.crouchPlayer?.clip.duration??1):g?.cyc??0,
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
