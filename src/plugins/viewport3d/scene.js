import {createCapsuleMannequin} from 'character-mannequin';
import {bindCharacterInput} from '../../../api/control.js';
import {createModelPoseRig,MocapLocomotionAnimator} from '../../app/engine/animation/index.js';

function disposeTree(root) {
  const geometries=new Set(),materials=new Set();
  root.traverse(object=>{
    if(object.geometry)geometries.add(object.geometry);
    for(const material of Array.isArray(object.material)?object.material:[object.material])if(material)materials.add(material);
  });
  for(const geometry of geometries)geometry.dispose();for(const material of materials)material.dispose();
}

/** Framework viewport3d plugin: it owns and tears down all scene resources. */
export function createPhysioScenePlugin({inputRoot=null,inputEngine=null,isInputEnabled=()=>false,isControlling=()=>false}={}) {
  return Object.freeze({id:'physio-scene',requires:{scopes:['physics'],apis:['physio','display']},activate({viewport,apis,signal,defer}){
    const {THREE,scene,camera,canvas}=viewport,session=apis.physio,display=apis.display;
    const world=new THREE.Group();world.name='PhysioStudioScene';scene.add(world);
    const rendered=new Map();let selection=null,selectedId=null,input=null,offDisplay=()=>{},activePointer=null,body=null;
    let head=null,neck=null,eyes=[],originalHeadScale=null,cachedEyeLocal=null,disposed=false;
    defer(()=>{
      if(disposed)return;disposed=true;
      cancelGrab();setFirstPerson(false);
      input?.dispose();offDisplay();selection?.removeFromParent();
      if(selection)disposeTree(selection);
      for(const record of rendered.values()) {record.mesh.removeFromParent();disposeTree(record.mesh);if(record.rope){record.rope.removeFromParent();disposeTree(record.rope);}}
      rendered.clear();world.removeFromParent();disposeTree(world);body?.skeleton?.dispose();
    });
    camera.position.set(2.5,2.35,4.8);camera.lookAt(0,.92,0);
    world.add(new THREE.HemisphereLight(0xfaf7e4,0x5d5b40,2.05));
    const key=new THREE.DirectionalLight(0xfff6dd,2.4);key.position.set(3,6,5);world.add(key);
    const fill=new THREE.DirectionalLight(0xd1dcdb,1.15);fill.position.set(-4,2,-3);world.add(fill);
    const floor=new THREE.Mesh(new THREE.CircleGeometry(3.55,64),new THREE.MeshStandardMaterial({color:0x66654c,roughness:1,transparent:true,opacity:.20,depthWrite:false}));
    floor.rotation.x=-Math.PI/2;floor.position.y=-.008;world.add(floor);
    const grid=new THREE.GridHelper(6.5,26,0xaaa78a,0x777761);grid.position.y=.002;
    for(const material of Array.isArray(grid.material)?grid.material:[grid.material]){material.transparent=true;material.opacity=.24;material.depthWrite=false;}world.add(grid);
    // The compact editor pedestal is intentionally small. Extend its visual
    // floor during play so a level first-person view is not an empty horizon.
    // This is visual only: Physio still owns the actual infinite floor.
    const playFloor=new THREE.Mesh(new THREE.PlaneGeometry(160,160),new THREE.MeshStandardMaterial({color:0x454638,roughness:1,transparent:true,opacity:.58,depthWrite:false}));
    playFloor.rotation.x=-Math.PI/2;playFloor.position.y=-.016;playFloor.visible=false;world.add(playFloor);
    // Anti-aliased grid fades with distance rather than aliasing at the horizon.
    const playGrid=new THREE.Mesh(new THREE.PlaneGeometry(160,160),new THREE.ShaderMaterial({transparent:true,depthWrite:false,
      vertexShader:'varying vec3 vWorld; void main(){ vWorld=(modelMatrix*vec4(position,1.0)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.0); }',
      fragmentShader:'varying vec3 vWorld; void main(){ vec2 p=vWorld.xz*2.0; vec2 g=abs(fract(p-0.5)-0.5)/max(fwidth(p),vec2(0.0001)); float line=1.0-min(min(g.x,g.y),1.0); float fade=1.0-smoothstep(3.0,11.0,distance(cameraPosition.xz,vWorld.xz)); gl_FragColor=vec4(0.58,0.59,0.48,line*fade*0.27); }'}));
    playGrid.rotation.x=-Math.PI/2;playGrid.position.y=-.006;playGrid.visible=false;world.add(playGrid);
    let gameplayVisible=false,gridVisible=display.snapshot().gridVisible,animationGait=display.snapshot().animationGait;
    function setGameplay(value){gameplayVisible=!!value;playFloor.visible=gameplayVisible;playGrid.visible=gameplayVisible&&gridVisible;}
    const actor=new THREE.Group();actor.name='PhysioMannequin';world.add(actor);
    body=createCapsuleMannequin({THREE}).build();body.mesh.frustumCulled=false;
    const box=new THREE.Box3().setFromObject(body.group),size=box.getSize(new THREE.Vector3());
    const scale=1.75/size.y,baseY=-box.min.y*scale;body.group.scale.setScalar(scale);body.group.position.y=baseY;actor.add(body.group);
    actor.updateMatrixWorld(true);
    const rig=createModelPoseRig(actor);
    if(!rig)throw new Error('Не найдены кости манекена для mocap');
    const pose=new MocapLocomotionAnimator({root:actor,rig,groundAt:()=>0});
    head=body.group.getObjectByName('Head');neck=body.group.getObjectByName('neck');
    eyes=['Eye_L','Eye_R'].map(name=>body.group.getObjectByName(name)).filter(Boolean);
    function setFirstPerson(enabled){
      if(!head)return false;
      if(enabled&&!originalHeadScale){
        actor.updateMatrixWorld(true);
        originalHeadScale=head.scale.clone();
        if(eyes.length===2){
          const point=eyes[0].getWorldPosition(new THREE.Vector3()).add(eyes[1].getWorldPosition(new THREE.Vector3())).multiplyScalar(.5);
          cachedEyeLocal=point.applyMatrix4(head.matrixWorld.clone().invert());
        }
        head.scale.copy(originalHeadScale).multiplyScalar(.0001);head.updateMatrixWorld(true);
      }else if(!enabled&&originalHeadScale){
        head.scale.copy(originalHeadScale);head.updateMatrixWorld(true);originalHeadScale=null;cachedEyeLocal=null;
      }
      return !!originalHeadScale;
    }
    function cameraAnchors(){
      actor.updateMatrixWorld(true);
      const neckPoint=neck?.getWorldPosition(new THREE.Vector3())??null;
      let eyePoint=null;
      if(head&&originalHeadScale&&cachedEyeLocal){
        head.parent?.updateWorldMatrix(true,false);
        const local=new THREE.Matrix4().compose(head.position,head.quaternion,originalHeadScale);
        const world=head.parent?new THREE.Matrix4().multiplyMatrices(head.parent.matrixWorld,local):local;
        eyePoint=cachedEyeLocal.clone().applyMatrix4(world);
      }else if(eyes.length===2){
        eyePoint=eyes[0].getWorldPosition(new THREE.Vector3()).add(eyes[1].getWorldPosition(new THREE.Vector3())).multiplyScalar(.5);
      }
      return {neck:neckPoint,eye:eyePoint};
    }
    const collider=new THREE.Mesh(new THREE.CapsuleGeometry(.28,1.19,5,12),new THREE.MeshBasicMaterial({color:0xd5c773,wireframe:true,transparent:true,opacity:.58,depthWrite:false}));
    collider.name='PhysioActorCollider';collider.position.y=.875;collider.visible=false;actor.add(collider);
    const shadow=new THREE.Mesh(new THREE.CircleGeometry(.48,32),new THREE.MeshBasicMaterial({color:0x11120d,transparent:true,opacity:.19,depthWrite:false}));
    shadow.rotation.x=-Math.PI/2;shadow.position.y=.006;world.add(shadow);
    const pointer=new THREE.Vector2(),raycaster=new THREE.Raycaster(),plane=new THREE.Plane(),hitPoint=new THREE.Vector3(),normal=new THREE.Vector3();
    function makeRecord(id,entry){
      let geometry,material;
      if(entry.type==='sphere'){
        geometry=new THREE.SphereGeometry(entry.radiusM,32,20);material=new THREE.MeshStandardMaterial({color:0xb7a36f,roughness:.52,metalness:.08});
      } else if(entry.type==='box'){
        geometry=new THREE.BoxGeometry(...entry.halfExtentsM.map(v=>v*2));material=new THREE.MeshStandardMaterial({color:0xa9ada1,roughness:.76,metalness:.04});
      } else {
        geometry=new THREE.CapsuleGeometry(entry.radiusM,Math.max(.01,entry.heightM-2*entry.radiusM),6,18);
        material=new THREE.MeshStandardMaterial({color:0x867f64,roughness:.72,metalness:.08});
      }
      const mesh=new THREE.Mesh(geometry,material);mesh.userData.physioId=id;world.add(mesh);
      let rope=null;
      if(entry.type==='pendulumBag'){
        rope=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3()]),new THREE.LineBasicMaterial({color:0xa9a492,transparent:true,opacity:.75}));world.add(rope);
      }
      return {entry,mesh,rope};
    }
    function dropRecord(record){record.mesh.removeFromParent();disposeTree(record.mesh);if(record.rope){record.rope.removeFromParent();disposeTree(record.rope);}}
    function reconcile(){
      const current=new Map(session.getEntries().map(({id,entry})=>[id,entry]));
      for(const [id,record] of rendered)if(!current.has(id)||current.get(id)!==record.entry){dropRecord(record);rendered.delete(id);}
      for(const [id,entry] of current)if(!rendered.has(id))rendered.set(id,makeRecord(id,entry));
    }
    function updateSelection(id){
      if(selection){selection.removeFromParent();disposeTree(selection);selection=null;}
      selectedId=id;
      const record=rendered.get(id);if(record){selection=new THREE.BoxHelper(record.mesh,0xd9ca79);selection.material.transparent=true;selection.material.opacity=.86;world.add(selection);}
    }
    function sync(dt=0){
      reconcile();const snapshot=session.snapshot(),state=snapshot.actor;
      actor.position.set(...state.position);actor.rotation.y=state.rotationY;
      shadow.position.x=state.position[0];shadow.position.z=state.position[2];shadow.material.opacity=.19*Math.max(.2,1-state.position[1]*.45);
      const keys=session.controller.keys;
      const back=keys.has('KeyS')||keys.has('ArrowDown')||keys.has('down');
      const forward=keys.has('KeyW')||keys.has('ArrowUp')||keys.has('up');
      pose.update(dt,session.controller.physics.state,{crouching:state.crouching,prone:state.prone,
        running:keys.has('ShiftLeft')||keys.has('ShiftRight'),forcedGait:animationGait==='auto'?null:animationGait,
        cameraCoupled:session.controller.cameraCoupled,backwardInput:back&&!forward});
      for(const {entry,mesh,rope} of rendered.values()){
        const p=entry.body.position,q=entry.body.quaternion;mesh.position.set(p.x,p.y,p.z);mesh.quaternion.set(q.x,q.y,q.z,q.w);
        if(rope&&entry.anchorPosM){const anchor=entry.anchorPosM;const top=new THREE.Vector3(0,entry.heightM/2,0).applyQuaternion(mesh.quaternion).add(mesh.position);
          const a=rope.geometry.attributes.position;a.setXYZ(0,anchor.x,anchor.y,anchor.z);a.setXYZ(1,top.x,top.y,top.z);a.needsUpdate=true;rope.geometry.computeBoundingSphere();}
      }
      if(snapshot.selectedId!==selectedId || (snapshot.selectedId&&!selection))updateSelection(snapshot.selectedId);
      selection?.update();actor.updateMatrixWorld(true);
      for(const {mesh} of rendered.values())mesh.updateWorldMatrix(true,false);
    }
    offDisplay=display.subscribe(state=>{gridVisible=state.gridVisible;animationGait=state.animationGait;grid.visible=gridVisible;floor.visible=gridVisible;playGrid.visible=gameplayVisible&&gridVisible;collider.visible=state.colliderVisible;body.group.visible=state.characterVisible;});
    // Keyboard only drives the game while launched. Explicit panel buttons are
    // still usable as editor controls; the preview has its own touch buttons.
    input=bindCharacterInput({engine:inputEngine??session,target:canvas.ownerDocument.defaultView,root:inputRoot??canvas.ownerDocument,
      isEnabled:()=>session.running&&isInputEnabled(),checkPointerEnabled:false});
    function cancelGrab(){
      if(!activePointer)return false;
      const pointerId=activePointer.id;activePointer=null;
      try{session.endGrab();}catch{}
      try{if(canvas.hasPointerCapture?.(pointerId))canvas.releasePointerCapture(pointerId);}catch{}
      return true;
    }
    function setPointer(event){
      const rect=canvas.getBoundingClientRect();if(!rect.width||!rect.height)return false;
      let x=event.clientX,y=event.clientY;
      if(canvas.ownerDocument.pointerLockElement===canvas){
        // Locked events do not carry useful client coordinates. Pick through
        // the centre reticle, then integrate relative motion while dragging.
        x=activePointer?.screenX??rect.left+rect.width/2;
        y=activePointer?.screenY??rect.top+rect.height/2;
        if(activePointer&&event.type==='pointermove'){
          const dx=Number.isFinite(event.movementX)?THREE.MathUtils.clamp(event.movementX,-240,240):0;
          const dy=Number.isFinite(event.movementY)?THREE.MathUtils.clamp(event.movementY,-240,240):0;
          x=THREE.MathUtils.clamp(x+dx,rect.left,rect.right);
          y=THREE.MathUtils.clamp(y+dy,rect.top,rect.bottom);
          activePointer.screenX=x;activePointer.screenY=y;
        }
      }
      pointer.set((x-rect.left)/rect.width*2-1,-((y-rect.top)/rect.height)*2+1);
      raycaster.setFromCamera(pointer,camera);return true;
    }
    canvas.addEventListener('pointerdown',event=>{
      // In game a normal drag belongs to CineCam; Shift+drag picks objects.
      if(event.button!==0||activePointer||(isControlling()&&!event.shiftKey)||!setPointer(event))return;
      const hit=raycaster.intersectObjects([...rendered.values()].map(x=>x.mesh),false)[0];
      if(!hit)return;
      const id=hit.object.userData.physioId,point=hit.point;
      if(!session.beginGrab(id,[point.x,point.y,point.z]))return;
      normal.copy(camera.getWorldDirection(new THREE.Vector3()));plane.setFromNormalAndCoplanarPoint(normal,point);
      const rect=canvas.getBoundingClientRect();
      activePointer={id:event.pointerId,point:point.clone(),time:performance.now(),velocity:[0,0,0],
        screenX:rect.left+(pointer.x+1)*rect.width/2,screenY:rect.top+(1-pointer.y)*rect.height/2};
      try{canvas.setPointerCapture?.(event.pointerId);}catch{}event.preventDefault();event.stopImmediatePropagation();
    },{signal});
    canvas.addEventListener('pointermove',event=>{
      if(!activePointer||activePointer.id!==event.pointerId||!setPointer(event))return;
      if(raycaster.ray.intersectPlane(plane,hitPoint)){
        hitPoint.y=Math.max(.08,hitPoint.y);const now=performance.now(),dt=Math.max(.016,(now-activePointer.time)/1000);
        activePointer.velocity=[(hitPoint.x-activePointer.point.x)/dt,(hitPoint.y-activePointer.point.y)/dt,(hitPoint.z-activePointer.point.z)/dt];
        activePointer.point.copy(hitPoint);activePointer.time=now;session.moveGrab([hitPoint.x,hitPoint.y,hitPoint.z]);
      }
      event.preventDefault();event.stopImmediatePropagation();
    },{signal});
    function release(event){
      if(!activePointer||activePointer.id!==event.pointerId)return;
      // A stationary press does not throw using the last, stale mouse velocity.
      const velocity=event.type==='pointerup'&&performance.now()-activePointer.time<110?activePointer.velocity:null;
      activePointer=null;session.endGrab(velocity);event.preventDefault();event.stopImmediatePropagation();
    }
    for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,release,{signal});
    sync(0);
    return {api:Object.freeze({sync,grid,setGameplay,setFirstPerson,cameraAnchors,cancelGrab,clearInput:()=>input?.clear(),
      get obstacles(){return [...rendered.values()].map(record=>record.mesh);},get grabbing(){return !!activePointer;},
      get objectCount(){return rendered.size;},get mannequin(){return body.group;},get actor(){return actor;},
      get animation(){return pose.lastState;},get animationRig(){return rig;}})};
  }});
}
