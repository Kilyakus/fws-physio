import {createMapCollision} from '../../../plugins/worlds/map-collision.js';
import { PhysioWorld } from '../physics/index.js';
import { createCharacterController } from '../movement/simple-controller.js';
import {createPropController} from '../prop/prop-controller.js';
import {clamp} from '../math/scalar.js';

const LABELS = Object.freeze({sphere:'Сфера',box:'Куб',pendulumBag:'Груша',character:'Персонаж',lampPost:'Фонарный столб'});
// Entity kinds: every scene object is an entity of one ecosystem. The bag is
// an anchored DYNAMIC body (it swings on its rope), not a generic PROP and
// not possessable; STATIC bodies (lamp, traffic light) are reserved for
// immovable scene entities added later.
const POSSESSABLE = new Set(['sphere','box','character']);
const propKind = type => type === 'character' ? 'character' : type === 'lampPost' ? 'static' : 'dynamic';
export const DEFAULT_STUDIO_PROPS = Object.freeze([
  Object.freeze({id:'ball-1',type:'sphere',positionM:Object.freeze([.92,.24,.24]),radiusM:.24,mass:2.5}),
  Object.freeze({id:'box-1',type:'box',positionM:Object.freeze([-.88,.22,.48]),halfExtentsM:Object.freeze([.22,.22,.22]),mass:3.5}),
  Object.freeze({id:'bag-1',type:'pendulumBag',positionM:Object.freeze([1.45,1.02,-.92]),anchorM:Object.freeze([1.45,2.38,-.92]),radiusM:.23,heightM:.85,mass:12}),
]);
const copySpec=spec=>Object.fromEntries(Object.entries(spec).map(([key,value])=>[key,Array.isArray(value)?[...value]:value]));
const vector=body=>Object.freeze([body.position.x,body.position.y,body.position.z]);
const velocity=body=>Math.hypot(body.velocity.x,body.velocity.y,body.velocity.z);

/**
 * A small renderer-free Physio session. It owns its world, props and actor;
 * scene/UI hosts advance it and read immutable snapshots. PhysicsWorld remains
 * usable directly for borrowed-world and more advanced integrations.
 */
export function createPhysioSession({initialProps = DEFAULT_STUDIO_PROPS, gravity = -9.81} = {}) {
  if(!Array.isArray(initialProps))throw new TypeError('initialProps must be an array');
  if(!Number.isFinite(gravity) || gravity>0 || gravity< -40)throw new RangeError('gravity must be between -40 and 0');
  const baseline=initialProps.map(copySpec);
  const physics=new PhysioWorld({gravity:[0,gravity,0]});
  const root={position:{x:0,y:0,z:0},rotation:{y:0}};
  const upAxis=new physics.C.Vec3(0,1,0);
  let running=true,timeScale=1,gravityY=gravity,selectedId=null,sequence=0,disposed=false;
  // One entity ecosystem: no privileged base character. The capsule mannequin
  // is entity 'capsule' like any other; controlledId is the last selected
  // possessable entity and receives the keyboard/game input.
  let sincePublish=0,grab=null,playerModel='capsule',playerProp=null,cameraYaw=0;
  // 'capsule' is an ordinary character entry of the same ecosystem (created
  // by spawnCapsuleEntry), not a privileged physics actor. controlledId is
  // the last selected possessable entity; it receives keyboard/game input.
  let controlledId='capsule',possessedCharacter=null,draggingId=null;
  let bounds=null,mapSpecs=[];const mapIds=new Set();
  const entries=new Map(),listeners=new Set();
  const check=()=>{if(disposed)throw new Error('Physio session disposed');};
  const controller=createCharacterController({root,baseY:0,speed:.60,bounds:()=>bounds});
  function playerSnapshot(){
    if(!playerProp)return controller.snapshot();
    const {body,radius,grounded}=playerProp,p=body.position,v=body.velocity;
    return Object.freeze({position:Object.freeze([p.x,p.y-radius,p.z]),velocity:Object.freeze([v.x,v.y,v.z]),rotationY:0,grounded:!!grounded,crouching:false,prone:false,speed:Math.hypot(v.x,v.z)});
  }
  function controlledKindOf(id=controlledId){
    return entries.get(id)?.type??'character';
  }
  function restoreCharacter(entry){
    if(!entry)return;const C=physics.C,b=entry.body;
    b.type=C.Body.DYNAMIC;b.velocity.setZero();b.angularVelocity.setZero();b.updateMassProperties();b.wakeUp();b.aabbNeedsUpdate=true;
  }
  function releasePossession(){
    if(playerProp){playerProp.dispose();playerProp=null;}
    if(possessedCharacter){restoreCharacter(possessedCharacter);possessedCharacter=null;}
  }
  function spawnCapsuleEntry(positionM=[0,.875,0]){
    return add({id:'capsule',type:'character',radiusM:.28,heightM:1.75,mass:20,positionM},{announce:false});
  }
  function destroyEntry(id){
    const entry=entries.get(id);if(!entry)return false;
    if(grab?.prop===entry){physics.releaseGrab(grab);grab=null;}
    if(draggingId===id)draggingId=null;
    physics.removeProp(entry);entries.delete(id);
    if(selectedId===id)selectedId=null;
    return true;
  }
  function possessEntry(id,facingYaw=null){
    const entry=entries.get(id);if(!entry||!POSSESSABLE.has(entry.type))return false;
    // Facing is kept across possession: a released/dropped mannequin keeps
    // the yaw it last had (or the yaw supplied by a form change). Teleport
    // resets the controller root to yaw 0, so the yaw is restored after it.
    const yaw=Number.isFinite(facingYaw)?facingYaw:(entry.type==='character'?bodyYaw(entry):0);
    releasePossession();controller.clearKeys();draggingId=null;
    if(entry.type==='character'){
      // Every mannequin-form entity (capsule included) is driven the same
      // way: kinematic body synced to the character-controller root.
      const C=physics.C,b=entry.body,h=entry.heightM??1.75;
      b.type=C.Body.KINEMATIC;b.allowSleep=false;b.velocity.setZero();b.angularVelocity.setZero();
      controller.teleport([b.position.x,Math.max(0,b.position.y-h/2),b.position.z]);
      if(root.rotation)root.rotation.y=yaw;
      b.quaternion.setFromAxisAngle(upAxis,yaw);
      b.position.set(root.position.x,root.position.y+h/2,root.position.z);
      possessedCharacter=entry;playerModel='capsule';
    }else{
      playerProp=createPropController({world:physics,prop:entry});playerProp.yaw=cameraYaw;
      playerModel=entry.type;
    }
    controlledId=id;return true;
  }
  function activateCapsule(fromPosition=null){
    if(!entries.has('capsule')){
      const p=fromPosition??[0,0,0];
      spawnCapsuleEntry([p[0],(p[1]??0)+.875,p[2]]);
    }
    possessEntry('capsule');
  }
  function settleDrag(){
    if(!draggingId){if(grab){physics.releaseGrab(grab);grab=null;}return false;}
    const id=draggingId;draggingId=null;
    if(grab){physics.releaseGrab(grab);grab=null;}
    possessEntry(id);return true;
  }
  function controlledForm(){
    const entry=entries.get(controlledId);
    return !entry||entry.type==='character'?'capsule':entry.type;
  }
  function bodyYaw(entry){
    const q=entry.body.quaternion;
    return Math.atan2(2*(q.w*q.y+q.x*q.z),1-2*(q.y*q.y+q.x*q.x));
  }
  function controlledTransform(){
    const entry=entries.get(controlledId);
    if(possessedCharacter&&possessedCharacter===entry)
      return {x:root.position.x,z:root.position.z,groundY:root.position.y,yaw:root.rotation.y??0};
    if(!entry)return {x:0,z:0,groundY:0,yaw:cameraYaw};
    const b=entry.body;
    return {x:b.position.x,z:b.position.z,groundY:b.position.y-(entry.halfHeightM??0),
      yaw:playerProp?playerProp.yaw:bodyYaw(entry)};
  }
  // The combobox chooses the FORM of the controlled entity: switching form
  // replaces the controlled entity in place (old body removed, new form
  // spawned at the same spot and possessed). Nothing teleports across the
  // scene; there are no temporary stand-in models.
  function setPlayerModel(id){
    check();if(!['capsule','box','sphere'].includes(id))throw new TypeError('Неизвестный управляемый объект');
    if(controlledForm()===id&&entries.has(controlledId))return false;
    const t=controlledTransform(),oldId=controlledId;
    settleDrag();
    releasePossession();
    destroyEntry(oldId);
    const groundY=Math.max(0,t.groundY);
    const spec=id==='capsule'?{type:'character',radiusM:.28,heightM:1.75,mass:20,positionM:[t.x,groundY+.875,t.z]}
      :id==='sphere'?{type:'sphere',radiusM:.22,mass:2.5,positionM:[t.x,groundY+.22,t.z]}
      :{type:'box',halfExtentsM:[.22,.22,.22],mass:3.5,positionM:[t.x,groundY+.22,t.z]};
    if(id==='capsule'&&!entries.has('capsule'))spec.id='capsule';
    const newId=add(spec,{announce:false});
    selectedId=newId;
    root.rotation.y=t.yaw;cameraYaw=t.yaw;
    possessEntry(newId,t.yaw);
    if(playerProp)playerProp.yaw=t.yaw;
    notify();return true;
  }
  function snapshot() {
    const props=[...entries].map(([id,p])=>Object.freeze({id,type:p.type,label:LABELS[p.type],mass:p.body.mass,
      kind:propKind(p.type),possessable:POSSESSABLE.has(p.type),
      position:vector(p.body),speed:velocity(p.body)}));
    const controlledKind=controlledKindOf();
    const capsuleEntry=entries.get('capsule')??null;
    const capsuleFeet=capsuleEntry?[capsuleEntry.body.position.x,capsuleEntry.body.position.y-(capsuleEntry.heightM??1.75)/2,capsuleEntry.body.position.z]:null;
    const capsuleYawNow=capsuleEntry?(possessedCharacter===capsuleEntry?(root.rotation.y??0):bodyYaw(capsuleEntry)):0;
    const capsulePosFallback=[0,0,0];
    return Object.freeze({running,gravity:gravityY,timeScale,selectedId,
      props:Object.freeze(props),selected:props.find(p=>p.id===selectedId)??null,
      playerModel,controlledId,draggingId,controlledKind,
      controlledLabel:controlledId&&entries.has(controlledId)?(controlledId==='capsule'?'Манекен':LABELS[controlledKind]??controlledKind):'—',
      capsulePosition:Object.freeze(capsuleEntry?capsuleFeet:capsulePosFallback),capsuleYaw:capsuleYawNow,
      actor:playerSnapshot()});
  }
  function notify() {
    if(disposed)return;
    const value=snapshot();
    for(const fn of [...listeners])try{fn(value);}catch(error){console.warn('Physio session listener:',error);}
  }
  function add(spec,{announce=true}={}) {
    const type=spec?.type;if(!Object.hasOwn(LABELS,type))throw new TypeError(`Unknown prop type: ${type}`);
    let id=spec.id;
    if(id==null){const prefix=type==='sphere'?'ball':type==='pendulumBag'?'bag':type==='character'?'character':type==='lampPost'?'lamp':'box';do{id=`${prefix}-${++sequence}`;}while(entries.has(id));}
    if(typeof id!=='string'||!id||entries.has(id))throw new Error(`Duplicate or invalid prop id: ${id}`);
    const clone=copySpec(spec);delete clone.id;
    const prop=physics.createProp(clone);entries.set(id,prop);
    if(announce)notify();return id;
  }
  try {for(const spec of baseline)add(spec,{announce:false});spawnCapsuleEntry();possessEntry('capsule');}
  catch(error){physics.dispose();controller.dispose();throw error;}
  const session={
    get disposed(){return disposed;}, get running(){return running;},
    get physio(){check();return physics;}, get controller(){check();return controller;},
    snapshot(){check();return snapshot();},
    subscribe(listener,{immediate=true}={}) {
      check();if(typeof listener!=='function')throw new TypeError('A listener function is required');
      const subscription=value=>listener(value);listeners.add(subscription);
      try{if(immediate)listener(snapshot());}catch(error){listeners.delete(subscription);throw error;}
      let live=true;return ()=>{if(live){live=false;listeners.delete(subscription);}};
    },
    /** Raw engine objects are for the renderer/host, never exposed to scopes. */
    get playerProp(){check();return playerProp;},
    setPlayerModel,
    setMapEnvironment(spec={}){check();physics.setEnvironment(spec);controller.physics.world.collide=createMapCollision(spec);bounds=spec.bounds??null;},
    clearMapEnvironment(){check();physics.setEnvironment({});controller.physics.world.collide=()=>0;bounds=null;},
    addMapProp(spec){check();const id=add({...spec,isMapProp:true});mapIds.add(id);mapSpecs.push(copySpec(spec));return id;},
    clearMapProps(){check();for(const id of [...mapIds]){const prop=entries.get(id);if(prop){if(grab?.prop===prop){physics.releaseGrab(grab);grab=null;}physics.removeProp(prop);entries.delete(id);if(selectedId===id)selectedId=null;}}mapIds.clear();mapSpecs=[];notify();},
    getEntries(){check();return [...entries].map(([id,entry])=>({id,entry}));},
    setRunning(value){check();running=!!value;if(!running){controller.clearKeys();playerProp?.clearKeys();}notify();return running;},
    setGravity(value){check();if(!Number.isFinite(value)||value>0||value< -40)throw new RangeError('gravity must be between -40 and 0');gravityY=value;physics.setGravity([0,value,0]);notify();return gravityY;},
    setTimeScale(value){check();if(!Number.isFinite(value)||value<.25||value>2)throw new RangeError('time scale must be between .25 and 2');timeScale=value;notify();return timeScale;},
    addProp(type){
      check();const i=sequence;
      const x=-1.45+(i%5)*.65,z=-1.45+Math.floor(i/5)*.5;
      const defaults=type==='sphere'?{radiusM:.22,mass:2.5,positionM:[x,1.5,z]}:
        type==='box'?{halfExtentsM:[.22,.22,.22],mass:3.5,positionM:[x,1.5,z]}:
        type==='pendulumBag'?{radiusM:.23,heightM:.85,mass:12,positionM:[x,1.02,z],anchorM:[x,2.38,z]}:
        type==='character'?{radiusM:.28,heightM:1.75,mass:20,positionM:[x,.95,z]}:
        type==='lampPost'?{heightM:3.4,positionM:[x,1.7,z]}:null;
      if(!defaults)throw new TypeError(`Unknown prop type: ${type}`);
      const id=add({type,...defaults});session.select(id);return id;
    },
    select(id){check();
      if(id!==null && !entries.has(id))return false;
      selectedId=id;
      const entry=id?entries.get(id):null;
      if(entry&&POSSESSABLE.has(entry.type))possessEntry(id);
      notify();return true;},
    removeSelected(){check();const p=entries.get(selectedId);if(!p)return false;
      const wasControlled=controlledId===selectedId,deletedId=selectedId;
      const pos=[p.body.position.x,p.body.position.y,p.body.position.z];
      if(wasControlled)releasePossession();
      destroyEntry(deletedId);
      if(wasControlled&&deletedId!=='capsule')activateCapsule([pos[0],Math.max(0,pos[1]-(p.halfHeightM??0)),pos[2]]);
      else if(wasControlled){
        // Deleting the startup capsule is honoured (no respawn): control
        // passes to another character if one remains, else to nothing —
        // selecting or adding any character re-possesses from there.
        controlledId=null;
        let heirId=null;
        for(const [id,e] of entries)if(e.type==='character'&&POSSESSABLE.has(e.type)){heirId=id;break;}
        if(!heirId)for(const [id,e] of entries)if(POSSESSABLE.has(e.type)){heirId=id;break;}
        if(heirId)possessEntry(heirId);
      }
      notify();return true;},
    setSelectedMass(value){
      check();const p=entries.get(selectedId);if(!p||propKind(p.type)==='static')return false;
      if(!Number.isFinite(value)||value<.1||value>100)throw new RangeError('mass must be between .1 and 100 kg');
      p.body.mass=value;p.body.updateMassProperties();p.body.wakeUp();notify();return true;
    },
    impulseSelected(impulse=[2.5,1.8,0]){check();const p=entries.get(selectedId);if(!p||propKind(p.type)==='static')return false;
      if(!Array.isArray(impulse)||impulse.length!==3||!impulse.every(Number.isFinite))throw new TypeError('impulse must be [x,y,z]');
      const changed=physics.impulse(p,impulse);notify();return changed;},
    beginGrab(id,point){check();settleDrag();const p=entries.get(id);if(!p)return false;
      if(!Array.isArray(point)||point.length!==3||!point.every(Number.isFinite))return false;
      selectedId=id;if(propKind(p.type)==='static'){notify();return false;}
      if(p.type==='sphere'||p.type==='box')possessEntry(id);grab=physics.grab(p,point);notify();return !!grab;},
    beginCharacterDrag(id,point){check();settleDrag();
      const entry=entries.get(id);if(!entry||entry.type!=='character')return false;
      if(!Array.isArray(point)||point.length!==3||!point.every(Number.isFinite))return false;
      selectedId=id;
      // A possessed mannequin-form entity (capsule or scene character) is
      // kinematic; restore it to dynamic for the drag and remember it in
      // draggingId so endGrab re-possesses it on drop. Control stays with
      // this entity throughout — same end state as dragging a sphere/box.
      if(possessedCharacter===entry){restoreCharacter(entry);possessedCharacter=null;draggingId=id;}
      grab=physics.grab(entry,point);notify();return !!grab;},
    moveGrab(point){check();if(!grab)return false;return physics.moveGrab(grab,point);},
    endGrab(throwVelocity=null){check();
      if(draggingId){const id=draggingId;draggingId=null;const current=grab;grab=null;
        if(current)physics.releaseGrab(current,throwVelocity);
        possessEntry(id);notify();return true;}
      if(!grab)return false;const current=grab;grab=null;const released=physics.releaseGrab(current,throwVelocity);notify();return released;},
    pressKey(code){check();if(running){controller.pressKey(code);if(code!=='Space')playerProp?.pressKey(code);}},
    releaseKey(code){if(!disposed){controller.releaseKey(code);playerProp?.releaseKey(code);}},
    clearKeys(){if(!disposed){controller.clearKeys();playerProp?.clearKeys();}},
    jump(){check();if(!running)return false;const result=playerProp?playerProp.jump():controller.jump();notify();return result;},
    toggleCrouch(){check();if(!running)return false;const result=playerProp?false:controller.toggleCrouch();notify();return result;},
    toggleProne(){check();if(!running)return false;const result=playerProp?false:controller.toggleProne();notify();return result;},
    setCameraYaw(value){check();cameraYaw=Number.isFinite(value)?value:0;controller.setCameraYaw(value);if(playerProp)playerProp.yaw=cameraYaw;},
    setCameraView(view){check();controller.setCameraView(view);cameraYaw=Number.isFinite(view?.yaw)?view.yaw:cameraYaw;if(playerProp)playerProp.yaw=cameraYaw;},
    resetActor(){check();controller.clearKeys();if(playerProp){playerProp.clearKeys();const b=playerProp.body;b.position.set(0,playerProp.radius+.01,0);b.quaternion.set(0,0,0,1);b.velocity.setZero();b.angularVelocity.setZero();b.wakeUp();}else if(possessedCharacter){controller.teleport([0,0,0]);const h=possessedCharacter.heightM??1.75;possessedCharacter.body.position.set(0,h/2,0);possessedCharacter.body.quaternion.set(0,0,0,1);possessedCharacter.body.velocity.setZero();possessedCharacter.body.angularVelocity.setZero();}notify();},
    step(dt,{force=false}={}) {
      check();if(!running&&!force)return 0;
      const seconds=Math.min(physics.maxFrame,Math.max(0,Number.isFinite(dt)?dt:0)*timeScale);
      if(seconds<=0)return 0;
      if(playerProp){
        // Possessed sphere/box entity: the idle capsule mannequin is an
        // ordinary dynamic entry, so nothing wedged can eject nearby
        // props — they settle and sleep normally.
        let remaining=seconds;while(remaining>1e-8){const dt=Math.min(remaining,physics.maxStep);playerProp.preStep(dt);physics.step(dt);playerProp.afterStep();remaining-=dt;}
      }
      else if(possessedCharacter){
        controller.update(seconds);
        const entry=possessedCharacter,b=entry.body,h=entry.heightM??1.75;
        const dx=root.position.x,dy=root.position.y+h/2,dz=root.position.z,inv=seconds>0?1/seconds:0;
        b.velocity.set((dx-b.position.x)*inv,(dy-b.position.y)*inv,(dz-b.position.z)*inv);
        b.quaternion.setFromAxisAngle(upAxis,root.rotation.y);
        physics.step(seconds);
        b.position.set(dx,dy,dz);b.quaternion.setFromAxisAngle(upAxis,root.rotation.y);
        b.velocity.setZero();b.angularVelocity.setZero();b.aabbNeedsUpdate=true;
      }
      else if(draggingId){physics.step(seconds);}
      else{controller.update(seconds);physics.step(seconds);}
      sincePublish+=seconds;if(sincePublish>=.12){sincePublish=0;notify();}
      return seconds;
    },
    stepOnce(){check();if(running)return false;session.step(1/60,{force:true});notify();return true;},
    reset(){
      check();if(grab){physics.releaseGrab(grab);grab=null;}draggingId=null;
      releasePossession();
      const savedMapSpecs=mapSpecs.map(copySpec);mapIds.clear();mapSpecs=[];physics.clearProps();entries.clear();sequence=0;selectedId=null;gravityY=gravity;timeScale=1;running=true;
      physics.setGravity([0,gravity,0]);controller.teleport([0,0,0]);
      spawnCapsuleEntry([0,.875,0]);
      for(const spec of baseline)add(spec,{announce:false});for(const spec of savedMapSpecs)session.addMapProp(spec);
      possessEntry('capsule');sincePublish=0;notify();return true;
    },
    dispose(){
      if(disposed)return false;if(grab){physics.releaseGrab(grab);grab=null;}
      releasePossession();controller.dispose();physics.dispose();entries.clear();listeners.clear();disposed=true;return true;
    },
  };
  return Object.freeze(session);
}
