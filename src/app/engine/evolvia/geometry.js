import * as THREE from 'three';
import { createRadialProjector } from './hair.js';

/** Find the real skin/head rather than the hair, outline or face-overlay meshes. */
export function findHairTarget(root) {
  // The capsule is one skinned mesh, with exact index ranges per body part.
  // Never hide, split or substitute that shared mesh just to obtain a head.
  const capsuleParts=root?.userData?.__proceduralCapsuleMannequin?.parts;
  if(Array.isArray(capsuleParts)) {
    let mesh=null,bone=null;
    root.traverse(node=>{
      if(!mesh && node.isSkinnedMesh && node.geometry?.index && !node.userData?.hairPlugin)mesh=node;
      if(!bone && node.isBone && /^head$/i.test(node.name))bone=node;
    });
    const part=capsuleParts.find(item=>item.label==='Head' && item.bone==='Head');
    if(mesh && bone && part)return {head:mesh,body:mesh,bone,capsuleParts,headPart:part};
    return null;
  }
  const heads = [], bodies = [], bones = [];
  root?.traverse(node => {
    if (node.isBone && /(?:^head$|j_bip_c_head$|^head[_ .-]?bone$)/i.test(node.name)) bones.push(node);
    if (!node.isMesh || !node.geometry?.getAttribute('position') || node.userData?.hairPlugin ||
        node.userData?.faceBodyOutline || node.userData?.faceOverlayClone || node.userData?.wardrobePart || node.isOutline) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    const names = `${node.name} ${materials.map(m => m?.name || '').join(' ')}`;
    if (/face_00_skin/i.test(names)) heads.unshift(node);
    else if (/^head$/i.test(node.name)) heads.push(node);
    else if (/face.*skin|skin.*face|head.*skin/i.test(names)) heads.push(node);
    if (/body_00_skin/i.test(names)) bodies.unshift(node);
    else if (/^body$/i.test(node.name)) bodies.push(node);
  });
  const head = heads[0], body = bodies[0];
  let bone = bones[0];
  if (!bone && head?.skeleton) bone = head.skeleton.bones.find(item => /head/i.test(item.name));
  if (!bone || !head || !body) return null;
  return { head, body, bone };
}

/** Largest connected skin component; AB3 Head also includes eyes/teeth. */
export function largestConnectedSurface(vertices, indices) {
  if (!vertices?.length || !indices?.length || indices.length % 3) throw new Error('Нет поверхности головы.');
  const count = indices.length / 3, parents = Int32Array.from({ length:count }, (_,i) => i);
  function find(x) { while (parents[x] !== x) { parents[x] = parents[parents[x]]; x = parents[x]; } return x; }
  function union(a,b) { a=find(a); b=find(b); if(a!==b)parents[b]=a; }
  const seen = new Map();
  for (let i=0;i<indices.length;i++) {
    const at=indices[i]*3;
    if (at+2>=vertices.length) throw new Error('Некорректный индекс головы.');
    const key=`${Math.round(vertices[at]*1e5)},${Math.round(vertices[at+1]*1e5)},${Math.round(vertices[at+2]*1e5)}`;
    if(seen.has(key))union(Math.floor(i/3),seen.get(key)); else seen.set(key,Math.floor(i/3));
  }
  const areas=new Map();
  for(let t=0;t<count;t++) {
    const a=indices[t*3]*3,b=indices[t*3+1]*3,c=indices[t*3+2]*3;
    const ux=vertices[b]-vertices[a],uy=vertices[b+1]-vertices[a+1],uz=vertices[b+2]-vertices[a+2];
    const vx=vertices[c]-vertices[a],vy=vertices[c+1]-vertices[a+1],vz=vertices[c+2]-vertices[a+2];
    const area=.5*Math.hypot(uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx), id=find(t);
    areas.set(id,(areas.get(id)||0)+area);
  }
  let best=-1,maxArea=0;
  for(const [id,area] of areas)if(area>maxArea){best=id;maxArea=area;}
  if(best<0 || maxArea<.01)throw new Error('Не найдена кожа головы.');
  const result=[];
  for(let t=0;t<count;t++)if(find(t)===best)result.push(indices[t*3],indices[t*3+1],indices[t*3+2]);
  return {indices:new Uint32Array(result),area:maxArea,components:areas.size};
}

/** Select the skin of the head when a VRM stores its scalp in the body mesh.
 * Only triangles whose average skin weight belongs to the head bone (or one
 * of its descendants) are candidates; clothing and the neck are not guessed
 * from spatial proximity alone. */
export function headWeightedTriangles(mesh, headBone) {
  const geometry=mesh?.geometry, skinIndex=geometry?.getAttribute('skinIndex'), skinWeight=geometry?.getAttribute('skinWeight');
  const positions=geometry?.getAttribute('position'), bones=mesh?.skeleton?.bones;
  if(!headBone || !positions || !skinIndex || !skinWeight || !bones?.length)return new Uint32Array();
  const headIndices=new Set();
  bones.forEach((bone,index)=>{
    for(let node=bone;node;node=node.parent)if(node===headBone){headIndices.add(index);break;}
  });
  if(!headIndices.size)return new Uint32Array();
  const weights=new Float32Array(positions.count);
  for(let vertex=0;vertex<positions.count;vertex++)for(let k=0;k<4;k++)
    if(headIndices.has(skinIndex.getComponent(vertex,k)))weights[vertex]+=skinWeight.getComponent(vertex,k);
  const index=geometry.index,count=index?.count ?? positions.count,result=[];
  for(let i=0;i+2<count;i+=3) {
    const a=index?index.getX(i):i,b=index?index.getX(i+1):i+1,c=index?index.getX(i+2):i+2;
    if((weights[a]+weights[b]+weights[c])/3>=.5)result.push(a,b,c);
  }
  return new Uint32Array(result);
}

function bakeMesh(mesh, transform, withNormals=false) {
  const geometry=mesh.geometry, source=geometry.getAttribute('position'), sourceNormals=geometry.getAttribute('normal');
  if(!source || (withNormals && !sourceNormals))throw new Error('В модели нет геометрии или нормалей головы.');
  mesh.updateWorldMatrix(true,false);
  mesh.skeleton?.update();
  const matrix=new THREE.Matrix4().multiplyMatrices(transform,mesh.matrixWorld);
  const normalMatrix=new THREE.Matrix3().getNormalMatrix(matrix);
  const vertices=new Float32Array(source.count*3), normals=withNormals?new Float32Array(source.count*3):null;
  const point=new THREE.Vector3(), normal=new THREE.Vector3(), skinNormal=new THREE.Vector4();
  for(let i=0;i<source.count;i++) {
    mesh.getVertexPosition(i,point).applyMatrix4(matrix).toArray(vertices,i*3);
    if(normals) {
      skinNormal.set(sourceNormals.getX(i),sourceNormals.getY(i),sourceNormals.getZ(i),0);
      if(mesh.isSkinnedMesh && mesh.skeleton)mesh.applyBoneTransform(i,skinNormal);
      normal.set(skinNormal.x,skinNormal.y,skinNormal.z).applyNormalMatrix(normalMatrix).normalize().toArray(normals,i*3);
    }
  }
  const sourceIndex=geometry.index,count=sourceIndex?.count ?? source.count;
  if(count%3)throw new Error('Геометрия содержит неполные треугольники.');
  const indices=new Uint32Array(count);
  for(let i=0;i<count;i++)indices[i]=sourceIndex?sourceIndex.getX(i):i;
  return {vertices,normals,indices};
}

function bodyPartForBone(name) {
  const key=String(name||'').toLowerCase();
  const side=/(?:_l|left|shoulderl|upper_arml|forearml|handl|thighl|shinl|footl)$/.test(key)?' L'
    :/(?:_r|right|shoulderr|upper_armr|forearmr|handr|thighr|shinr|footr)$/.test(key)?' R':'';
  if(/head|jaw|eye/.test(key))return 'Head';
  if(/neck/.test(key))return 'Neck shell';
  if(/shoulder|clavicle/.test(key))return `Shoulder cap${side}`;
  if(/upper_arm|upperarm/.test(key))return `Upper arm${side}`;
  if(/forearm|lower_arm/.test(key))return `Forearm${side}`;
  if(/hand|wrist|finger|thumb|point_|mid_|ring_|pink_/.test(key))return `Palm${side}`;
  if(/breast|upper.?chest/.test(key))return 'Upper chest';
  if(/lower.?chest/.test(key))return 'Rib cage';
  if(/spine/.test(key))return 'Waist';
  if(/hips|butt|pelvis/.test(key))return 'Pelvis';
  if(/thigh|upperleg|upper_leg/.test(key))return `Thigh${side}`;
  if(/shin|knee|lowerleg|lower_leg/.test(key))return `Shin${side}`;
  if(/foot|toe|ankle/.test(key))return `Foot${side}`;
  return 'Rib cage';
}

function createBodyCollision(headData, headIndices, bodyMesh, bodyData) {
  const vertices=new Float32Array(headData.vertices.length+bodyData.vertices.length);
  vertices.set(headData.vertices);vertices.set(bodyData.vertices,headData.vertices.length);
  const base=headData.vertices.length/3,groups=new Map([['Head',Array.from(headIndices)]]);
  const skinIndex=bodyMesh.geometry.getAttribute('skinIndex'),skinWeight=bodyMesh.geometry.getAttribute('skinWeight');
  const bones=bodyMesh.skeleton?.bones ?? [];
  for(let i=0;i<bodyData.indices.length;i+=3) {
    const scores=new Map();
    for(let j=0;j<3;j++)for(let k=0;k<4;k++) {
      const vertex=bodyData.indices[i+j],weight=skinWeight?.getComponent(vertex,k)||0;
      const bone=bones[skinIndex?.getComponent(vertex,k)||0];
      if(weight&&bone) {const part=bodyPartForBone(bone.name);scores.set(part,(scores.get(part)||0)+weight);}
    }
    let label='Rib cage',score=-1;
    for(const [part,value] of scores)if(value>score){label=part;score=value;}
    if(!groups.has(label))groups.set(label,[]);
    const group=groups.get(label);
    group.push(base+bodyData.indices[i],base+bodyData.indices[i+1],base+bodyData.indices[i+2]);
  }
  const indices=[],parts=[];
  for(const [label,values] of groups) {
    if(!values.length)continue;
    parts.push({label,start:indices.length,count:values.length});
    for(const value of values)indices.push(value);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(vertices,3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(indices),1));
  return {geometry,parts,localCoordinates:true};
}

/**
 * Bake the live, morphed/posed mesh without modifying it. Evolvia works in a
 * head-centred frame of height 2 looking toward -X. Morphia uses metres and
 * +Z, so the return value includes a transform back to the actual head bone.
 */
export function prepareMorphiaHairGeometry(root, target, overlayQuaternion) {
  if(target.capsuleParts)return prepareCapsuleHairGeometry(root,target,overlayQuaternion);
  const {head,body,bone}=target;
  root.updateMatrixWorld(true);head.skeleton?.update();body.skeleton?.update();
  const worldHead=bakeMesh(head,new THREE.Matrix4()), worldBody=bakeMesh(body,new THREE.Matrix4());
  const box=new THREE.Box3().setFromArray(worldHead.vertices), initialSize=box.getSize(new THREE.Vector3());
  // Akira and some other VRMs split the face and the back of the scalp into
  // different skinned meshes. Use the real body triangles weighted to the
  // head bone, but reject outliers far away from the measured face.
  const candidates=headWeightedTriangles(body,bone), safety=box.clone().expandByVector(initialSize.clone().multiplyScalar(.8));
  const scalpIndices=[],p0=new THREE.Vector3(),p1=new THREE.Vector3(),p2=new THREE.Vector3();
  for(let i=0;i<candidates.length;i+=3) {
    p0.fromArray(worldBody.vertices,candidates[i]*3);p1.fromArray(worldBody.vertices,candidates[i+1]*3);p2.fromArray(worldBody.vertices,candidates[i+2]*3);
    if(!safety.containsPoint(p0)||!safety.containsPoint(p1)||!safety.containsPoint(p2))continue;
    scalpIndices.push(candidates[i],candidates[i+1],candidates[i+2]);
    box.expandByPoint(p0).expandByPoint(p1).expandByPoint(p2);
  }
  const center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3());
  if(!(size.y>1e-5) || !Number.isFinite(size.y))throw new Error('Некорректный размер головы.');
  const radius=size.y/2;
  const rotation=root.getWorldQuaternion(new THREE.Quaternion()).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.PI/2));
  const worldFrame=new THREE.Matrix4().compose(center,rotation,new THREE.Vector3(radius,radius,radius));
  const toFrame=worldFrame.clone().invert();
  const headData=bakeMesh(head,toFrame,true),bodyData=bakeMesh(body,toFrame,true);
  const surface=largestConnectedSurface(headData.vertices,headData.indices);
  if(surface.indices.length<300)throw new Error('Поверхность головы слишком мала для разметки.');
  // Keep only the selected body's vertices in the scalp reference. The body
  // collision still owns the complete geometry, but an FBX may have 50k
  // unrelated torso vertices which should not be copied into every hair pool.
  const uniqueScalp=[...new Set(scalpIndices)],remap=new Map(uniqueScalp.map((id,index)=>[id,index]));
  const skinIndices=new Uint32Array(surface.indices.length+scalpIndices.length);
  skinIndices.set(surface.indices);const bodyBase=headData.vertices.length/3;
  for(let i=0;i<scalpIndices.length;i++)skinIndices[surface.indices.length+i]=bodyBase+remap.get(scalpIndices[i]);
  const inverse=overlayQuaternion.clone().invert(),point=new THREE.Vector3(),normal=new THREE.Vector3();
  const vertices=new Float32Array(headData.vertices.length+uniqueScalp.length*3),normals=new Float32Array(vertices.length);
  for(let i=0;i<headData.vertices.length;i+=3) {
    point.fromArray(headData.vertices,i).applyQuaternion(inverse).toArray(vertices,i);
    normal.fromArray(headData.normals,i).applyQuaternion(inverse).normalize().toArray(normals,i);
  }
  for(let i=0;i<uniqueScalp.length;i++) {
    const source=uniqueScalp[i]*3,destination=headData.vertices.length+i*3;
    point.fromArray(bodyData.vertices,source).applyQuaternion(inverse).toArray(vertices,destination);
    normal.fromArray(bodyData.normals,source).applyQuaternion(inverse).normalize().toArray(normals,destination);
  }
  let maxRadius=0;const scalpBounds=new THREE.Box3();
  for(const index of skinIndices) {
    point.fromArray(vertices,index*3);scalpBounds.expandByPoint(point);maxRadius=Math.max(maxRadius,point.length());
  }
  const bodyBounds=new THREE.Box3().setFromArray(bodyData.vertices);
  const projector=createRadialProjector(THREE,{vertices,vertexNormals:normals,triangleIndices:skinIndices,
    bodyBounds,headSize:size.clone().multiplyScalar(1/radius),outermost:true,orientOutward:true,fullSearch:false,nullOnMiss:true});
  // Fill only genuinely missing rays with an ellipsoid. The existing face and
  // head-weighted body skin remain exact; the patch also supplies collisions.
  const project=projector.project.bind(projector), extent=scalpBounds.getSize(new THREE.Vector3()).multiplyScalar(.5);
  projector.stats.syntheticRays=0;
  projector.project=(x,y,z,out=new Float64Array(6),offset=0)=>{
    const hit=project(x,y,z,out,offset);if(hit)return hit;
    const length=Math.hypot(x,y,z);if(!(length>1e-12))throw new Error('Нулевое направление разметки головы.');
    projector.stats.syntheticRays++;
    const dx=x/length,dy=y/length,dz=z/length;
    const ex=Math.max(.25,extent.x),ey=Math.max(.25,extent.y),ez=Math.max(.25,extent.z);
    const t=1/Math.sqrt(dx*dx/(ex*ex)+dy*dy/(ey*ey)+dz*dz/(ez*ez));
    let nx=dx*t/(ex*ex),ny=dy*t/(ey*ey),nz=dz*t/(ez*ez);const nl=Math.hypot(nx,ny,nz)||1;nx/=nl;ny/=nl;nz/=nl;
    out[0]=dx*t+nx*offset;out[1]=dy*t+ny*offset;out[2]=dz*t+nz*offset;out[3]=nx;out[4]=ny;out[5]=nz;
    return out;
  };
  const patch=new THREE.SphereGeometry(1,96,64), directions=patch.getAttribute('position'), patchIndex=patch.index;
  const patchVertices=new Float32Array(directions.count*3),patchNormals=new Float32Array(directions.count*3),sample=new Float64Array(6);
  for(let i=0;i<directions.count;i++) {
    projector.project(directions.getX(i),directions.getY(i),directions.getZ(i),sample);
    patchVertices.set(sample.subarray(0,3),i*3);patchNormals.set(sample.subarray(3,6),i*3);
  }
  const virtualIndices=[];
  for(let i=0;i<patchIndex.count;i+=3) {
    const a=patchIndex.getX(i),b=patchIndex.getX(i+1),c=patchIndex.getX(i+2);
    const x=directions.getX(a)+directions.getX(b)+directions.getX(c);
    const y=directions.getY(a)+directions.getY(b)+directions.getY(c);
    const z=directions.getZ(a)+directions.getZ(b)+directions.getZ(c);
    if(!project(x,y,z,sample))virtualIndices.push(a,b,c);
  }
  patch.dispose();
  const referenceVertices=new Float32Array(vertices.length+patchVertices.length),referenceNormals=new Float32Array(normals.length+patchNormals.length);
  referenceVertices.set(vertices);referenceVertices.set(patchVertices,vertices.length);
  referenceNormals.set(normals);referenceNormals.set(patchNormals,normals.length);
  const referenceIndices=new Uint32Array(skinIndices.length+virtualIndices.length);
  referenceIndices.set(skinIndices);
  const vertexBase=vertices.length/3;
  for(let i=0;i<virtualIndices.length;i++)referenceIndices[skinIndices.length+i]=vertexBase+virtualIndices[i];
  projector.reference={vertices:referenceVertices,normals:referenceNormals,indices:referenceIndices};
  // Compare the actual selected skin, not unrelated eye/mouth vertices or the
  // derived gap-filling patch. Rays at a seam can flip a few synthetic patch
  // triangles/normals from harmless float noise on a new application launch.
  const cacheMap=new Map(),cacheVertices=[],cacheNormals=[],cacheIndices=[];
  for(const source of skinIndices) {
    let id=cacheMap.get(source);
    if(id===undefined) {
      id=cacheMap.size;cacheMap.set(source,id);
      cacheVertices.push(vertices[source*3],vertices[source*3+1],vertices[source*3+2]);
      cacheNormals.push(normals[source*3],normals[source*3+1],normals[source*3+2]);
    }
    cacheIndices.push(id);
  }
  projector.cacheReference={vertices:new Float32Array(cacheVertices),normals:new Float32Array(cacheNormals),indices:new Uint32Array(cacheIndices)};
  projector.acceptRoot=(x,y,z)=>{projector.project(x,y,z,sample);return Math.hypot(sample[0],sample[1],sample[2])-Math.hypot(x,y,z)<.005;};
  projector.orientRootOutward=true;projector.collisionRadius=Math.max(maxRadius,extent.x,extent.y,extent.z)+.08;
  projector.stats.skinComponents=surface.components;projector.stats.skinArea=surface.area;
  projector.stats.bodyHeadTriangles=scalpIndices.length/3;
  projector.stats.virtualTriangles=virtualIndices.length/3;
  // Motion BVH uses the same stitched fallback patch in unrotated head space.
  const collisionVertices=new Float32Array(headData.vertices.length+patchVertices.length);
  collisionVertices.set(headData.vertices);
  for(let i=0;i<patchVertices.length;i+=3)point.fromArray(patchVertices,i).applyQuaternion(overlayQuaternion).toArray(collisionVertices,headData.vertices.length+i);
  const collisionIndices=new Uint32Array(surface.indices.length+virtualIndices.length);
  collisionIndices.set(surface.indices);
  for(let i=0;i<virtualIndices.length;i++)collisionIndices[surface.indices.length+i]=headData.vertices.length/3+virtualIndices[i];
  const collisionHead={vertices:collisionVertices};
  const collision=createBodyCollision(collisionHead,collisionIndices,body,bodyData);
  // The generated gap patch precedes the real body indices in the collision
  // BVH. Exclude it from compatibility, but retain exact original body
  // topology and normalized body-part ranges to detect real shape changes.
  const cacheParts=collision.parts.map(part=>({...part,
    start:part.start ? part.start-virtualIndices.length : 0,
    count:part.label==='Head' ? part.count-virtualIndices.length : part.count}));
  const cacheCollision={position:bodyData.vertices,index:bodyData.indices,parts:cacheParts};
  // group is only the geometry contract's frame; collisions are already local.
  const bodyContract={group:new THREE.Group(),mesh:head,meshes:[head,body],collision,cacheCollision,skeleton:head.skeleton};
  bone.updateWorldMatrix(true,false);
  const localFrame=bone.matrixWorld.clone().invert().multiply(worldFrame);
  return {body:bodyContract,projector,localFrame,head,bone,radius};
}

/** Bake the real head part of the one-piece mannequin, without changing it.
 * Collision uses the complete skinned body, in the same head-centred frame. */
export function prepareCapsuleHairGeometry(root,target,overlayQuaternion) {
  const {head:mesh,bone,capsuleParts:parts,headPart}=target;
  root.updateMatrixWorld(true);mesh.skeleton?.update();
  const index=mesh.geometry.index;
  if(!index || headPart.start<0 || headPart.count<3 || headPart.start+headPart.count>index.count)
    throw new Error('Не найдена поверхность головы капсульного персонажа.');
  const world=bakeMesh(mesh,new THREE.Matrix4()),box=new THREE.Box3(),point=new THREE.Vector3();
  for(let i=headPart.start;i<headPart.start+headPart.count;i++)
    box.expandByPoint(point.fromArray(world.vertices,index.getX(i)*3));
  const center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3());
  if(!(size.y>1e-5))throw new Error('Некорректный размер головы капсулы.');
  const radius=size.y/2;
  const rotation=root.getWorldQuaternion(new THREE.Quaternion()).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.PI/2));
  const frame=new THREE.Matrix4().compose(center,rotation,new THREE.Vector3(radius,radius,radius));
  const data=bakeMesh(mesh,frame.clone().invert(),true), inverse=overlayQuaternion.clone().invert();
  const mapping=new Map(),vertices=[],normals=[],indices=[],normal=new THREE.Vector3();
  for(let i=headPart.start;i<headPart.start+headPart.count;i++) {
    const source=index.getX(i);
    let mapped=mapping.get(source);
    if(mapped===undefined) {
      mapped=vertices.length/3;mapping.set(source,mapped);
      point.fromArray(data.vertices,source*3).applyQuaternion(inverse);
      normal.fromArray(data.normals,source*3).applyQuaternion(inverse).normalize();
      vertices.push(point.x,point.y,point.z);normals.push(normal.x,normal.y,normal.z);
    }
    indices.push(mapped);
  }
  const bodyBounds=new THREE.Box3().setFromArray(data.vertices);
  const projector=createRadialProjector(THREE,{vertices,vertexNormals:normals,triangleIndices:indices,
    part:headPart,bodyBounds,headSize:size.clone().multiplyScalar(1/radius),orientOutward:true});
  projector.orientRootOutward=true;
  let maxRadius=0;
  for(let i=0;i<vertices.length;i+=3)maxRadius=Math.max(maxRadius,Math.hypot(vertices[i],vertices[i+1],vertices[i+2]));
  projector.collisionRadius=maxRadius+.08;
  const collisionGeometry=new THREE.BufferGeometry();
  collisionGeometry.setAttribute('position',new THREE.BufferAttribute(data.vertices,3));
  collisionGeometry.setIndex(new THREE.BufferAttribute(data.indices,1));
  const collision={geometry:collisionGeometry,parts:parts.map(part=>({...part})),localCoordinates:true};
  const body={group:new THREE.Group(),mesh,meshes:[mesh],collision,skeleton:mesh.skeleton};
  bone.updateWorldMatrix(true,false);
  const localFrame=bone.matrixWorld.clone().invert().multiply(frame);
  return {body,projector,localFrame,head:mesh,bone,radius};
}
