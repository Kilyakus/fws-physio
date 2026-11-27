import * as THREE from 'three';
import {clone as cloneSkeleton} from 'three/addons/utils/SkeletonUtils.js';

// Same material parameters are used by the previews and the actual PROP meshes.
export const PROP_COLORS=Object.freeze({box:0x6da4e5,sphere:0x83bbd7});
export const PHYSIO_PROP_COLORS=Object.freeze({box:0xa6a48c,sphere:0xc1b994});
export function makePropVisual(type,radius=.32,options={}){
 const palette=options.colors??options;
 const geometry=type==='box'?new THREE.BoxGeometry(radius*2,radius*2,radius*2):new THREE.SphereGeometry(radius,32,20);
 return new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:palette?.[type]??PROP_COLORS[type],roughness:.52,metalness:.1}));
}

/** Render three actual models with a shared three-quarter camera and alpha.
 * A separate scene prevents the stage/floor/grid or its fog from leaking into
 * the thumbnail. The renderer, original mannequin, and its materials remain
 * owned by the studio. */
export function makePhysioObjectPortraits({renderer,body,poseRig=null,posePreview=null,size=128,propColors=PROP_COLORS}){
 const scene=new THREE.Scene();
 scene.add(new THREE.HemisphereLight(0xeaf5ff,0x52677a,2.3));
 const key=new THREE.DirectionalLight(0xffffff,3.3);key.position.set(2,4,5);scene.add(key);
 const rim=new THREE.DirectionalLight(0x9ed5ff,1.2);rim.position.set(-3,2,-2);scene.add(rim);
 const originalTarget=renderer.getRenderTarget(),oldColor=renderer.getClearColor(new THREE.Color()),oldAlpha=renderer.getClearAlpha();
 let target;
 function capture(object,center,extent,direction=new THREE.Vector3(3,3,3)){
  const camera=new THREE.OrthographicCamera(-extent/2,extent/2,extent/2,-extent/2,.01,50);
  camera.position.copy(center).add(direction);camera.lookAt(center);camera.updateProjectionMatrix();
  scene.add(object);renderer.setRenderTarget(target);renderer.setClearColor(0x000000,0);renderer.clear(true,true,true);renderer.render(scene,camera);
  const pixels=new Uint8Array(size*size*4);renderer.readRenderTargetPixels(target,0,0,size,size,pixels);
  const canvas=document.createElement('canvas');canvas.width=canvas.height=size;const ctx=canvas.getContext('2d'),image=ctx.createImageData(size,size);
  for(let y=0;y<size;y++)image.data.set(pixels.subarray((size-1-y)*size*4,(size-y)*size*4),y*size*4);
  ctx.putImageData(image,0,0);scene.remove(object);return canvas.toDataURL('image/png');
 }
 let capsule,box,sphere;
 try{
  target=new THREE.WebGLRenderTarget(size,size,{format:THREE.RGBAFormat,depthBuffer:true});target.texture.colorSpace=renderer.outputColorSpace;
  body.group.updateMatrixWorld(true);
  capsule=cloneSkeleton(body.group);capsule.visible=true;
  posePreview?.(capsule);capsule.updateMatrixWorld(true);
  const head=poseRig?.bones?.get?.('head')??body.group.getObjectByName('Head'),center=head?.getWorldPosition(new THREE.Vector3())??new THREE.Vector3(0,1.5,0);center.y+=.07;
  const portrait=capture(capsule,center,.39,new THREE.Vector3(3,1.5,3));
  box=makePropVisual('box',.32,{colors:propColors});sphere=makePropVisual('sphere',.32,{colors:propColors});
  return {capsule:portrait,box:capture(box,new THREE.Vector3(),1.17),sphere:capture(sphere,new THREE.Vector3(),.92)};
 } finally{
  renderer.setRenderTarget(originalTarget);renderer.setClearColor(oldColor,oldAlpha);target?.dispose();
  capsule?.removeFromParent();const skeletons=new Set();capsule?.traverse(node=>{if(node.skeleton)skeletons.add(node.skeleton)});for(const skeleton of skeletons)skeleton.dispose();
  for(const mesh of [box,sphere]){mesh?.geometry.dispose();mesh?.material.dispose()}
 }
}
