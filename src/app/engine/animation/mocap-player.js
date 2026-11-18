import * as THREE from 'three';
import { mocapData, mocapEntry } from './mocap-catalog.js';

const DEG=180/Math.PI;
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
/** Linear interpolation; loops wrap smoothly and one-shots retain endpoints. */
export function sampleCurve(values,phase,loop=false) {
  if (!values?.length) return 0;
  const p=loop ? ((phase%1)+1)%1 : clamp(phase,0,1);
  const f=p*(loop ? values.length : values.length-1),i=Math.floor(f),t=f-i;
  const a=values[Math.min(i,values.length-1)]??0,b=values[loop?(i+1)%values.length:Math.min(i+1,values.length-1)]??a;
  return a+(b-a)*t;
}
function boneNode(rig,name){return rig?.bones?.get(name) ?? rig?.vrm?.humanoid?.getNormalizedBoneNode(name) ?? null;}
function segment(rig,a,b,fallback){
  const x=boneNode(rig,a),y=boneNode(rig,b);
  if(!x||!y)return fallback;
  x.updateWorldMatrix(true,false);y.updateWorldMatrix(true,false);
  const length=x.getWorldPosition(new THREE.Vector3()).distanceTo(y.getWorldPosition(new THREE.Vector3()));
  return Number.isFinite(length)&&length>1e-4?length:fallback;
}
function legAngles(rig,side,foot,phase,hipHeight){
  const upper=segment(rig,`${side}UpperLeg`,`${side}LowerLeg`,.45);
  const lower=segment(rig,`${side}LowerLeg`,`${side}Foot`,.45);
  const length=upper+lower,scale=length/(hipHeight || length);
  const forward=sampleCurve(foot.s,phase,true)*scale;
  const lift=Math.max(0,sampleCurve(foot.h,phase,true))*scale;
  const down=Math.max(.1*length,length-lift);
  const distance=clamp(Math.hypot(forward,down),Math.abs(upper-lower)+1e-4,length-1e-4);
  const upperOffset=Math.acos(clamp((upper*upper+distance*distance-lower*lower)/(2*upper*distance),-1,1));
  const knee=Math.PI-Math.acos(clamp((upper*upper+lower*lower-distance*distance)/(2*upper*lower),-1,1));
  const hip=-Math.atan2(forward,down)-upperOffset;
  const toe=sampleCurve(foot.toe,phase,true);
  return [hip*DEG,knee*DEG,clamp(toe*DEG-hip*DEG-knee*DEG,-75,75)];
}
function blendAngles(before,after,weight){return after.map((v,i)=>(before?.[i]??0)*(1-weight)+v*weight);}

/** Retargets source curves to the app's humanoid-angle pose API; it never moves root. */
export class MocapPlayer {
  constructor({id,rig,root}) {
    const entry=mocapEntry(id);if(!entry)throw new Error(`Unknown mocap animation: ${id}`);
    this.id=id;this.entry=entry;this.data=mocapData(entry.mocapKind);this.rig=rig;this.root=root;
    this.clip={duration:entry.duration};this.time=0;
    // Imported crouch motion is dimensionless and retargeted to the target
    // rig's leg lengths, just like the ordinary gait; no FBX is loaded at run time.
    this.legScale=this.entry.playback==='crouch'?(segment(rig,'leftUpperLeg','leftLowerLeg',.44)+segment(rig,'leftLowerLeg','leftFoot',.42))/(this.data.referenceLeg||.86):1;
  }
  advance(dt) {
    const d=Number.isFinite(dt)?(this.entry.playback==='crouch'?dt:Math.max(0,dt)):0,duration=this.clip.duration;
    this.time=this.entry.loop ? ((this.time+d)%duration+duration)%duration : Math.min(duration,this.time+d);
    return this.time;
  }
  apply(basePose,dt=0,shoulderMirror=0) {
    this.advance(dt);
    const pose={...basePose,bones:{...basePose.bones}},bones=pose.bones,data=this.data,kind=this.entry.mocapKind;
    const phase=clamp(this.time/(this.entry.sourceDuration||this.clip.duration),0,1);
    if(this.entry.playback==='crouch') {
      const rigSign=(this.rig?.signs?.left??1)<0?-1:1,n=data.offsets.length;
      const blend=clamp(Number.isFinite(shoulderMirror)?shoulderMirror:0,0,1);
      const frame=(((phase%1)+1)%1)*n,i=Math.floor(frame),j=(i+1)%n,u=frame-i;
      const qa=new THREE.Quaternion(),qb=new THREE.Quaternion(),ma=new THREE.Quaternion(),mb=new THREE.Quaternion(),e=new THREE.Euler();
      const opposite=name=>name.startsWith('left')?'right'+name.slice(4):name.startsWith('right')?'left'+name.slice(5):name;
      for(const [name,values] of Object.entries(data.channels)) {
        if(!values?.length)continue;
        qa.fromArray(values[i]);qb.fromArray(values[j]);
        if(rigSign<0){qa.y=-qa.y;qa.z=-qa.z;qb.y=-qb.y;qb.z=-qb.z;}
        qa.slerp(qb,u).normalize();
        if(blend>0){
          const other=data.channels[opposite(name)]??values;
          ma.fromArray(other[i]);mb.fromArray(other[j]);
          if(rigSign>0){ma.y=-ma.y;ma.z=-ma.z;mb.y=-mb.y;mb.z=-mb.z;}
          ma.slerp(mb,u).normalize();qa.slerp(ma,blend).normalize();
        }
        e.setFromQuaternion(qa,'YXZ');bones[name]=[e.x*DEG,e.y*DEG,e.z*DEG];
      }
      this.sampledLegs={};
      for(const side of ['left','right']){
        const a=data.legs[side][i],b=data.legs[side][j],other=side==='left'?'right':'left',c=data.legs[other][i],d=data.legs[other][j],sample={};
        for(const name of ['knee','foot'])sample[name]=[0,1,2].map(axis=>{
          const sign=axis===0?rigSign:1;
          const original=THREE.MathUtils.lerp(a[name][axis],b[name][axis],u)*sign;
          const mirrored=THREE.MathUtils.lerp(c[name][axis],d[name][axis],u)*(axis===0?-sign:sign);
          return THREE.MathUtils.lerp(original,mirrored,blend);
        });
        sample.contact=THREE.MathUtils.lerp(THREE.MathUtils.lerp(a.contact??0,b.contact??0,u),THREE.MathUtils.lerp(c.contact??0,d.contact??0,u),blend);
        this.sampledLegs[side]=sample;
      }
      const a=data.offsets[i],b=data.offsets[j];
      // Captured offsets are metres. PoseRig consumes root-local units, and
      // FBX model roots commonly have scale .01; convert without changing the
      // shared rig contract used by the other Resonance animations.
      this.root?.updateWorldMatrix(true,false);const scale=this.root?.getWorldScale(new THREE.Vector3())??new THREE.Vector3(1,1,1);
      pose.offsets={...pose.offsets,hips:[THREE.MathUtils.lerp(a[0],b[0],u)*this.legScale*rigSign*(1-2*blend)/Math.max(Math.abs(scale.x),1e-6),THREE.MathUtils.lerp(a[1],b[1],u)*this.legScale/Math.max(Math.abs(scale.y),1e-6),THREE.MathUtils.lerp(a[2],b[2],u)*this.legScale/Math.max(Math.abs(scale.z),1e-6)]};
    } else if(this.entry.playback==='gait') {
      const lp=phase,rp=(phase+.5)%1;
      for(const [side,foot,p] of [['left',data.left,lp],['right',data.right,rp]]) {
        const [hip,knee,ankle]=legAngles(this.rig,side,foot,p,data.hipH);
        bones[`${side}UpperLeg`]=[hip,0,0];bones[`${side}LowerLeg`]=[knee,0,0];bones[`${side}Foot`]=[ankle,0,0];
      }
      const channel=(o,k)=>sampleCurve(o?.[k],phase,true)*DEG;
      bones.hips=[channel(data.pelvis,'pitch')*.45,channel(data.pelvis,'yaw')*.55,channel(data.pelvis,'roll')*.55];
      bones.chest=[channel(data.chest,'pitch')*.45,channel(data.chest,'yaw')*.55,channel(data.chest,'roll')*.55];
    } else if(this.entry.playback==='jump') {
      const flight=.55;
      if(this.time<=flight) {
        const t=clamp(this.time/flight,0,1);
        for(const [bone,key] of [['leftUpperLeg','lt'],['leftLowerLeg','lk'],['rightUpperLeg','rt'],['rightLowerLeg','rk']]) bones[bone]=[sampleCurve(data.flight[key],t)*DEG,0,0];
      } else {
        const t=clamp((this.time-flight)/data.land.dur,0,1),drop=sampleCurve(data.land.drop,t),pitch=sampleCurve(data.land.pitch,t)*DEG;
        bones.leftUpperLeg=[-36*drop,0,0];bones.rightUpperLeg=[-36*drop,0,0];
        bones.leftLowerLeg=[72*drop,0,0];bones.rightLowerLeg=[72*drop,0,0];bones.spine=[pitch,0,0];
      }
    } else {
      const weight=Math.min(1,this.time/.08,(this.clip.duration-this.time)/.08);
      for(const [bone,key] of [['leftUpperLeg','lt'],['leftLowerLeg','lk'],['rightUpperLeg','rt'],['rightLowerLeg','rk'],['spine','sp']]) {
        bones[bone]=blendAngles(bones[bone],[sampleCurve(data.legs[key],phase)*DEG,0,0],Math.max(0,weight));
      }
      const first=data.e[0], last=data.e[data.e.length-1];
      const rotation=clamp((sampleCurve(data.e,phase)-first)/(last-first || 1),0,1)*360;
      const target=this.entry.rotation==='side'?[0,0,rotation]:[this.entry.rotation==='back'?rotation:-rotation,0,0];
      bones.hips=target;
    }
    return pose;
  }
}
