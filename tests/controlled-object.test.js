import test from 'node:test';import assert from 'node:assert/strict';
import {createPhysioSession,PropController} from '../api/engine.js';

test('controlled model is independent of scene selection and shares actual Physio simulation',()=>{
 const s=createPhysioSession();try{
  assert.equal(s.snapshot().playerModel,'capsule');s.select('box-1');s.setPlayerModel('sphere');
  assert.equal(s.snapshot().selectedId,'box-1');assert.equal(s.snapshot().props.length,3);assert(s.playerProp instanceof PropController);
  const body=s.playerProp.body;for(let i=0;i<180;i++)s.step(1/120);assert(s.playerProp.grounded);
  const before=[body.position.x,body.position.z];s.pressKey('KeyW');for(let i=0;i<120;i++)s.step(1/120);s.releaseKey('KeyW');assert(Math.hypot(body.position.x-before[0],body.position.z-before[1])>.1);
  for(let i=0;i<240&&!s.playerProp.grounded;i++)s.step(1/120);assert(s.jump());assert(body.velocity.y>0);assert.equal(s.toggleCrouch(),false);
  s.setPlayerModel('box');assert.equal(s.snapshot().playerModel,'box');assert.notEqual(s.playerProp.body,body);assert.equal(s.snapshot().selectedId,'box-1');
  s.reset();assert.equal(s.snapshot().playerModel,'box');assert.equal(s.snapshot().props.length,3);assert(s.playerProp);s.setPlayerModel('capsule');assert.equal(s.playerProp,null);assert.equal(s.snapshot().playerModel,'capsule');assert(s.physio.actors.has('studio-character'));
 }finally{s.dispose()}
});
