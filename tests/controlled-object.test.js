import test from 'node:test';import assert from 'node:assert/strict';
import {createPhysioSession,PropController} from '../api/engine.js';

// One entity ecosystem: the capsule is an ordinary character entry and
// selecting any possessable entity makes it the controlled one. The
// combobox (setPlayerModel) morphs the controlled entity's form in place.
test('selected scene entity becomes the controlled entity; combobox morphs form in place',()=>{
 const s=createPhysioSession();try{
  assert.equal(s.snapshot().playerModel,'capsule');
  assert.equal(s.snapshot().controlledId,'capsule');assert.equal(s.snapshot().controlledKind,'character');
  s.select('box-1');
  assert.equal(s.snapshot().selectedId,'box-1');assert.equal(s.snapshot().controlledId,'box-1');
  assert.equal(s.snapshot().props.length,4);assert(s.playerProp instanceof PropController);
  const boxEntry=s.getEntries().find(x=>x.id==='box-1').entry;
  assert.equal(s.playerProp.body,boxEntry.body,'possession wraps the scene entity itself');
  s.select('capsule');
  assert.equal(s.snapshot().controlledId,'capsule');assert.equal(s.playerProp,null);assert.equal(s.snapshot().selectedId,'capsule');
  // Morph: switching the combobox form to sphere REPLACES the controlled
  // capsule entity in place — the capsule entry is gone, a sphere entry
  // stands at the capsule's spot and is possessed. No teleports, no temps.
  const capsuleBody=s.getEntries().find(x=>x.id==='capsule').entry.body;
  const capXZ=[capsuleBody.position.x,capsuleBody.position.z];
  s.setPlayerModel('sphere');
  assert.equal(s.snapshot().playerModel,'sphere');
  assert(!s.getEntries().some(x=>x.id==='capsule'),'capsule entity was replaced by the sphere form');
  const morphId=s.snapshot().controlledId;
  assert.equal(s.snapshot().props.find(p=>p.id===morphId).type,'sphere');
  assert.equal(s.playerProp.body,s.getEntries().find(x=>x.id===morphId).entry.body,'possession wraps the morphed sphere itself');
  assert(Math.hypot(s.playerProp.body.position.x-capXZ[0],s.playerProp.body.position.z-capXZ[1])<.05,'sphere morphed in place at the capsule position');
  assert(s.playerProp instanceof PropController);
  const body=s.playerProp.body;for(let i=0;i<180;i++)s.step(1/120);assert(s.playerProp.grounded);
  const before=[body.position.x,body.position.z];s.pressKey('KeyW');for(let i=0;i<120;i++)s.step(1/120);s.releaseKey('KeyW');assert(Math.hypot(body.position.x-before[0],body.position.z-before[1])>.1);
  for(let i=0;i<240&&!s.playerProp.grounded;i++)s.step(1/120);assert(s.jump());assert(body.velocity.y>0);assert.equal(s.toggleCrouch(),false);
  // Selecting a scene entity possesses it as-is.
  s.select('box-1');assert.equal(s.snapshot().controlledId,'box-1');assert.equal(s.playerProp.body,boxEntry.body);assert.notEqual(s.playerProp.body,body);
  s.reset();assert.equal(s.snapshot().controlledId,'capsule');assert.equal(s.snapshot().playerModel,'capsule');assert.equal(s.snapshot().props.length,4);assert.equal(s.playerProp,null);
  // Morph capsule -> box -> capsule: the controlled entity is replaced in
  // place each time; the canonical capsule entry returns on morph back.
  s.setPlayerModel('box');assert.equal(s.snapshot().playerModel,'box');assert(s.playerProp);assert(!s.getEntries().some(x=>x.id==='capsule'));
  s.setPlayerModel('capsule');assert.equal(s.playerProp,null);assert.equal(s.snapshot().playerModel,'capsule');assert.equal(s.snapshot().controlledId,'capsule');
  assert(s.getEntries().some(x=>x.id==='capsule'),'capsule entry recreated by morph-back');
 }finally{s.dispose()}
});

test('character entity is possessed kinematically and restored dynamic; bag is anchored dynamic',()=>{
 const s=createPhysioSession();try{
  const characterId=s.addProp('character');
  const bagId=s.addProp('pendulumBag');
  const bag=s.snapshot().props.find(p=>p.id===bagId);
  assert.equal(bag.kind,'dynamic');assert.equal(bag.possessable,false);
  s.select(bagId);assert.equal(s.snapshot().selectedId,bagId);assert.equal(s.snapshot().controlledId,characterId,'bag selection never possesses (previous entity stays controlled)');
  s.select(characterId);
  assert.equal(s.snapshot().controlledId,characterId);assert.equal(s.snapshot().controlledKind,'character');
  const entry=s.getEntries().find(x=>x.id===characterId).entry;
  assert.equal(entry.body.type,4,'possessed character body is kinematic');
  for(let i=0;i<240;i++)s.step(1/60);
  const before=[entry.body.position.x,entry.body.position.z];
  s.pressKey('KeyW');for(let i=0;i<90;i++)s.step(1/60);s.releaseKey('KeyW');
  assert(Math.hypot(entry.body.position.x-before[0],entry.body.position.z-before[1])>.1,'keyboard drives the possessed character');
  assert(Math.abs(entry.body.quaternion.x)<.01&&Math.abs(entry.body.quaternion.z)<.01,'possessed character stays upright');
  assert.equal(s.toggleCrouch(),true);assert.equal(s.snapshot().actor.crouching,true);s.toggleCrouch();
  s.select('capsule');
  assert.equal(entry.body.type,1,'released character is dynamic again');
 }finally{s.dispose()}
});

test('possessed prop overlapping the parked capsule settles and sleeps (no per-step teleport jitter)',()=>{
 const s=createPhysioSession();try{
  s.select('capsule');
  const boxId=s.addProp('box'); // auto-possessed; capsule actor parked at origin
  const entry=s.getEntries().find(x=>x.id===boxId).entry;
  entry.body.position.set(0,.24,0);entry.body.velocity.setZero();entry.body.angularVelocity.setZero();entry.body.wakeUp();
  for(let i=0;i<600;i++)s.step(1/60);
  const settled=[entry.body.position.x,entry.body.position.y,entry.body.position.z];
  for(let i=0;i<240;i++)s.step(1/60);
  const later=[entry.body.position.x,entry.body.position.y,entry.body.position.z];
  assert(Math.hypot(later[0]-settled[0],later[1]-settled[1],later[2]-settled[2])<.01,'prop overlapping the parked capsule must come to rest, not jitter forever');
  assert(entry.body.velocity.length()<.05,'prop velocity decays to rest after ejection from the capsule volume');
 }finally{s.dispose()}
});

test('character drag: possessed character releases to dynamic for the drag, re-possesses on select',()=>{
 const s=createPhysioSession();try{
  const cid=s.addProp('character'); // auto-possessed, kinematic
  const entry=s.getEntries().find(x=>x.id===cid).entry;
  assert.equal(entry.body.type,4,'possessed character starts kinematic');
  const grabPoint=[entry.body.position.x,entry.body.position.y,entry.body.position.z];
  assert.equal(s.beginCharacterDrag(cid,grabPoint),true);
  assert.equal(entry.body.type,1,'dragged character is dynamic');
  assert.equal(s.snapshot().controlledId,cid,'control stays with the dragged entity during the drag');
  const before=[entry.body.position.x,entry.body.position.z];
  s.moveGrab([before[0]+1.4,entry.body.position.y,before[1]+.5]);
  for(let i=0;i<300;i++)s.step(1/60);
  assert(Math.hypot(entry.body.position.x-before[0],entry.body.position.z-before[1])>.35,'grab constraint drags the character');
  s.endGrab();s.select(cid);
  assert.equal(s.snapshot().controlledId,cid);assert.equal(entry.body.type,4,'dropped character is possessed (kinematic) again');
  // Free character (not possessed) drags the same way.
  s.select('capsule');
  assert.equal(s.beginCharacterDrag(cid,[entry.body.position.x,entry.body.position.y,entry.body.position.z]),true);
  assert.equal(s.snapshot().controlledId,'capsule');
  s.endGrab();
 }finally{s.dispose()}
});

test('static lamp post entity: immovable, selectable, never possessed or grabbed',()=>{
 const s=createPhysioSession();try{
  const lampId=s.addProp('lampPost');
  const lamp=s.snapshot().props.find(p=>p.id===lampId);
  assert.equal(lamp.kind,'static');assert.equal(lamp.possessable,false);assert.equal(lamp.mass,0);
  const entry=s.getEntries().find(x=>x.id===lampId).entry;
  assert.equal(entry.body.type,2,'lamp body is STATIC (cannon-es)');
  assert.equal(s.snapshot().controlledId,'capsule','adding a static entity never possesses it');
  const pos=[entry.body.position.x,entry.body.position.y,entry.body.position.z];
  for(let i=0;i<240;i++)s.step(1/60);
  assert.deepEqual([entry.body.position.x,entry.body.position.y,entry.body.position.z],pos,'static entity never moves');
  s.select(lampId);assert.equal(s.snapshot().selectedId,lampId);assert.equal(s.snapshot().controlledId,'capsule','static selection never possesses');
  assert.equal(s.setSelectedMass(50),false,'static mass cannot be edited into a dynamic body');
  assert.equal(s.impulseSelected([5,3,0]),false,'static impulse is refused');
  assert.equal(s.beginGrab(lampId,[pos[0],pos[1],pos[2]]),false,'static entity cannot be grabbed');
  // A dynamic sphere dropped on the lamp collides but the lamp stays put.
  const ballId=s.addProp('sphere');
  const ball=s.getEntries().find(x=>x.id===ballId).entry;
  ball.body.position.set(pos[0],pos[1]+2.2,pos[2]);ball.body.velocity.setZero();ball.body.wakeUp();
  for(let i=0;i<240;i++)s.step(1/60);
  assert.deepEqual([entry.body.position.x,entry.body.position.y,entry.body.position.z],pos,'lamp unmoved after collision');
 }finally{s.dispose()}
});
