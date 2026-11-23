import {createMapCollision} from '../../plugins/worlds/map-collision.js';
import { PhysioWorld } from '../engine/physics/index.js';
import { createCharacterController } from '../engine/movement/simple-controller.js';
import {createPropController} from '../engine/prop/prop-controller.js';

const LABELS = Object.freeze({sphere:'Сфера',box:'Куб',pendulumBag:'Груша'});
export const DEFAULT_STUDIO_PROPS = Object.freeze([
  Object.freeze({id:'ball-1',type:'sphere',positionM:Object.freeze([.92,.24,.24]),radiusM:.24,mass:2.5}),
  Object.freeze({id:'box-1',type:'box',positionM:Object.freeze([-.88,.22,.48]),halfExtentsM:Object.freeze([.22,.22,.22]),mass:3.5}),
  Object.freeze({id:'bag-1',type:'pendulumBag',positionM:Object.freeze([1.45,1.02,-.92]),anchorM:Object.freeze([1.45,2.38,-.92]),radiusM:.23,heightM:.85,mass:12}),
]);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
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
  let running=true,timeScale=1,gravityY=gravity,selectedId=null,sequence=0,disposed=false;
  let sincePublish=0,grab=null,playerModel='capsule',playerProp=null,cameraYaw=0;
  let bounds={minX:-3,maxX:3,minZ:-3,maxZ:3},mapSpecs=[];const mapIds=new Set();
  const entries=new Map(),listeners=new Set();
  const check=()=>{if(disposed)throw new Error('Physio session disposed');};
  const controller=createCharacterController({root,baseY:0,speed:.60,bounds:()=>bounds});
  physics.addActor('studio-character',{position:[0,0,0],radius:.28,height:1.75});
  function playerSnapshot(){
    if(!playerProp)return controller.snapshot();
    const {body,radius,grounded}=playerProp,p=body.position,v=body.velocity;
    return Object.freeze({position:Object.freeze([p.x,p.y-radius,p.z]),velocity:Object.freeze([v.x,v.y,v.z]),rotationY:0,grounded:!!grounded,crouching:false,prone:false,speed:Math.hypot(v.x,v.z)});
  }
  function setPlayerModel(id){
    check();if(!['capsule','box','sphere'].includes(id))throw new TypeError('Неизвестный управляемый объект');
    if(id===playerModel)return false;
    const previous=playerSnapshot().position;controller.clearKeys();
    if(playerProp){playerProp.dispose();playerProp=null;}
    if(id==='capsule'){
      controller.teleport([previous[0],0,previous[2]]);physics.addActor('studio-character',{position:[previous[0],0,previous[2]],radius:.28,height:1.75});
    }else{
      physics.removeActor('studio-character');
      playerProp=createPropController({type:id,world:physics,position:[previous[0],Math.max(.33,previous[1]+.32),previous[2]],radius:.32});playerProp.yaw=cameraYaw;
    }
    playerModel=id;notify();return true;
  }
  function snapshot() {
    const props=[...entries].map(([id,p])=>Object.freeze({id,type:p.type,label:LABELS[p.type],mass:p.body.mass,
      position:vector(p.body),speed:velocity(p.body)}));
    return Object.freeze({running,gravity:gravityY,timeScale,selectedId,
      props:Object.freeze(props),selected:props.find(p=>p.id===selectedId)??null,
      playerModel, actor:playerSnapshot()});
  }
  function notify() {
    if(disposed)return;
    const value=snapshot();
    for(const fn of [...listeners])try{fn(value);}catch(error){console.warn('Physio session listener:',error);}
  }
  function add(spec,{announce=true}={}) {
    const type=spec?.type;if(!Object.hasOwn(LABELS,type))throw new TypeError(`Unknown prop type: ${type}`);
    let id=spec.id;
    if(id==null){const prefix=type==='sphere'?'ball':type==='pendulumBag'?'bag':'box';do{id=`${prefix}-${++sequence}`;}while(entries.has(id));}
    if(typeof id!=='string'||!id||entries.has(id))throw new Error(`Duplicate or invalid prop id: ${id}`);
    const clone=copySpec(spec);delete clone.id;
    const prop=physics.createProp(clone);entries.set(id,prop);
    if(announce)notify();return id;
  }
  try {for(const spec of baseline)add(spec,{announce:false});}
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
    setMapEnvironment(spec={}){check();physics.setEnvironment(spec);controller.physics.world.collide=createMapCollision(spec);bounds=spec.bounds??{minX:-3,maxX:3,minZ:-3,maxZ:3};},
    clearMapEnvironment(){check();physics.setEnvironment({});controller.physics.world.collide=()=>0;bounds={minX:-3,maxX:3,minZ:-3,maxZ:3};},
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
        type==='pendulumBag'?{radiusM:.23,heightM:.85,mass:12,positionM:[x,1.02,z],anchorM:[x,2.38,z]}:null;
      if(!defaults)throw new TypeError(`Unknown prop type: ${type}`);
      const id=add({type,...defaults});session.select(id);return id;
    },
    select(id){check();if(id!==null && !entries.has(id))return false;selectedId=id;notify();return true;},
    removeSelected(){check();const p=entries.get(selectedId);if(!p)return false;if(grab?.prop===p){physics.releaseGrab(grab);grab=null;}physics.removeProp(p);entries.delete(selectedId);selectedId=null;notify();return true;},
    setSelectedMass(value){
      check();const p=entries.get(selectedId);if(!p)return false;
      if(!Number.isFinite(value)||value<.1||value>100)throw new RangeError('mass must be between .1 and 100 kg');
      p.body.mass=value;p.body.updateMassProperties();p.body.wakeUp();notify();return true;
    },
    impulseSelected(impulse=[2.5,1.8,0]){check();const p=entries.get(selectedId);if(!p)return false;
      if(!Array.isArray(impulse)||impulse.length!==3||!impulse.every(Number.isFinite))throw new TypeError('impulse must be [x,y,z]');
      const changed=physics.impulse(p,impulse);notify();return changed;},
    beginGrab(id,point){check();if(grab)physics.releaseGrab(grab);grab=null;const p=entries.get(id);if(!p)return false;
      if(!Array.isArray(point)||point.length!==3||!point.every(Number.isFinite))return false;
      selectedId=id;grab=physics.grab(p,point);notify();return !!grab;},
    moveGrab(point){check();if(!grab)return false;return physics.moveGrab(grab,point);},
    endGrab(throwVelocity=null){check();if(!grab)return false;const current=grab;grab=null;return physics.releaseGrab(current,throwVelocity);},
    pressKey(code){check();if(running){controller.pressKey(code);if(code!=='Space')playerProp?.pressKey(code);}},
    releaseKey(code){if(!disposed){controller.releaseKey(code);playerProp?.releaseKey(code);}},
    clearKeys(){if(!disposed){controller.clearKeys();playerProp?.clearKeys();}},
    jump(){check();if(!running)return false;const result=playerProp?playerProp.jump():controller.jump();notify();return result;},
    toggleCrouch(){check();if(!running)return false;const result=playerProp?false:controller.toggleCrouch();notify();return result;},
    toggleProne(){check();if(!running)return false;const result=playerProp?false:controller.toggleProne();notify();return result;},
    setCameraYaw(value){check();cameraYaw=Number.isFinite(value)?value:0;controller.setCameraYaw(value);if(playerProp)playerProp.yaw=cameraYaw;},
    setCameraView(view){check();controller.setCameraView(view);cameraYaw=Number.isFinite(view?.yaw)?view.yaw:cameraYaw;if(playerProp)playerProp.yaw=cameraYaw;},
    resetActor(){check();controller.clearKeys();if(playerProp){playerProp.clearKeys();const b=playerProp.body;b.position.set(0,playerProp.radius+.01,0);b.quaternion.set(0,0,0,1);b.velocity.setZero();b.angularVelocity.setZero();b.wakeUp();}else{controller.teleport([0,0,0]);physics.moveActor('studio-character',[0,0,0],{teleport:true});}notify();},
    step(dt,{force=false}={}) {
      check();if(!running&&!force)return 0;
      const seconds=Math.min(physics.maxFrame,Math.max(0,Number.isFinite(dt)?dt:0)*timeScale);
      if(seconds<=0)return 0;
      if(playerProp){let remaining=seconds;while(remaining>1e-8){const dt=Math.min(remaining,physics.maxStep);playerProp.preStep(dt);physics.step(dt);playerProp.afterStep();remaining-=dt;}}
      else{controller.update(seconds);const position=root.position;physics.moveActor('studio-character',[position.x,position.y,position.z]);physics.step(seconds);}
      sincePublish+=seconds;if(sincePublish>=.12){sincePublish=0;notify();}
      return seconds;
    },
    stepOnce(){check();if(running)return false;session.step(1/60,{force:true});notify();return true;},
    reset(){
      check();if(grab){physics.releaseGrab(grab);grab=null;}
      const currentModel=playerModel;if(playerProp){playerProp.dispose();playerProp=null;}
      const savedMapSpecs=mapSpecs.map(copySpec);mapIds.clear();mapSpecs=[];physics.clearProps();entries.clear();sequence=0;selectedId=null;gravityY=gravity;timeScale=1;running=true;
      physics.setGravity([0,gravity,0]);controller.teleport([0,0,0]);
      if(currentModel==='capsule')physics.moveActor('studio-character',[0,0,0],{teleport:true});
      else {playerProp=createPropController({type:currentModel,world:physics,position:[0,.33,0],radius:.32});playerProp.yaw=cameraYaw;}
      for(const spec of baseline)add(spec,{announce:false});for(const spec of savedMapSpecs)session.addMapProp(spec);sincePublish=0;notify();return true;
    },
    dispose(){
      if(disposed)return false;if(grab){physics.releaseGrab(grab);grab=null;}
      playerProp?.dispose();playerProp=null;controller.dispose();physics.dispose();entries.clear();listeners.clear();disposed=true;return true;
    },
  };
  return Object.freeze(session);
}
