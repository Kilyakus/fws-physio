// Movement-only retargeting for the Resonance gait. Source algorithms:
// POWER TRIP © 2026 Caleb Zinabu. See LICENSE-RESONANCE.txt.
import * as THREE from 'three';
import {formFor} from './forms.js';
import {createResonanceGait} from './gait.js';
import {createResonanceFooting} from './footing.js';
import {createResonanceMocap} from './mocap.js';

const RAD=180/Math.PI;
// An unarmed character rests evenly, regardless of the selected combat form.
const RELAXED_FOOT=Object.freeze({crouch:-.015,splay:0,lead:0,lean:0});
// Source rig proportions (Resonance characters/_lib/rig.js). Retarget the
// vertical pelvis motion using torso height, rather than stretching the
// source crouch by leg length on long-legged avatars.
const SOURCE_TORSO_HEIGHT=.16+.30+.48;
const SOURCE_SHOULDER_WIDTH=.27*2;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const node=(rig,name)=>rig?.bones?.get(name) ?? rig?.vrm?.humanoid?.getNormalizedBoneNode(name);
function measure(root,rig){
  const names=['hips','leftUpperLeg','rightUpperLeg','leftLowerLeg','rightLowerLeg','leftFoot','rightFoot'];
  const ns=Object.fromEntries(names.map(n=>[n,node(rig,n)]));
  if(names.some(n=>!ns[n])) return null;
  for(const n of ['head','leftUpperArm','rightUpperArm'])ns[n]=node(rig,n);
  const nodes=[...new Set([...Object.values(ns).filter(Boolean),...[...(rig.rest?.keys()??[])].map(name=>node(rig,name)).filter(Boolean)])];
  const saved=nodes.map(n=>[n,n.quaternion.clone(),n.position.clone()]);
  try {
    rig.reset();root.updateWorldMatrix(true,true);
    const p=Object.fromEntries(Object.entries(ns).filter(([,n])=>n).map(([n,b])=>[n,root.worldToLocal(b.getWorldPosition(new THREE.Vector3()))]));
    const length=(a,b)=>p[a].distanceTo(p[b]);
    const thigh=(length('leftUpperLeg','leftLowerLeg')+length('rightUpperLeg','rightLowerLeg'))/2;
    const shin=(length('leftLowerLeg','leftFoot')+length('rightLowerLeg','rightFoot'))/2;
    if(!(thigh>1e-6&&shin>1e-6))return null;
    const hipOffset=p.hips.y-(p.leftUpperLeg.y+p.rightUpperLeg.y)/2;
    const hipX=Math.abs(p.leftUpperLeg.x-p.rightUpperLeg.x)/2;
    const rest={};
    for(const side of ['left','right']) {
      const u=p[`${side}UpperLeg`],l=p[`${side}LowerLeg`],f=p[`${side}Foot`];
      const upper=Math.atan2(-(l.z-u.z),-(l.y-u.y));
      const lower=Math.atan2(-(f.z-l.z),-(f.y-l.y));
      rest[side]=[upper,lower-upper];
    }
    const legScale=(thigh+shin)/.86;
    const torsoScale=p.head&&p.head.y>p.hips.y?(p.head.y-p.hips.y)/SOURCE_TORSO_HEIGHT:legScale;
    const shoulderScale=p.leftUpperArm&&p.rightUpperArm?Math.abs(p.leftUpperArm.x-p.rightUpperArm.x)/SOURCE_SHOULDER_WIDTH:legScale;
    return {DIM:{hipY:p.hips.y,hipX,hipOffset,thigh,shin},hipZ:p.hips.z,mirror:p.leftUpperLeg.x>p.rightUpperLeg.x?-1:1,rest,
      torsoScale,footWidthScale:clamp(shoulderScale/legScale,.35,1.5)};
  } finally {for(const [n,q,pos] of saved){n.quaternion.copy(q);n.position.copy(pos);}root.updateWorldMatrix(true,true);}
}

/** Owns all gait and footing state for one character; never moves the host's root. */
export class ResonanceAnimator {
  constructor({root,rig,groundAt}) {
    this.root=root;this.rig=rig;this.info=measure(root,rig);
    if(!this.info)throw new Error('Resonance gait requires hips and both complete legs');
    const {DIM,hipZ,mirror}=this.info;
    this.group=new THREE.Group();this.vis=new THREE.Group();this.hips=new THREE.Group();
    this.group.add(this.vis);this.vis.scale.x=mirror;this.vis.add(this.hips);
    this.hips.position.set(0,DIM.hipY,hipZ);
    const leg=side=>{const hip=new THREE.Group(),knee=new THREE.Group(),ank=new THREE.Group();hip.position.set(side*DIM.hipX,-DIM.hipOffset,0);this.hips.add(hip);knee.position.y=-DIM.thigh;hip.add(knee);ank.position.y=-DIM.shin;knee.add(ank);return {hip,knee,ank};};
    this.R={hips:this.hips,legL:leg(-1),legR:leg(1)};
    this.player={group:this.group,moveVel:{x:0,z:0},walking:false,faceYaw:0};
    this.root.updateWorldMatrix(true,false);const scale=this.root.getWorldScale(new THREE.Vector3());
    if(Math.max(Math.abs(scale.x-scale.y),Math.abs(scale.z-scale.y))>Math.abs(scale.y)*.02) throw new Error('Non-uniform character scale is not supported by Resonance gait');
    this.scale=Math.abs(scale.y);if(!(this.scale>1e-8))throw new Error('Character scale is zero');
    this.gait=createResonanceGait({player:this.player,DIM,scale:this.scale,groundAt:groundAt??(()=>this.group.position.y)});
    this.footing=createResonanceFooting({player:this.player,DIM,gait:this.gait,scale:this.scale,footWidthScale:this.info.footWidthScale});
    this.mocap=createResonanceMocap(DIM,this.scale);
    this.lastGrounded=true;this.vy0=0;this.prevVy=0;this.landT=0;this.landAmt=0;this.landDur=this.mocap.MOCAP_LAND_T;this.stanceCrouch=0;this.agiDrop=0;
  }
  reset(){this.gait.releaseGait(this.player._gait);this.footing.releaseFooting();this.player._gait=null;this.landT=0;this.lastGrounded=true;this.vis.rotation.y=0;}
  /** `state` is the physical engine state. Values and world coordinates are in host units. */
  apply(basePose,dt,state,{clip=null,form='walk',combat=true}={}){
    const style=formFor(form), foot=combat?style.foot:RELAXED_FOOT;
    dt=clamp(Number.isFinite(dt)?dt:0,0,.1);
    this.root.updateWorldMatrix(true,false);this.root.matrixWorld.decompose(this.group.position,this.group.quaternion,this.group.scale);
    if(Number.isFinite(state.position?.y)) this.group.position.y=state.position.y;
    if(state.previewTreadmill && Number.isFinite(state.position?.x) && Number.isFinite(state.position?.z)) {
      this.group.position.x=state.position.x;this.group.position.z=state.position.z;
    }
    this.group.updateMatrixWorld(true);
    const vx=(state.moveVel?.x??0)+(state.vel?.x??0),vz=(state.moveVel?.z??0)+(state.vel?.z??0);
    const speed=Math.hypot(vx,vz),yaw=new THREE.Euler().setFromQuaternion(this.group.quaternion,'YXZ').y;
    const fwd=speed>1e-4?(vx*Math.sin(yaw)+vz*Math.cos(yaw))/speed:1;
    const right=speed>1e-4?(-vx*Math.cos(yaw)+vz*Math.sin(yaw))/speed:0;
    this.player.moveVel.x=state.moveVel?.x??0;this.player.moveVel.z=state.moveVel?.z??0;
    this.player.walking=!!state.walking;this.player.mocapClip=clip;this.player.faceYaw=yaw;
    // During a slowed jet-landing run-out, solve the same run cycle at the
    // original reference speed while advancing it in scaled time. This keeps
    // footfalls in step with the correspondingly slower world movement.
    const landingRate=state.flightLandingRunout?clamp(state.flightLandingRate||1,.01,1):1;
    const gaitSpeed=speed/landingRate;
    const g=this.gait.advanceGait(dt*landingRate,gaitSpeed,style.gait,fwd,right);
    const planted=!!state.grounded && speed<.15;
    this.stanceCrouch+=((planted?foot.crouch:0)-this.stanceCrouch)*Math.min(1,dt*8);
    const grounded=!!state.grounded;
    // Resonance's unarmed body lean follows velocity and smoothed acceleration.
    const ffx=Math.sin(yaw),ffz=Math.cos(yaw);
    const lf=this.player.moveVel.x*ffx+this.player.moveVel.z*ffz;
    const lr=this.player.moveVel.x*(-ffz)+this.player.moveVel.z*ffx;
    const af=grounded?clamp((g.ax*ffx+g.az*ffz)*.014,-.2,.2):0;
    const ar=grounded?clamp((g.ax*(-ffz)+g.az*ffx)*.011,-.2,.2):0;
    const lean=(lf>=0?lf*.024:.032*clamp(-lf/5,0,1))*style.gait.lean+(lf>=-.2?af:af*.35)+(state.pivotT>0?-.18:0)+(planted?foot.lean:0);
    const bank=lr*.018+ar;
    const blend=Math.min(1,dt*9);
    this.vis.rotation.x+=(lean-this.vis.rotation.x)*blend;
    this.vis.rotation.z+=(bank-this.vis.rotation.z)*blend;
    if(!grounded&&(this.lastGrounded||state.vy>this.prevVy+2))this.vy0=Math.max(0,state.vy);
    // A plain jump never twists the body: the studio keeps one grounded style,
    // so take-off only feeds the mocap air legs below.
    this.vis.rotation.y=0;
    if(grounded&&!this.lastGrounded){this.landDur=this.mocap.MOCAP_LAND_T/style.land.spring;this.landT=this.landDur;this.landAmt=clamp(.3+(state.landDip||0)*1.6,.3,1)*style.land.depth;}
    this.prevVy=state.vy??0;this.lastGrounded=grounded;
    const landU=1-this.landT/this.landDur;
    const land=this.landT>0?this.mocap.mocapLand(landU).drop*this.landAmt:0;
    const landPitch=this.landT>0?this.mocap.mocapLand(landU).pitch*this.landAmt*2:0;
    this.landT=Math.max(0,this.landT-dt);
    const {DIM,mirror,rest,hipZ}=this.info;
    const bob=grounded?this.gait.gaitHipOffset(g,style.gait):0;
    const B=grounded?g.body:null,w=B?g.w:0;
    this.hips.position.set(B?B.sway*w:0,DIM.hipY+bob+(this.stanceCrouch-land*.2-this.agiDrop)*this.info.torsoScale,hipZ+(B?B.surge*w:0));
    this.agiDrop*=1-Math.min(1,dt*8);
    this.hips.rotation.set((B?B.pitch*w:0)+landPitch,B?B.yaw*w:0,B?-B.roll*w:0,'XYZ');
    this.group.updateMatrixWorld(true);
    let legs;
    if(grounded){
      const lead=planted?foot.lead:0;
      const still=[-lead-land*.5,land*.95,lead-land*.35,land*.8];
      const splay=(planted?foot.splay:0)+land*(style.land.splay||0);
      const ga=g.w>0?this.gait.gaitLegs(g,fwd,right,this.R,this.vis):null;
      if(!ga)this.gait.releaseGait(g);
      // Anatomically adapted placements can be inside the original deadband;
      // use a smaller reach only while settling into a planted guard.
      const ia=g.w<1?this.footing.footingLegs(dt,this.R,this.vis,still,[-splay,splay],planted?{reach:.035}:undefined):null;
      if(!ia)this.footing.releaseFooting();
      g.inT=Math.min(1,(g.inT||0)+dt*7);const k=Math.max(g.inT,Math.min(1,dt*14));
      legs=[this.R.legL,this.R.legR].map((L,i)=>{
        const mix=j=>ga&&ia?ia[i][j]*(1-g.w)+ga[i][j]*g.w:(ga||ia)[i][j];
        const follow=(current,target)=>current+(target-current)*k;
        L.hip.rotation.x=follow(L.hip.rotation.x,mix(0));L.knee.rotation.x=follow(L.knee.rotation.x,mix(1));
        L.hip.rotation.z=follow(L.hip.rotation.z,mix(2));L.ank.rotation.x=follow(L.ank.rotation.x,mix(3));
        L.ank.rotation.y+=(((ia?.[i]?.[4]??0)*(1-g.w))-L.ank.rotation.y)*k;
        return [L.hip.rotation.x,L.knee.rotation.x,L.hip.rotation.z,L.ank.rotation.x,L.ank.rotation.y];
      });
    } else {
      this.gait.releaseGait(g);this.footing.releaseFooting();g.inT=0;
      let air,airSplay=.05,airRate=16;
      air=this.mocap.mocapAirLegs(this.mocap.airPhase(this.vy0,state.vy??0),this.vy0);
      const k=Math.min(1,airRate*dt);
      legs=[this.R.legL,this.R.legR].map((L,i)=>{
        L.hip.rotation.x+=(air[i*2]-L.hip.rotation.x)*k;L.knee.rotation.x+=(air[i*2+1]-L.knee.rotation.x)*k;
        L.hip.rotation.z+=((i?1:-1)*airSplay-L.hip.rotation.z)*k;L.ank.rotation.x+=(.45-L.ank.rotation.x)*k;
        return [L.hip.rotation.x,L.knee.rotation.x,L.hip.rotation.z,L.ank.rotation.x];
      });
    }
    const {hips:_baseHips,...baseBones}=basePose.bones;
    const bones={...baseBones};
    for(const [i,side] of ['left','right'].entries()){
      const [h,k,r,a,y=0]=legs[i];bones[`${side}UpperLeg`]=[(h-rest[side][0])*RAD,0,r*RAD*mirror];
      bones[`${side}LowerLeg`]=[(k-rest[side][1])*RAD,0,0];bones[`${side}Foot`]=[a*RAD,y*RAD*mirror,0];
    }
    if(B)bones.chest=[0,B.cyaw*w*RAD*mirror,-B.croll*w*RAD*mirror];
    // Relaxed, contralateral arm pendulum uses the distance-based gait phase.
    const intensity=clamp(gaitSpeed/(state.referenceSpeed||6.4),0,1.2);
    const rk=clamp((intensity-.52)/.44,0,1),runK=rk*rk*(3-2*rk);
    const sign=fwd<-.15?-.68:fwd<.25?.45:1;
    let swing=Math.sin(this.player.runPhase)*(.24+(.48-.24)*runK)*Math.min(intensity,1.15)*sign*style.run.pump;
    if(state.holsteredWalkArms && Number.isFinite(state.holsteredRunSpeed)){
      // Keep the very same opposing run-arm pendulum, at 60 percent of its amplitude.
      // Fade in/out with real speed so standing still never pumps the arms.
      const ri=clamp(state.holsteredRunSpeed/(state.referenceSpeed||6.4),0,1.2);
      const r=clamp((ri-.52)/.44,0,1),runWeight=r*r*(3-2*r);
      const moving=clamp(speed/Math.max(1e-6,state.holsteredWalkSpeed||0),0,1);
      swing=.6*Math.sin(this.player.runPhase)*(.24+(.48-.24)*runWeight)*Math.min(ri,1.15)*sign*style.run.pump*moving;
    }
    this.armSwing=swing;
    if(grounded){
      for(const [side,x] of [['left',-swing+.03],['right',swing+.03]]) {
        const prior=bones[`${side}UpperArm`];if(prior)bones[`${side}UpperArm`]=[x*RAD,prior[1],prior[2]];
        const elbow=bones[`${side}LowerArm`];if(elbow)bones[`${side}LowerArm`]=[(-.10-.26*runK)*RAD,elbow[1],elbow[2]];
      }
    }
    const visQ=new THREE.Quaternion().setFromEuler(this.vis.rotation);
    const hipQ=new THREE.Quaternion().setFromEuler(new THREE.Euler(this.hips.rotation.x,this.hips.rotation.y*mirror,this.hips.rotation.z*mirror,'XYZ'));
    const combined=visQ.clone().multiply(hipQ);
    // PoseRig consumes avatar-axis deltas, not local joint rotations. Each
    // lower leg must follow its thigh's *rotated* axes, and the ankle must
    // follow both thigh and shin. Using only the pelvis frame makes the
    // virtual IK and the real feet diverge, especially in crouches/rolls.
    const localQ=angles=>new THREE.Quaternion().setFromEuler(new THREE.Euler(...angles.map(v=>v/RAD),'YXZ'));
    const legParents={};for(const side of ['left','right']){
      const upper=localQ(bones[`${side}UpperLeg`]),lower=localQ(bones[`${side}LowerLeg`]);
      legParents[`${side}LowerLeg`]=combined.clone().multiply(upper);
      legParents[`${side}Foot`]=combined.clone().multiply(upper).multiply(lower);
    }
    for(const [name,angles] of Object.entries(bones)) {
      const parent=legParents[name]||combined;
      const e=new THREE.Euler().setFromQuaternion(parent.clone().multiply(localQ(angles)).multiply(parent.clone().invert()),'YXZ');
      bones[name]=[e.x*RAD,e.y*RAD,e.z*RAD];
    }
    const hipE=new THREE.Euler().setFromQuaternion(combined,'YXZ');
    const ordered={hips:[hipE.x*RAD,hipE.y*RAD,hipE.z*RAD],...bones};
    const pos=new THREE.Vector3(this.hips.position.x*mirror,this.hips.position.y,this.hips.position.z).applyQuaternion(visQ);
    const offsets={...basePose.offsets,hips:[pos.x,pos.y-DIM.hipY,pos.z-hipZ]};
    return {...basePose,bones:ordered,offsets};
  }
}
