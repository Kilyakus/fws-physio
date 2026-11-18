import * as THREE from 'three';
const node=(rig,name)=>rig?.bones?.get(name)??rig?.vrm?.humanoid?.getNormalizedBoneNode(name)??null;
const smooth=t=>{t=THREE.MathUtils.clamp(t,0,1);return t*t*(3-2*t)};
/** Locate only the vertices influenced by each actual foot/toe. Cache the
 * indices, not positions: shoes and the body may be skinned in one mesh. */
function footVertices(root,rig,side){
 const hum=rig?.vrm?.humanoid,foot=hum?.getRawBoneNode(side+'Foot')??node(rig,side+'Foot'),toe=hum?.getRawBoneNode(side+'Toes');
 if(!foot)return [];
 const descendants=new Set();foot.traverse(n=>descendants.add(n));if(toe)toe.traverse(n=>descendants.add(n));
 const result=[];root.traverse(mesh=>{
  if(!mesh.isSkinnedMesh||!mesh.skeleton||mesh.userData?.framingExclude)return;
  const pos=mesh.geometry?.attributes?.position,ind=mesh.geometry?.attributes?.skinIndex,weights=mesh.geometry?.attributes?.skinWeight;
  if(!pos||!ind||!weights)return;
  const wanted=new Set(mesh.skeleton.bones.map((b,i)=>descendants.has(b)?i:-1).filter(i=>i>=0));if(!wanted.size)return;
  const indices=[];for(let i=0;i<pos.count;i+=3){let influence=0;for(let k=0;k<4;k++)if(wanted.has(ind.getComponent(i,k)))influence+=weights.getComponent(i,k);if(influence>=.35)indices.push(i)}
  if(indices.length)result.push({mesh,pos,indices});
 });return result;
}
function lowestFoot(vertices){
 const p=new THREE.Vector3();let min=Infinity;
 for(const {mesh,pos,indices} of vertices){mesh.skeleton.update();for(const i of indices){p.fromBufferAttribute(pos,i);mesh.applyBoneTransform(i,p);p.applyMatrix4(mesh.matrixWorld);min=Math.min(min,p.y)}}
 return Number.isFinite(min)?min:null;
}
/** FBX contacts drive stance/swing; locked soles stay in the world. The
 * source animation still supplies the body, knee bend and swing trajectory. */
export class CrouchFooting {
 constructor({rig,root}){this.rig=rig;this.root=root;this.feet={left:{},right:{}};this.vertices={left:footVertices(root,rig,'left'),right:footVertices(root,rig,'right')};}
 soleHeight(side){return lowestFoot(this.vertices[side]??[]);}
 update({legs,dt=0,floor=0,groundAt,groundContext,allowPlant=true}){
  const result={};dt=THREE.MathUtils.clamp(Number.isFinite(dt)?dt:0,0,.1);this.root.updateMatrixWorld(true);
  const surface=(x,z)=>{const y=typeof groundAt==='function'?groundAt.call(groundContext,x,z,floor+.5):floor;return Number.isFinite(y)?floor+THREE.MathUtils.clamp(y-floor,-.35,.5):floor};
  for(const side of ['left','right']){
   const foot=node(this.rig,side+'Foot'),sample=legs?.[side];if(!foot||!sample)continue;
   const state=this.feet[side],raw=foot.getWorldPosition(new THREE.Vector3()),rawQ=foot.getWorldQuaternion(new THREE.Quaternion());
   const surfaceY=surface(raw.x,raw.z),touching=allowPlant&&(sample.contact??0)>=.5;
   if(touching){
    if(!state.lock){
     // Plant the actual sole, not the ankle joint. This also respects shoes,
     // differently sized rigs, and the height beneath this particular foot.
     const bottom=lowestFoot(this.vertices[side]);
     const shift=bottom==null?surfaceY-floor:THREE.MathUtils.clamp(surfaceY-bottom,-.15,.15);
     state.lock=raw.clone();state.lock.y+=shift;state.lockQ=rawQ.clone();state.enter=0;state.enterFrom=state.output?.position?.clone()??raw.clone();state.enterFromQ=state.output?.quaternion?.clone()??rawQ.clone();state.release=null;state.surface=surfaceY;
    }
    state.enter=Math.min(.10,(state.enter??0)+dt);
    const newSurface=surface(state.lock.x,state.lock.z);state.lock.y+=newSurface-state.surface;state.surface=newSurface;
    const w=smooth(state.enter/.10);result[side]={position:state.enterFrom.clone().lerp(state.lock,w),quaternion:state.enterFromQ.clone().slerp(state.lockQ,w)};
   }else{
    // Swing rides the surface under its animated target; if a step or an edge
    // is present it lands at that height rather than the central body's floor.
    raw.y+=surfaceY-floor;
    if(state.lock){state.release=(state.output?.position??state.lock).clone().sub(raw);state.releaseQ=state.output?.quaternion?.clone()??state.lockQ.clone();state.releaseT=0;state.lock=null;state.surface=null;}
    if(state.release){state.releaseT=Math.min(.12,(state.releaseT??0)+dt);const w=1-smooth(state.releaseT/.12);result[side]={position:raw.clone().addScaledVector(state.release,w),quaternion:rawQ.clone().slerp(state.releaseQ,w)};if(state.releaseT>=.12)state.release=null;}
    else result[side]={position:raw,quaternion:rawQ};
   }
   state.output=result[side];state.contact=touching;
  }
  return result;
 }
}
