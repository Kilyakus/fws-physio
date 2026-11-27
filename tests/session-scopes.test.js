import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysioSession,createCharacterController,PhysioWorld} from '../api/engine.js';
import {createScopeExchange,createDisplayState} from '../api/studio.js';
import {bindCharacterInput,createMotionControllerClass} from '../api/engine.js';
import {resolvePhysioEyePoint} from '../src/app/studio/preview.js';

const advance=(session,seconds)=>{for(let i=0;i<Math.round(seconds*60);i++)session.step(1/60);};

test('engine and scopes are isolated, snapshots frozen, commands allowlisted, cleanup owned',()=>{
  const a=createPhysioSession(),b=createPhysioSession();
  const display=createDisplayState(),exchange=createScopeExchange({session:a,display});
  const simulation=exchange.channel('simulation'),selection=exchange.channel('selection'),control=exchange.channel('control');
  assert.equal(exchange.channel('missing'),null);
  assert.deepEqual(simulation.value,{running:true,gravity:-9.81,timeScale:1,count:3});
  assert(Object.isFrozen(selection.value.props));assert(Object.isFrozen(selection.value.props[0].position));
  assert.throws(()=>{selection.value.props[0].position[0]=999;},TypeError);
  let updates=0;const unsubscribe=simulation.subscribe(()=>updates++);
  assert.equal(updates,1);simulation.setGravity(-4);assert.equal(a.snapshot().gravity,-4);assert.equal(b.snapshot().gravity,-9.81);
  assert.throws(()=>simulation.dispatch('dispose'),/Unknown scope command/);
  assert.equal(selection.select('nonexistent'),false);
  unsubscribe();const before=updates;simulation.setTimeScale(.5);assert.equal(updates,before);
  let displayUpdates=0;const visual=exchange.channel('display');visual.subscribe(()=>displayUpdates++);
  assert.equal(displayUpdates,1);assert.equal(visual.value.animationGait,'auto');
  assert.equal(visual.setAnimationGait('jog'),'jog');assert.equal(visual.value.animationGait,'jog');
  assert.throws(()=>visual.setAnimationGait('unknown'),/Unknown gait/);assert.equal(displayUpdates,2);
  exchange.dispose();display.setGridVisible(false);assert.equal(displayUpdates,2);
  assert.equal(simulation.value,undefined);assert.throws(()=>simulation.setRunning(false),/disposed/);
  assert.equal(a.disposed,false); // exchange does not own host sources
  display.dispose();a.dispose();b.dispose();assert.equal(a.dispose(),false);
});

test('session really simulates, selects, edits, removes, resets, pauses and disposes',()=>{
  const session=createPhysioSession();const physics=session.physio,world=physics.world;
  advance(session,2);const settled=session.snapshot();assert(settled.props.find(p=>p.id==='ball-1').position[1]<.3);
  assert.equal(session.select('missing'),false);assert.equal(session.select('ball-1'),true);
  assert.equal(session.setSelectedMass(5),true);assert.equal(session.snapshot().selected.mass,5);
  assert.throws(()=>session.setSelectedMass(0),/mass/);assert.throws(()=>session.setGravity(1),/gravity/);
  const oldX=session.snapshot().selected.position[0];session.impulseSelected([8,2,0]);advance(session,.6);
  assert(session.snapshot().selected.position[0]>oldX+.1,'impulse did not move body');
  const before=session.snapshot().props.length;const added=session.addProp('box');
  assert.equal(session.snapshot().props.length,before+1);assert.equal(session.snapshot().selectedId,added);
  assert.equal(session.removeSelected(),true);assert.equal(session.snapshot().props.length,before);
  session.setRunning(false);const stationary=session.snapshot().actor.position;session.pressKey('KeyW');advance(session,.6);
  assert.deepEqual(session.snapshot().actor.position,stationary);assert.equal(session.stepOnce(),true);
  session.setRunning(true);assert.equal(session.stepOnce(),false);session.pressKey('KeyW');advance(session,.5);session.releaseKey('KeyW');
  assert(session.snapshot().actor.position[2]<-.2);
  session.reset();const reset=session.snapshot();assert.equal(reset.props.length,3);assert.equal(reset.selectedId,null);
  assert.deepEqual(reset.actor.position,[0,0,0]);assert.equal(reset.running,true);assert.equal(reset.gravity,-9.81);
  assert(session.beginGrab('ball-1',[.92,.24,.24]));assert(world.constraints.length>=2);
  session.dispose();assert.equal(world.bodies.length,0);assert.equal(world.constraints.length,0);assert.equal(physics.disposed,true);
  assert.throws(()=>session.snapshot(),/disposed/);
});

test('studio actor pushes a settled prop using the shared Physio movement bridge',()=>{
  const s=createPhysioSession({initialProps:[{id:'target',type:'sphere',radiusM:.23,mass:2,positionM:[0,.23,-1]}]});
  advance(s,2);const before=s.snapshot().props[0].position[2];
  s.pressKey('KeyW');advance(s,.9);s.releaseKey('KeyW');advance(s,.3);
  const state=s.snapshot();assert(state.actor.position[2]<-.5);assert(state.props[0].position[2]<before-.1,JSON.stringify(state));
  s.dispose();
});

test('small character controller supports movement, jump, posture, bounds and teleport',()=>{
  const root={position:{x:0,y:0,z:0},rotation:{y:0}};
  const c=createCharacterController({root,bounds:{minX:-1,maxX:1,minZ:-1,maxZ:1}});
  assert.equal(c.toggleCrouch(),true);assert.equal(c.crouching,true);assert.equal(c.toggleProne(),true);assert.equal(c.crouching,false);assert.equal(c.prone,true);
  c.toggleProne();c.pressKey('KeyW');for(let i=0;i<120;i++)c.update(1/60);assert(root.position.z>=-1.0001 && root.position.z<-.5);
  c.clearKeys();assert.equal(c.jump(),true);c.update(1/60);assert(root.position.y>0);assert.equal(c.toggleCrouch(),false);
  c.teleport([.2,0,.3]);assert.deepEqual(c.snapshot().position,[.2,0,.3]);assert.equal(c.snapshot().speed,0);
  c.dispose();assert.throws(()=>c.pressKey('KeyW'),/disposed/);
  assert.throws(()=>createMotionControllerClass({}),/complete host animation/);
});

const angleDifference=(a,b)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)));
const stepController=(controller,frames=40)=>{for(let i=0;i<frames;i++)controller.update(1/60);};

test('Physio first-person camera resolves eye, then head/neck, and rejects a pelvis-level anchor',()=>{
  const config={firstPerson:{eyeHeightStandM:1.66,eyeHeightCrouchM:1.12,eyeHeightProneM:.3,headBoneEyeOffsetM:.11}};
  const actor={position:[0,0,0],crouching:false,prone:false};
  assert.deepEqual(resolvePhysioEyePoint({eye:{x:0,y:1.58,z:0},neck:{x:0,y:1.44,z:0},actor,config}),{x:0,y:1.58,z:0,source:'eyes'});
  assert.deepEqual(resolvePhysioEyePoint({eye:{x:0,y:.72,z:0},neck:{x:0,y:1.44,z:0},actor,config}),{x:0,y:1.55,z:0,source:'neck'});
  assert.deepEqual(resolvePhysioEyePoint({actor:{...actor,crouching:true},config}),{x:0,y:1.12,z:0,source:'body-height'});
});

test('visible reticle sends Physio world aim ray into controller; hidden reticle clears it',()=>{
  const root={position:{x:0,y:0,z:0},rotation:{y:0}},c=createCharacterController({root});
  const origin={x:2,y:1.6,z:-4},target={x:0,y:1.4,z:0};
  c.setCameraView({yaw:1.2,reticleVisible:true,aimOrigin:origin,aimPoint:target});
  assert.deepEqual(c.cameraAimRay.origin,[2,1.6,-4]);assert.deepEqual(c.cameraAimRay.target,[0,1.4,0]);
  assert(Math.abs(c.cameraAimRay.direction[0]+2/Math.hypot(2,.2,4))<1e-9);
  const rayYaw=Math.atan2(2,-4);for(let i=0;i<20;i++)c.update(1/60);
  assert(angleDifference(root.rotation.y,rayYaw+Math.PI)<.01,'reticle ray, not stale orbit input, sets the aimed body heading');
  c.setCameraView({yaw:1.2,reticleVisible:false,aimOrigin:origin,aimPoint:target});
  assert.equal(c.cameraAimRay,null);assert.equal(c.cameraCoupled,false);c.dispose();
});

test('camera reticle, free view and first person use Morphia-compatible body facing',()=>{
  const root={position:{x:0,y:0,z:0},rotation:{y:0}};
  const c=createCharacterController({root});
  // Older hosts that only supply yaw retain the velocity-facing controller.
  c.setCameraYaw(.42);c.pressKey('KeyD');stepController(c);
  assert(angleDifference(root.rotation.y,Math.PI/2+.42)<.02);
  assert.equal(c.cameraCoupled,false);
  c.teleport();c.setCameraView({yaw:.42,reticleVisible:true});stepController(c);
  const facing=.42+Math.PI;
  assert(angleDifference(root.rotation.y,facing)<.001,'reticle locks the idle body to camera forward');
  for(const key of ['KeyD','KeyA','KeyS']){
    const p={...root.position};c.pressKey(key);stepController(c,20);c.releaseKey(key);
    assert(Math.hypot(root.position.x-p.x,root.position.z-p.z)>.12,`${key} must displace the physical root`);
    assert(angleDifference(root.rotation.y,facing)<.001,`${key} must not turn the coupled body`);
    c.clearKeys();
  }
  // Camera can orbit a stationary body with no reticle; moving then turns it.
  const before=root.rotation.y;c.setCameraView({yaw:1.1,reticleVisible:false});stepController(c,20);
  assert(angleDifference(root.rotation.y,before)<1e-8);
  c.pressKey('KeyD');stepController(c);assert(angleDifference(root.rotation.y,1.1+Math.PI/2)<.02);
  c.clearKeys();
  // First person is rigid even when the reticle flag is false and no update
  // runs: a paused simulation must not let the camera orbit the body either.
  c.setCameraView({yaw:-2.9,reticleVisible:false,firstPerson:true});
  assert.equal(c.cameraFirstPerson,true);assert.equal(c.cameraCoupled,true);
  assert(angleDifference(root.rotation.y,-2.9+Math.PI)<1e-8);
  c.setCameraView({yaw:2.9,firstPerson:true});
  assert(angleDifference(root.rotation.y,2.9+Math.PI)<1e-8,'shortest arc across ±π');
  c.setCameraView({yaw:2.9,reticleVisible:false,firstPerson:false});
  assert.equal(c.cameraCoupled,false);assert.equal(c.cameraFirstPerson,false);
  c.dispose();
});

test('reticle disables a velocity-reversal pivot while free view permits it',()=>{
  const root={position:{x:0,y:0,z:0},rotation:{y:0}};
  const c=createCharacterController({root,physicsConfig:{move:{pivotMinSpeed:.1,pivotTime:.3}}});
  c.setCameraView({yaw:0,reticleVisible:true});c.pressKey('KeyD');stepController(c,20);
  c.releaseKey('KeyD');c.pressKey('KeyA');c.update(1/60);
  assert.equal(c.physics.state.pivotT,0,'aimed strafe reversal must not plant for a turn');
  c.teleport();c.setCameraView({yaw:0,reticleVisible:false});c.pressKey('KeyD');stepController(c,20);
  c.releaseKey('KeyD');c.pressKey('KeyA');c.update(1/60);
  assert(c.physics.state.pivotT>0,'velocity-facing reversal uses the existing pivot');
  c.dispose();
});

test('session exposes camera view without forcing standalone camera coupling',()=>{
  const s=createPhysioSession({initialProps:[]});
  s.setCameraYaw(0);assert.equal(s.controller.cameraCoupled,false);
  s.setRunning(false);s.setCameraView({yaw:.8,firstPerson:true,reticleVisible:false});
  assert(angleDifference(s.snapshot().actor.rotationY,.8+Math.PI)<1e-8);
  assert.equal(s.snapshot().running,false);
  s.setCameraView({yaw:.8,firstPerson:false,reticleVisible:false});assert.equal(s.controller.cameraCoupled,false);
  s.dispose();assert.throws(()=>s.setCameraView({yaw:0}),/disposed/);
});

class FakeButton extends EventTarget {
  constructor(key){super();this.dataset={move:key};this.disabled=false;const values=new Set();this.classList={add:x=>values.add(x),remove:x=>values.delete(x),contains:x=>values.has(x)};}
  setPointerCapture(){}
}
function event(type,props={}){const value=new Event(type,{cancelable:true});for(const [name,v] of Object.entries(props))Object.defineProperty(value,name,{value:v});return value;}
test('input plugin handles keyboard/touch and releases listeners on dispose',()=>{
  const target=new EventTarget(),button=new FakeButton('up');const calls=[];
  const engine={pressKey:k=>calls.push(['down',k]),releaseKey:k=>calls.push(['up',k]),clearKeys:()=>calls.push(['clear']),jump:()=>calls.push(['jump']),toggleCrouch:()=>calls.push(['crouch']),toggleProne:()=>calls.push(['prone'])};
  let enabled=true;const input=bindCharacterInput({engine,target,root:{querySelectorAll:()=>[button]},isEnabled:()=>enabled});
  target.dispatchEvent(event('keydown',{code:'KeyW',repeat:false}));target.dispatchEvent(event('keyup',{code:'KeyW'}));
  target.dispatchEvent(event('keydown',{code:'Space',repeat:false}));target.dispatchEvent(event('keydown',{code:'KeyC',repeat:false}));
  button.dispatchEvent(event('pointerdown',{pointerId:1}));assert(button.classList.contains('pressed'));
  button.dispatchEvent(event('pointerup',{pointerId:1}));assert(!button.classList.contains('pressed'));
  enabled=false;const n=calls.length;target.dispatchEvent(event('keydown',{code:'KeyD',repeat:false}));assert.equal(calls.length,n);
  target.dispatchEvent(event('blur'));assert(calls.some(c=>c[0]==='jump'));assert(calls.some(c=>c[0]==='crouch'));assert(calls.some(c=>c[1]==='up'));
  input.dispose();const after=calls.length;target.dispatchEvent(event('keydown',{code:'KeyW'}));button.dispatchEvent(event('pointerdown',{pointerId:2}));assert.equal(calls.length,after);assert.equal(input.dispose(),false);
});

test('plain PhysioWorld root export remains compatible',()=>{const world=new PhysioWorld();assert.equal(world.dispose(),true);});
