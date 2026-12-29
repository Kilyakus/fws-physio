import * as THREE from 'three';
// Shorter lateral steps keep a crouched leg within its reachable range.
export const CROUCH_LATERAL_STRIDE = 0.65;
const node=(rig,name)=>rig?.bones?.get(name)??rig?.vrm?.humanoid?.getNormalizedBoneNode(name)??null;
const point=n=>n.getWorldPosition(new THREE.Vector3());
function aimBone(bone,current,desired){
 if(!bone?.parent||current.lengthSq()<1e-10||desired.lengthSq()<1e-10)return;
 const delta=new THREE.Quaternion().setFromUnitVectors(current.normalize(),desired.normalize());
 const world=delta.multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
 const inverseParent=bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
 bone.quaternion.copy(inverseParent.multiply(world)).normalize();bone.updateMatrixWorld(true);
}
/** Preserve each source foot target and knee bend, while solving for the
 * actual target avatar's thigh and shin lengths. This is visual skeletal IK;
 * the physical root and the animation's time are never changed. */
export function solveCrouchLegs(rig,root,legs,scale=1,weight=1,worldTargets=null,guideYaw=0){
 if(!legs||weight<=0)return;root.updateMatrixWorld(true);const rootQ=root.getWorldQuaternion(new THREE.Quaternion());
 for(const side of ['left','right']){
  const upper=node(rig,side+'UpperLeg'),lower=node(rig,side+'LowerLeg'),foot=node(rig,side+'Foot'),sample=legs[side];if(!upper||!lower||!foot||!sample)continue;
  const hip=point(upper),knee=point(lower),ankle=point(foot),L1=hip.distanceTo(knee),L2=knee.distanceTo(ankle);
  if(L1<1e-5||L2<1e-5)continue;
  const desired=(worldTargets?.[side]?.position??worldTargets?.[side])?.clone()??hip.clone().add(new THREE.Vector3(...sample.foot).multiplyScalar(scale).applyQuaternion(rootQ));
  desired.lerp(ankle,1-THREE.MathUtils.clamp(weight,0,1));
  const target=desired.clone().sub(hip),len=THREE.MathUtils.clamp(target.length(),Math.abs(L1-L2)+1e-5,L1+L2-1e-5);if(target.lengthSq()<1e-10)continue;target.normalize();
  const guide=new THREE.Vector3(...sample.knee).multiplyScalar(scale).applyQuaternion(rootQ);guide.addScaledVector(target,-guide.dot(target));
  if(guide.lengthSq()<1e-10){guide.copy(knee).sub(hip);guide.addScaledVector(target,-guide.dot(target));}
  if(worldTargets){
   // Keep the bend in the body's forward hemisphere even when the foot
   // travels across the hip-knee axis during a quick turn.
   const forward=new THREE.Vector3(Math.sin(guideYaw),0,Math.cos(guideYaw)).applyQuaternion(rootQ);
   forward.addScaledVector(target,-forward.dot(target));
   if(forward.lengthSq()>1e-8){forward.normalize();const minForward=.25*guide.length(),actual=guide.dot(forward);if(actual<minForward)guide.addScaledVector(forward,minForward-actual);}
  }
  if(guide.lengthSq()<1e-10)continue;guide.normalize();
  const along=(L1*L1-L2*L2+len*len)/(2*len),height=Math.sqrt(Math.max(0,L1*L1-along*along));
  // Intersect the two-link knee circle with the support plane. Choose the
  // outward branch so the resting knee does not fold across the other shin.
  if(sample.load>0&&height>1e-6){
   const down=new THREE.Vector3(0,-1,0);down.addScaledVector(target,-down.dot(target));
   if(down.lengthSq()>1e-6){
    down.normalize();
    const k=THREE.MathUtils.clamp((sample.kneeY-hip.y-target.y*along)/(height*down.y),-1,1);
    const out=new THREE.Vector3().crossVectors(target,down).normalize();
    const lateral=new THREE.Vector3(sample.sign,0,0).applyAxisAngle(new THREE.Vector3(0,1,0),guideYaw).applyQuaternion(rootQ);
    if(out.dot(lateral)<0)out.negate();
    guide.lerp(down.multiplyScalar(k).addScaledVector(out,Math.sqrt(1-k*k)),sample.load).normalize();
   }
  }
  const goalKnee=hip.clone().addScaledVector(target,along).addScaledVector(guide,height),goalFoot=hip.clone().addScaledVector(target,len);
  const footWorld=worldTargets?.[side]?.quaternion?.clone()??foot.getWorldQuaternion(new THREE.Quaternion());
  aimBone(upper,knee.sub(hip),goalKnee.clone().sub(hip));
  const k=point(lower),a=point(foot);aimBone(lower,a.sub(k),goalFoot.sub(k));
  if(foot.parent){const parent=foot.parent.getWorldQuaternion(new THREE.Quaternion()).invert();foot.quaternion.copy(parent.multiply(footWorld)).normalize();foot.updateMatrixWorld(true)}
 }
}

/** Orient the foot trajectory toward travel without turning the knee pole.
 * The FBX knee guide must stay in the avatar's anatomical forward direction;
 * rotating it sideways can flip the knee when the thigh crosses the target.
 * Backward playback already reverses phase. */
export function orientCrouchLegs(legs,root,state,reverse=false,weight=1){
 if(!legs||!root||!state)return legs;
 const v=new THREE.Vector3((state.moveVel?.x??0)+(state.vel?.x??0),0,(state.moveVel?.z??0)+(state.vel?.z??0));
 const speed=v.length();if(speed<.05)return legs;
 v.applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()).invert());if(reverse)v.multiplyScalar(-1);v.normalize();weight=THREE.MathUtils.clamp(weight,0,1);v.x*=weight;v.z=THREE.MathUtils.lerp(1,v.z,weight);
 const out={};for(const side of ['left','right']){const a=legs[side];if(!a)continue;const [x,y,z]=a.foot;out[side]={...a,foot:[x+z*v.x*CROUCH_LATERAL_STRIDE,y,z*v.z]};}
 return out;
}
