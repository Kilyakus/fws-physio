import {createCapsuleMannequin} from 'character-mannequin';
import {bindCharacterInput} from '../../../api/engine.js';
import {createModelPoseRig,MocapLocomotionAnimator} from '../../app/engine/animation/index.js';
import {CHARACTER_PROP_PARTS} from '../../app/engine/physics/index.js';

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
    const rendered=new Map();let selection=null,selectedId=null,input=null,offDisplay=()=>{},activePointer=null,pendingCharacter=null,emptyPress=null;
    let disposed=false,objectVisible=true,firstPerson=false,propCollidersVisible=display.snapshot().colliderVisible;
    defer(()=>{
      if(disposed)return;disposed=true;
      cancelGrab();setFirstPerson(false);
      if(!viewport.disposed && viewport.activeObject && [...rendered.values()].some(record=>record.mesh===viewport.activeObject))viewport.setActiveObject(null);
      input?.dispose();offDisplay();selection?.removeFromParent();
      if(selection)disposeTree(selection);
      for(const record of rendered.values()) {record.mesh.removeFromParent();disposeTree(record.mesh);if(record.rope){record.rope.removeFromParent();disposeTree(record.rope);}}
      rendered.clear();world.removeFromParent();disposeTree(world);
    });
    camera.position.set(2.5,2.35,4.8);camera.lookAt(0,.92,0);
    world.add(new THREE.HemisphereLight(0xfaf7e4,0x5d5b40,2.05));
    const key=new THREE.DirectionalLight(0xfff6dd,2.4);key.position.set(3,6,5);world.add(key);
    const fill=new THREE.DirectionalLight(0xd1dcdb,1.15);fill.position.set(-4,2,-3);world.add(fill);
    let animationGait=display.snapshot().animationGait;
    // The viewport environment owns the floor. Gameplay must never create a second grid.
    function setGameplay(){}
    function setFirstPerson(enabled){
      firstPerson=!!enabled;
      const snap=session.snapshot();
      if(snap.controlledKind==='character'){
        const rec=rendered.get(snap.controlledId),charHead=rec?.mesh.getObjectByName('Head');
        if(charHead){
          if(enabled&&!rec.headScale){rec.headScale=charHead.scale.clone();charHead.scale.copy(rec.headScale).multiplyScalar(.0001);charHead.updateMatrixWorld(true);}
          else if(!enabled&&rec.headScale){charHead.scale.copy(rec.headScale);charHead.updateMatrixWorld(true);rec.headScale=null;}
        }
        return true;
      }
      return true;
    }
    function cameraAnchors(){
      const snap=session.snapshot();
      if(snap.controlledKind==='character'){
        const rec=rendered.get(snap.controlledId);if(!rec)return {};
        rec.mesh.updateWorldMatrix(true,false);
        const neckPoint=rec.mesh.getObjectByName('neck')?.getWorldPosition(new THREE.Vector3())??null;
        const charEyes=['Eye_L','Eye_R'].map(name=>rec.mesh.getObjectByName(name)).filter(Boolean);
        const eyePoint=charEyes.length===2?charEyes[0].getWorldPosition(new THREE.Vector3()).add(charEyes[1].getWorldPosition(new THREE.Vector3())).multiplyScalar(.5):null;
        return {neck:neckPoint,eye:eyePoint};
      }
      return {};
    }
    // Compound collider wireframe from the shared anatomy table: the same
    // boxes as the actor physics proxy and the character prop.
    function makeCharacterColliderWireframe(height,fromGround){
      const wireGroup=new THREE.Group();
      const material=new THREE.LineBasicMaterial({color:0xd5c773,transparent:true,opacity:.85,depthWrite:false});
      const k=height/1.74;
      for(const [x,y,z,hx,hy,hz] of CHARACTER_PROP_PARTS){
        const edges=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(2*hx*k,2*hy*k,2*hz*k)),material);
        edges.position.set(x*k,(fromGround?y:y-.87)*k,z*k);edges.raycast=()=>{};wireGroup.add(edges);
      }
      return wireGroup;
    }
    // Relaxed standing pose (arms down) for character entities at rest.
    function applyNeutralArmPose(rig){
      if(!rig)return;const signs=rig.signs,left=signs?.left??1,right=signs?.right??-1;
      rig.apply({bones:{leftUpperArm:[0,0,-74*left],rightUpperArm:[0,0,-74*right],leftLowerArm:[-8,0,0],rightLowerArm:[-8,0,0],leftHand:[0,0,0],rightHand:[0,0,0]}});
    }
    const UP_Y=new THREE.Vector3(0,1,0);
    const shadow=new THREE.Mesh(new THREE.CircleGeometry(.48,32),new THREE.MeshBasicMaterial({color:0x11120d,transparent:true,opacity:.19,depthWrite:false}));
    shadow.rotation.x=-Math.PI/2;shadow.position.y=.006;world.add(shadow);
    const pointer=new THREE.Vector2(),raycaster=new THREE.Raycaster(),plane=new THREE.Plane(),hitPoint=new THREE.Vector3(),normal=new THREE.Vector3();
    function makeRecord(id,entry){
      if(entry.type==='character'){
        // Тот же манекен, что и игрок; тело — составной коллайдер по
        // анатомии Rephlexia: стоит неподвижно (нейтральная поза), падает
        // и катится от толчков. та же таблица рисует debug-wireframe.
        const group=new THREE.Group();group.userData.physioId=id;
        const built=createCapsuleMannequin({THREE,palette:{porcelain:'#e5e3cf',secondary:'#a6a88c',joint:'#4f5141',accent:'#c3c397',face:'#28291e'}}).build();
        const inner=built.group,height=entry.heightM??1.75;
        const box=new THREE.Box3().setFromObject(inner),size=box.getSize(new THREE.Vector3());
        const scale=height/size.y,baseY=-box.min.y*scale;
        inner.scale.setScalar(scale);inner.position.y=baseY-height/2;
        inner.traverse(object=>{object.userData.physioId=id;});
        if(built.mesh)built.mesh.frustumCulled=false;
        group.add(inner);world.add(group);
        // The rig's rest snapshot MUST be taken before the neutral pose is
        // applied: the animator resets to it on every frame, so capturing
        // it afterwards would bake the neutral arms into "rest" and apply
        // them twice (arms stuck out sideways). One rig per record, reused
        // for the animator while possessed and for the neutral pose at rest.
        const rig=createModelPoseRig(inner);
        applyNeutralArmPose(rig);
        // Selection box follows the POSED VISUAL bounds (neutral pose), not
        // the collider compound: measured against the mannequin, the part
        // boxes sat +6cm above the head, narrower than the shoulders, and
        // the toes poked outside the front face. Computed once here, in
        // the guaranteed neutral pose, in group-local space.
        group.updateMatrixWorld(true);
        const visBox=new THREE.Box3().setFromObject(built.mesh,true);
        if(!visBox.isEmpty())visBox.applyMatrix4(new THREE.Matrix4().copy(group.matrixWorld).invert());
        const selBox=visBox.isEmpty()?null:{size:visBox.getSize(new THREE.Vector3()),center:visBox.getCenter(new THREE.Vector3())};
        const boneExtents=computeBoneExtents(built.mesh);
        // Debug wireframe of the compound collider; lines never raycast.
        const colliderGroup=makeCharacterColliderWireframe(height,false);
        colliderGroup.name='PhysioCharacterCollider';
        colliderGroup.visible=propCollidersVisible;group.add(colliderGroup);
        return {entry,mesh:group,rope:null,collider:colliderGroup,rig,selBox,skinned:built.mesh,boneExtents};
      }
      if(entry.type==='lampPost'){
        // Static street lamp: pole + curved arm + head; collider boxes match
        // the physics compound (pole/base/head), origin at pole mid-height.
        const group=new THREE.Group();group.userData.physioId=id;
        const height=entry.heightM??3.4,half=height/2;
        const metal=new THREE.MeshStandardMaterial({color:entry.spec.color??0x3d4245,roughness:.48,metalness:.62});
        const dark=new THREE.MeshStandardMaterial({color:0x2b2e31,roughness:.55,metalness:.5});
        const poleTop=half-.55,poleBottom=-half+.24;
        const pole=new THREE.Mesh(new THREE.CylinderGeometry(.055,.075,poleTop-poleBottom,14),metal);
        pole.position.y=(poleTop+poleBottom)/2;group.add(pole);
        const base=new THREE.Mesh(new THREE.CylinderGeometry(.16,.21,.24,16),metal);
        base.position.y=-half+.12;group.add(base);
        const curve=new THREE.CatmullRomCurve3([
          new THREE.Vector3(0,poleTop,0),new THREE.Vector3(0,half-.26,0),
          new THREE.Vector3(.10,half-.09,0),new THREE.Vector3(.34,half-.06,0),new THREE.Vector3(.58,half-.06,0)]);
        group.add(new THREE.Mesh(new THREE.TubeGeometry(curve,20,.035,10),metal));
        const headMesh=new THREE.Mesh(new THREE.BoxGeometry(.6,.14,.24),dark);
        headMesh.position.set(.35,half-.08,0);group.add(headMesh);
        const bulb=new THREE.Mesh(new THREE.SphereGeometry(.075,16,12),
          new THREE.MeshStandardMaterial({color:0xfff2cf,emissive:0xffd98a,emissiveIntensity:1.4,roughness:.4}));
        bulb.position.set(.52,half-.19,0);group.add(bulb);
        group.traverse(object=>{object.userData.physioId=id;});
        world.add(group);
        const wireMaterial=new THREE.LineBasicMaterial({color:0xd5c773,transparent:true,opacity:.85,depthWrite:false});
        const colliderGroup=new THREE.Group();colliderGroup.name='PhysioLampCollider';
        for(const [sx,sy,sz,x,y,z] of [[.14,height,.14,0,0,0],[.32,.24,.32,0,-half+.12,0],[.6,.14,.24,.35,half-.08,0]]){
          const edges=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(sx,sy,sz)),wireMaterial);
          edges.position.set(x,y,z);edges.raycast=()=>{};colliderGroup.add(edges);
        }
        colliderGroup.visible=propCollidersVisible;group.add(colliderGroup);
        return {entry,mesh:group,rope:null,collider:colliderGroup};
      }
      let geometry,material;
      if(entry.type==='sphere'){
        geometry=new THREE.SphereGeometry(entry.radiusM,32,20);material=new THREE.MeshStandardMaterial({color:entry.spec.color??0xb7a36f,roughness:.52,metalness:.08});
      } else if(entry.type==='box'){
        geometry=new THREE.BoxGeometry(...entry.halfExtentsM.map(v=>v*2));material=new THREE.MeshStandardMaterial({color:entry.spec.color??0xa9ada1,roughness:.76,metalness:.04});
      } else {
        geometry=new THREE.CapsuleGeometry(entry.radiusM,Math.max(.01,entry.heightM-2*entry.radiusM),6,18);
        material=new THREE.MeshStandardMaterial({color:entry.spec.color??0x867f64,roughness:.72,metalness:.08});
      }
      const mesh=new THREE.Mesh(geometry,material);mesh.userData.physioId=id;world.add(mesh);
      let rope=null;
      if(entry.type==='pendulumBag'){
        rope=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3()]),new THREE.LineBasicMaterial({color:0xa9a492,transparent:true,opacity:.75}));world.add(rope);
      }
      return {entry,mesh,rope};
    }
    function dropRecord(record){record.mesh.removeFromParent();record.mesh.traverse(object=>{if(object.isSkinnedMesh)object.skeleton?.dispose?.();});disposeTree(record.mesh);if(record.rope){record.rope.removeFromParent();disposeTree(record.rope);}}
    function reconcile(){
      const current=new Map(session.getEntries().map(({id,entry})=>[id,entry]));
      for(const [id,record] of rendered)if(!current.has(id)||current.get(id)!==record.entry){dropRecord(record);rendered.delete(id);}
      for(const [id,entry] of current)if(!rendered.has(id))rendered.set(id,makeRecord(id,entry));
    }
    // Selection outline: an oriented box child of the entity mesh. For
    // characters it tracks the LIVE posed visual bounds every frame from
    // per-bone extents (record.boneExtents; record.selBox neutral bounds
    // seed the first frame); for props the body's LOCAL compound AABB.
    // it hugs at any tilt and follows movement/drags for free. (A mesh
    // BoxHelper measures the cached bind-pose bounds — ~3x too wide in
    // T-pose; a world AABB inflates badly whenever a dragged body tilts.)
    // Per-bone EXTREMAL VERTICES (dominant-bone assignment) in bind-matrix
    // space: for each bone, the verts furthest along 18 axis/diagonal
    // directions. The tracker in sync() transforms these actual verts by
    // the CURRENT bone matrices every frame: ~85 bones x <=18 verts ~=
    // sub-ms, versus ~15ms for the precise all-vertex bounds (measured:
    // 35,884 verts), which forced visibly laggy sampling. Actual verts
    // (not AABB corners) avoid the empty-corner overshoot that rotated
    // bone boxes showed at toes/hands (measured up to +7cm). Stored points
    // are the BLENDED positions in the dominant bone's neutral-pose space,
    // so the box is exact at neutral and only second-order blend-change
    // error (~1-3cm transient) remains at joints during animation.
    function computeBoneExtents(skinned){
      const geo=skinned.geometry,pos=geo?.attributes?.position,idx=geo?.attributes?.skinIndex,wgt=geo?.attributes?.skinWeight;
      if(!pos||!idx||!wgt)return null;
      const DIRS=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1],[1,1,0],[-1,-1,0],[1,-1,0],[-1,1,0],[1,0,1],[-1,0,-1],[1,0,-1],[-1,0,1],[0,1,1],[0,-1,-1],[0,1,-1],[0,-1,1]];
      const boneCount=skinned.skeleton.bones.length;
      const best=[],cand=[];
      for(let i=0;i<boneCount;i++){best.push(new Float64Array(DIRS.length).fill(-Infinity));cand.push(new Map());}
      const v=new THREE.Vector3();
      for(let i=0;i<pos.count;i++){
        let bi=0,bw=-1;
        for(let j=0;j<4;j++){const w=wgt.getComponent(i,j);if(w>bw){bw=w;bi=idx.getComponent(i,j);}}
        v.fromBufferAttribute(pos,i).applyMatrix4(skinned.bindMatrix);
        const bb=best[bi],cc=cand[bi];
        for(let d=0;d<DIRS.length;d++){
          const dir=DIRS[d],score=v.x*dir[0]+v.y*dir[1]+v.z*dir[2];
          if(score>bb[d]){bb[d]=score;cc.set(i,v.clone());}
        }
      }
      // Re-express candidates as blended positions in dominant-bone space
      // (neutral pose). The renderer only refreshes skeleton.boneMatrices
      // at render time, so at record creation they may still be all-zero
      // (singular inverses -> Inf/NaN points poisoned the box): force the
      // update here and guard every inverse/fallback path.
      skinned.updateMatrixWorld(true);skinned.skeleton.update();
      const bm=skinned.skeleton?.boneMatrices,extents=[];
      const rigid=i=>({bone:i,points:[...cand[i].values()]});
      if(!bm||bm.length!==boneCount*16){
        for(let i=0;i<boneCount;i++)if(cand[i].size)extents.push(rigid(i));
        return extents.length?extents:null;
      }
      const invs=[];
      for(let i=0;i<boneCount;i++){
        const m=new THREE.Matrix4().fromArray(bm,i*16),det=m.determinant();
        invs.push(Number.isFinite(det)&&Math.abs(det)>1e-12?m.invert():null);
      }
      const m=new THREE.Matrix4(),bp=new THREE.Vector3(),acc=new THREE.Vector3(),tmp=new THREE.Vector3();
      for(let i=0;i<boneCount;i++){
        if(!cand[i].size)continue;
        const points=[];
        for(const vi of cand[i].keys()){
          bp.fromBufferAttribute(pos,vi).applyMatrix4(skinned.bindMatrix);
          acc.set(0,0,0);
          for(let j=0;j<4;j++){
            const w=wgt.getComponent(vi,j);if(!w)continue;
            tmp.copy(bp).applyMatrix4(m.fromArray(bm,idx.getComponent(vi,j)*16));
            acc.addScaledVector(tmp,w);
          }
          if(invs[i])acc.applyMatrix4(invs[i]);
          points.push(invs[i]&&Number.isFinite(acc.x+acc.y+acc.z)?acc.clone():cand[i].get(vi).clone());
        }
        extents.push({bone:i,points});
      }
      return extents.length?extents:null;
    }
    const _selMat=new THREE.Matrix4(),_selInv=new THREE.Matrix4(),_selPt=new THREE.Vector3(),_selBox=new THREE.Box3();
    // Live mesh-local bounds for a character record, from the CURRENT pose.
    // Forces world-matrix + skeleton refresh first: boneMatrices are
    // renderer-owned (all-zero before a mesh's first render, one frame
    // stale otherwise). Used to seed the box at selection time and by the
    // per-frame tracker alike, so there is no neutral-cache transient.
    function liveSelectionBounds(record){
      if(!record?.boneExtents||!record.skinned)return null;
      record.mesh.updateMatrixWorld(true);
      record.skinned.skeleton.update();
      const bm=record.skinned.skeleton.boneMatrices;
      _selBox.makeEmpty();
      for(const ext of record.boneExtents){
        _selMat.fromArray(bm,ext.bone*16);
        for(const corner of ext.points){_selPt.copy(corner).applyMatrix4(_selMat);if(Number.isFinite(_selPt.x+_selPt.y+_selPt.z))_selBox.expandByPoint(_selPt);}
      }
      if(_selBox.isEmpty())return null;
      _selBox.applyMatrix4(_selInv.copy(record.mesh.matrixWorld).invert());
      return {size:_selBox.getSize(new THREE.Vector3()),center:_selBox.getCenter(new THREE.Vector3())};
    }
    function selectionEdgesFor(record){
      if(record.selBox){
        // Seed from the LIVE pose: the first rendered frame must already
        // hug the character as posed (the neutral cache is only a fallback
        // for a record whose extremal data is unavailable).
        const seed=liveSelectionBounds(record)??record.selBox;
        const edges=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1,1,1)),new THREE.LineBasicMaterial({color:0xd9ca79,transparent:true,opacity:.86,depthWrite:false}));
        edges.position.copy(seed.center);edges.scale.copy(seed.size);edges.raycast=()=>{};return edges;
      }
      const body=record?.entry?.body,C=session.physio?.C;
      if(!body||!C||!body.shapes?.length)return null;
      const lo=new C.Vec3(),hi=new C.Vec3(),box=new THREE.Box3();
      body.shapes.forEach((shape,i)=>{
        shape.calculateWorldAABB(body.shapeOffsets[i],body.shapeOrientations[i],lo,hi);
        box.expandByPoint(new THREE.Vector3(lo.x,lo.y,lo.z));box.expandByPoint(new THREE.Vector3(hi.x,hi.y,hi.z));
      });
      if(box.isEmpty())return null;
      const size=box.getSize(new THREE.Vector3()),center=box.getCenter(new THREE.Vector3());
      const edges=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(size.x,size.y,size.z)),new THREE.LineBasicMaterial({color:0xd9ca79,transparent:true,opacity:.86,depthWrite:false}));
      edges.position.copy(center);edges.raycast=()=>{};
      return edges;
    }
    function updateSelection(id){
      if(selection){selection.removeFromParent();disposeTree(selection);selection=null;}
      selectedId=id;
      const record=rendered.get(id);if(record){selection=selectionEdgesFor(record);if(selection)record.mesh.add(selection);}
    }
    function sync(dt=0){
      reconcile();
      // No selection outline while the gameplay camera is locked; Esc
      // (unlock) brings it back together with click-to-switch below.
      if(selection)selection.visible=!(isControlling()&&canvas.ownerDocument.pointerLockElement);
      const snapshot=session.snapshot(),state=snapshot.actor;
      // One ecosystem: the controlled entity (capsule included) is a
      // rendered scene entity like any other; there are no temp visuals
      // and no separate capsule rig/actor.
      const possessingId=(snapshot.controlledId&&rendered.has(snapshot.controlledId))?snapshot.controlledId:null;
      const grabbedProps=new Set();
      for(const g of session.physio?.grabs??[])grabbedProps.add(g.prop);
      const keys=session.controller.keys;
      const back=keys.has('KeyS')||keys.has('ArrowDown')||keys.has('down');
      const forward=keys.has('KeyW')||keys.has('ArrowUp')||keys.has('up');
      for(const [propId,{entry,mesh,rope,collider:propCollider,rig}] of rendered){
        const p=entry.body.position,q=entry.body.quaternion;mesh.position.set(p.x,p.y,p.z);mesh.quaternion.set(q.x,q.y,q.z,q.w);
        if(propId===possessingId)mesh.visible=objectVisible;
        if(entry.type==='character'){
          // Drag-carried mannequin: perceived as free fall, exactly like
          // falling after a jump — the mesh stays upright (yaw only, never
          // plank-tumbling with the grab constraint). For the possessed
          // entity the animator is fed the REAL airborne body state
          // (height/velocity), so the standard air pose follows physics
          // with no special imitation mode; a non-possessed carried
          // character holds the neutral pose.
          const dragged=snapshot.draggingId===propId||grabbedProps.has(entry);
          if(dragged){
            const fwd=new THREE.Vector3(0,0,1).applyQuaternion(mesh.quaternion);
            mesh.quaternion.setFromAxisAngle(UP_Y,Math.atan2(fwd.x,fwd.z));
            if(snapshot.controlledId===propId){
              if(!mesh.userData.charAnimator&&rig)mesh.userData.charAnimator=new MocapLocomotionAnimator({root:mesh,rig,groundAt:()=>0});
              const b=entry.body,feetY=b.position.y-(entry.heightM??1.75)/2,cs=session.controller.physics.state;
              const airState={...cs,grounded:feetY<0.03,vy:b.velocity.y,
                moveVel:{x:b.velocity.x,y:0,z:b.velocity.z},vel:{x:0,y:0,z:0},
                position:{x:b.position.x,y:Math.max(0,feetY),z:b.position.z}};
              mesh.userData.charAnimator?.update(dt,airState,{crouching:false,prone:false,
                running:false,forcedGait:null,cameraCoupled:false,backwardInput:false});
            }else if(!mesh.userData.carriedPose){mesh.userData.carriedPose=true;applyNeutralArmPose(rig);}
          }else{
            mesh.userData.carriedPose=false;
            if(snapshot.controlledId===propId){
              // Visual yaw follows the controller root even while paused
              // (camera-coupled idle turning); the physics body catches up
              // on the next step, which sets the same yaw.
              mesh.quaternion.setFromAxisAngle(UP_Y,state.rotationY);
              if(!mesh.userData.charAnimator&&rig)mesh.userData.charAnimator=new MocapLocomotionAnimator({root:mesh,rig,groundAt:()=>0});
              mesh.userData.charAnimator?.update(dt,session.controller.physics.state,{crouching:state.crouching,prone:state.prone,
                running:keys.has('ShiftLeft')||keys.has('ShiftRight'),forcedGait:animationGait==='auto'?null:animationGait,
                cameraCoupled:session.controller.cameraCoupled,backwardInput:back&&!forward});
            }else if(mesh.userData.charAnimator){mesh.userData.charAnimator=null;applyNeutralArmPose(rig);}
          }
        }
        if(propCollider)propCollider.visible=propCollidersVisible;
        if(rope&&entry.anchorPosM){const anchor=entry.anchorPosM;const top=new THREE.Vector3(0,entry.heightM/2,0).applyQuaternion(mesh.quaternion).add(mesh.position);
          const a=rope.geometry.attributes.position;a.setXYZ(0,anchor.x,anchor.y,anchor.z);a.setXYZ(1,top.x,top.y,top.z);a.needsUpdate=true;rope.geometry.computeBoundingSphere();}
      }
      // Blob shadow under the capsule entity (a normal record now).
      const capsuleRecord=rendered.get('capsule');
      if(capsuleRecord){
        shadow.visible=objectVisible;
        shadow.position.x=capsuleRecord.mesh.position.x;shadow.position.z=capsuleRecord.mesh.position.z;
        const feetY=Math.max(0,capsuleRecord.mesh.position.y-(capsuleRecord.entry.heightM??1.75)/2);
        shadow.material.opacity=.19*Math.max(.2,1-feetY*.45);
      }else shadow.visible=false;
      // Character box tracked AFTER this frame's animator pose (forced
      // refresh inside liveSelectionBounds): zero lag, never stale/zero
      // bone matrices. A same-frame reselection seeds from the same helper.
      if(selection&&selectedId){
        const rec=rendered.get(selectedId);
        const live=rec?liveSelectionBounds(rec):null;
        if(live){selection.position.copy(live.center);selection.scale.copy(live.size);}
      }
      if(snapshot.selectedId!==selectedId || (snapshot.selectedId&&!selection))updateSelection(snapshot.selectedId);
      for(const {mesh} of rendered.values())mesh.updateWorldMatrix(true,false);
      viewport.setActiveObject(rendered.get(snapshot.selectedId)?.mesh ?? null);
    }
    offDisplay=display.subscribe(state=>{animationGait=state.animationGait;objectVisible=state.characterVisible;propCollidersVisible=state.colliderVisible;for(const record of rendered.values())if(record.collider)record.collider.visible=state.colliderVisible;const controlledRecord=session.snapshot().controlledId?rendered.get(session.snapshot().controlledId):null;if(controlledRecord)controlledRecord.mesh.visible=objectVisible;});
    // Keyboard drives the controlled entity in the launched preview and in
    // the editor physics simulation (host decides via isInputEnabled).
    input=bindCharacterInput({engine:inputEngine??session,target:canvas.ownerDocument.defaultView,root:inputRoot??canvas.ownerDocument,
      isEnabled:()=>session.running&&isInputEnabled(),checkPointerEnabled:false});
    function cancelGrab(){
      pendingCharacter=null;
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
      if(event.button!==0||activePointer||(isControlling()&&!event.shiftKey&&canvas.ownerDocument.pointerLockElement)||!setPointer(event))return;
      const hit=raycaster.intersectObjects([...rendered.values()].map(x=>x.mesh),true)[0];
      // Skinned mannequin meshes do not raycast reliably (bind-pose geometry
      // sits away from the posed body), so capsule/character picking falls
      // back to a segment test along the body's vertical axis. Surface mesh
      // hits always win on distance; the segment only catches pixels whose
      // ray passes within a body radius of the axis.
      const segmentHit=(center,quaternion,halfLength,radius)=>{
        const up=new THREE.Vector3(0,1,0).applyQuaternion(quaternion);
        const a=center.clone().addScaledVector(up,-halfLength),b=center.clone().addScaledVector(up,halfLength);
        const rayPoint=new THREE.Vector3(),segPoint=new THREE.Vector3();
        if(raycaster.ray.distanceSqToSegment(a,b,rayPoint,segPoint)>=radius*radius)return null;
        // Closest point clamped to the ray origin means the segment lies
        // behind the camera — not a hit (and not distance 0).
        const along=new THREE.Vector3().subVectors(rayPoint,raycaster.ray.origin).dot(raycaster.ray.direction);
        return along>0?{distance:along,point:segPoint}:null;
      };
      let charHit=null;
      for(const [cid,record] of rendered){
        if(record.entry.type!=='character')continue;
        const h=record.mesh.visible?segmentHit(record.mesh.position,record.mesh.quaternion,Math.max(.1,(record.entry.heightM??1.75)/2-.3),.3):null;
        if(h&&(!charHit||h.distance<charHit.distance))charHit={...h,id:cid};
      }
      // In the controlling preview the avatar always sits near the centre
      // ray (third person); its segment must never hijack reticle grabs.
      if(charHit&&(!hit||charHit.distance<hit.distance)&&!(isControlling()&&charHit.id===session.snapshot().controlledId)){
        if(isControlling()){
          if(canvas.ownerDocument.pointerLockElement){session.select(charHit.id);return;}
          pendingCharacter={id:charHit.id,pointerId:event.pointerId,x:event.clientX,y:event.clientY,point:charHit.point.clone(),clickOnly:true};return;
        }
        pendingCharacter={id:charHit.id,pointerId:event.pointerId,x:event.clientX,y:event.clientY,point:charHit.point.clone()};
        try{canvas.setPointerCapture?.(event.pointerId);}catch{}event.preventDefault();event.stopImmediatePropagation();return;
      }
      // Empty-space press: a click (no drag) there deselects on release;
      // a drag belongs to the orbit camera and keeps the selection.
      if(!hit){emptyPress={id:event.pointerId,x:event.clientX,y:event.clientY};return;}
      let target=hit.object;while(target&&target.userData.physioId==null)target=target.parent;
      const id=target?.userData.physioId,point=hit.point;if(!id){emptyPress={id:event.pointerId,x:event.clientX,y:event.clientY};return;}
      // Character entities drag like other props in View mode: a plain
      // click (no movement) possesses on release; moving past a small
      // threshold converts the press into a real drag-grab (the possessed
      // character is handed back to a dynamic prop for the drag, then
      // re-possessed on drop — same end state as dragging a sphere/box).
      if(rendered.get(id)?.entry.type==='character'){
        if(isControlling()){
          if(canvas.ownerDocument.pointerLockElement){session.select(id);return;}
          pendingCharacter={id,pointerId:event.pointerId,x:event.clientX,y:event.clientY,point:new THREE.Vector3(point.x,point.y,point.z),clickOnly:true};return;
        }
        pendingCharacter={id,pointerId:event.pointerId,x:event.clientX,y:event.clientY,point:new THREE.Vector3(point.x,point.y,point.z)};
        try{canvas.setPointerCapture?.(event.pointerId);}catch{}event.preventDefault();event.stopImmediatePropagation();return;
      }
      // Unlocked gameplay menu: plain click on a prop/lamp selects it on
      // release (switching possession); drags still belong to the camera.
      if(isControlling()&&!event.shiftKey&&!canvas.ownerDocument.pointerLockElement){
        pendingCharacter={id,pointerId:event.pointerId,x:event.clientX,y:event.clientY,point:new THREE.Vector3(point.x,point.y,point.z),clickOnly:true};return;
      }
      // Static entities are only selectable — never grabbed or possessed.
      if(rendered.get(id)?.entry.type==='lampPost'){session.select(id);return;}
      if(!session.beginGrab(id,[point.x,point.y,point.z]))return;
      normal.copy(camera.getWorldDirection(new THREE.Vector3()));plane.setFromNormalAndCoplanarPoint(normal,point);
      const rect=canvas.getBoundingClientRect();
      activePointer={id:event.pointerId,point:point.clone(),time:performance.now(),velocity:[0,0,0],
        screenX:rect.left+(pointer.x+1)*rect.width/2,screenY:rect.top+(1-pointer.y)*rect.height/2};
      try{canvas.setPointerCapture?.(event.pointerId);}catch{}event.preventDefault();event.stopImmediatePropagation();
    },{signal});
    canvas.addEventListener('pointermove',event=>{
      if(emptyPress&&emptyPress.id===event.pointerId&&Math.hypot(event.clientX-emptyPress.x,event.clientY-emptyPress.y)>=5)emptyPress=null;
      if(pendingCharacter&&pendingCharacter.pointerId===event.pointerId){
        if(Math.hypot(event.clientX-pendingCharacter.x,event.clientY-pendingCharacter.y)<5)return;
        if(pendingCharacter.clickOnly){pendingCharacter=null;return;}
        const pending=pendingCharacter;pendingCharacter=null;
        if(!session.beginCharacterDrag(pending.id,[pending.point.x,pending.point.y,pending.point.z]))return;
        normal.copy(camera.getWorldDirection(new THREE.Vector3()));plane.setFromNormalAndCoplanarPoint(normal,pending.point);
        const rect=canvas.getBoundingClientRect();
        activePointer={id:event.pointerId,characterId:pending.id,point:pending.point.clone(),time:performance.now(),velocity:[0,0,0],
          screenX:rect.left+(pointer.x+1)*rect.width/2,screenY:rect.top+(1-pointer.y)*rect.height/2};
        event.preventDefault();event.stopImmediatePropagation();return;
      }
      if(!activePointer||activePointer.id!==event.pointerId||!setPointer(event))return;
      if(raycaster.ray.intersectPlane(plane,hitPoint)){
        hitPoint.y=Math.max(.08,hitPoint.y);const now=performance.now(),dt=Math.max(.016,(now-activePointer.time)/1000);
        activePointer.velocity=[(hitPoint.x-activePointer.point.x)/dt,(hitPoint.y-activePointer.point.y)/dt,(hitPoint.z-activePointer.point.z)/dt];
        activePointer.point.copy(hitPoint);activePointer.time=now;session.moveGrab([hitPoint.x,hitPoint.y,hitPoint.z]);
      }
      event.preventDefault();event.stopImmediatePropagation();
    },{signal});
    function release(event){
      // Plain click on empty scene area clears the selection (a drag was
      // already cancelled in pointermove; cancels never deselect).
      if(emptyPress&&emptyPress.id===event.pointerId){
        emptyPress=null;
        if(event.type==='pointerup'&&!isControlling())session.select(null);
        return;
      }
      // A press on a character that never became a drag is a plain click:
      // possess the entity (same as clicking the capsule mannequin).
      if(pendingCharacter&&pendingCharacter.pointerId===event.pointerId){
        const pending=pendingCharacter;pendingCharacter=null;
        session.select(pending.id);return;
      }
      if(!activePointer||activePointer.id!==event.pointerId)return;
      // A stationary press does not throw using the last, stale mouse velocity.
      const velocity=event.type==='pointerup'&&performance.now()-activePointer.time<110?activePointer.velocity:null;
      const characterId=activePointer.characterId||null;
      activePointer=null;session.endGrab(velocity);
      // Dropping a dragged character re-possesses it, like sphere/box drags.
      if(characterId)session.select(characterId);
      event.preventDefault();event.stopImmediatePropagation();
    }
    for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,release,{signal});
    // Delete/Backspace removes the selected entity (the button lives under
    // the "Объекты сцены" tab; the key must work from the viewport too).
    // Typing in any field never deletes.
    window.addEventListener('keydown',event=>{
      if(event.key!=='Delete'&&event.key!=='Backspace')return;
      if(event.target?.closest?.('input,textarea,select,[contenteditable="true"]'))return;
      if(session.removeSelected())event.preventDefault();
    },{signal});
    sync(0);
    return {api:Object.freeze({sync,setGameplay,setFirstPerson,cameraAnchors,cancelGrab,clearInput:()=>input?.clear(),
      get obstacles(){return [...rendered.values()].map(record=>record.mesh);},get grabbing(){return !!activePointer;},
      getObjectById(id){return rendered.get(id)?.mesh??null;},get controlledObject(){const snap=session.snapshot();return snap.controlledId?(rendered.get(snap.controlledId)?.mesh??null):null;},get objectCount(){return rendered.size;},get mannequin(){const m=rendered.get('capsule')?.mesh;return m?(m.children[0]??m):null;},get actor(){return rendered.get('capsule')?.mesh??null;},
      get animation(){return rendered.get(session.snapshot().controlledId)?.mesh.userData.charAnimator?.lastState??null;},get animationRig(){return rendered.get(session.snapshot().controlledId)?.rig??null;}})};
  }});
}
