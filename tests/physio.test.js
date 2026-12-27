import { test } from 'node:test';
import assert from 'node:assert/strict';
import {PhysioWorld, CANNON, GROUPS, applyEnvironmentEffects} from '../src/app/engine/physics/index.js';
const advance = (p, seconds, dt = 1/120) => { for (let i = 0; i < Math.round(seconds / dt); i++) p.step(dt); };

test('gravity, ground, prop-to-prop contacts, and disposal are real', () => {
  const p = new PhysioWorld();
  const box = p.createProp({type:'box',positionM:[0,.22,0],halfExtentsM:[.2,.2,.2],mass:3});
  const ball = p.createProp({type:'sphere',positionM:[0,2,0],radiusM:.2,mass:2});
  advance(p,1.5);
  assert(ball.body.position.y < 1, `gravity did not pull the ball: ${ball.body.position.y}`);
  assert(ball.body.position.y > .35, `ball fell through crate: ${ball.body.position.y}`);
  assert(box.body.position.y > .18 && box.body.position.y < .24);
  assert.equal(p.props.size,2); p.dispose(); assert.equal(p.world.bodies.length,0); assert.equal(p.world.constraints.length,0);
});

test('static boxes and tilted ramps are colliders, replaceable without leaks', () => {
  const p=new PhysioWorld();
  p.setEnvironment({boxes:[{position:[2,.5,0],halfExtents:[.5,.5,.5]}],ramps:[{axis:'x',minXM:-2,maxXM:0,minZM:-1,maxZM:1,hStartM:.6,hEndM:0}]});
  const ball=p.createProp({positionM:[2,2,0],radiusM:.2}); advance(p,1.5);
  assert(ball.body.position.y > 1.12 && ball.body.position.y < 1.28, `platform top: ${ball.body.position.y}`);
  assert.equal(p.statics.length,2); assert(p.statics[1].quaternion.z < 0);
  p.setEnvironment({}); assert.equal(p.statics.length,0); advance(p,1); assert(ball.body.position.y < .35); p.dispose();
});

test('scene boxes convert units and origin while ramps and cylinders stay in metres', () => {
  const p=new PhysioWorld({floor:false});
  p.setEnvironment({unitsPerMeter:260,origin:[260,0,0],
    boxes:[{position:[520,26,0],halfExtents:[130,26,130]}],
    ramps:[{axis:'x',minXM:-2,maxXM:0,minZM:-1,maxZM:1,hStartM:.6,hEndM:0}],
    cylinders:[{xM:3,zM:4,radiusM:.4,heightM:1.2}]});
  const [box,ramp,cylinder]=p.statics;assert.equal(p.statics.length,3);
  assert.equal(box.position.x,1);assert.equal(box.position.y,.1);
  assert.equal(box.shapes[0].halfExtents.x,.5);assert.equal(box.collisionFilterMask,GROUPS.PROP);
  assert.equal(ramp.position.x,-1);assert.equal(cylinder.position.x,3);assert.equal(cylinder.position.z,4);
  assert.equal(cylinder.position.y,.6);assert.equal(cylinder.collisionFilterMask,GROUPS.PROP|GROUPS.RAGDOLL);
  p.setEnvironment({boxes:[{position:[0,.1,0],halfExtents:[.5,.1,.5]}],walkableRagdoll:false});
  assert.equal(p.statics[0].collisionFilterMask,GROUPS.PROP|GROUPS.RAGDOLL);
  p.dispose();assert.equal(p.world.bodies.length,0);
});

test('pendulum is hinged and moves when struck; removing clears anchor and constraint', () => {
  const p=new PhysioWorld(); const bag=p.createProp({type:'pendulumBag',positionM:[0,1.24,0],anchorM:[0,2.42,0],mass:15,heightM:.86});
  assert.equal(p.world.constraints.length,1); p.impulse(bag,[8,0,0]); advance(p,.3);
  assert(bag.body.position.x>.04, `bag did not swing: ${bag.body.position.x}`);
  assert(Math.abs(bag.body.position.x)<1, 'hinge failed'); p.removeProp(bag);
  assert.equal(p.world.constraints.length,0); assert.equal(p.world.bodies.length,1); p.dispose();
});

test('water buoyancy/drag, pool bounds and terrain are active', () => {
  const p=new PhysioWorld();
  p.setEnvironment({pools:[{type:'water',xM:0,zM:0,halfXM:2,halfZM:2,waterLevelM:.3}]});
  const ball=p.createProp({positionM:[0,.16,0],radiusM:.16,mass:1.6,buoyant:true,boundsM:{minXM:-.5,maxXM:.5,minZM:-.5,maxZM:.5,maxYM:.45}});
  advance(p,2); assert(ball.body.position.y>.18 && ball.body.position.y<.65, `water height ${ball.body.position.y}`);
  ball.body.position.set(.49,.2,0);ball.body.velocity.set(2,0,0);advance(p,1/120);
  assert(ball.body.position.x<.4 && ball.body.velocity.x<0, 'pool boundary did not reflect');
  p.pools=[];p.heightfield={heightAtMeters:()=>1};ball.body.position.set(0,.3,0);advance(p,1/120);assert(ball.body.position.y>1.1);p.dispose();
});

test('contact with moving kinematic actor and directional strike move props', () => {
  const p=new PhysioWorld(); const ball=p.createProp({positionM:[0,.25,0],radiusM:.24,mass:2});
  p.addActor('player',{position:[-1,0,0]});
  for(let i=0;i<90;i++){p.moveActor('player',[-1+i*.018,0,0]);p.step(1/60);}
  assert(ball.body.position.x>.10,`actor failed to push ball: ${ball.body.position.x}`);
  const before=ball.body.velocity.x;
  assert.equal(p.strike({x:ball.body.position.x-.5,y:ball.body.position.y,z:0},{x:1,y:0,z:0},2,15),1);
  assert(ball.body.velocity.x>before); p.removeActor('player');p.dispose();
});

test('a character can wake and push settled balls and crates after standing idle', () => {
  for (const spec of [
    {type:'sphere',positionM:[0,.24,0],radiusM:.24,mass:2},
    {type:'box',positionM:[0,.2,0],halfExtentsM:[.2,.2,.2],mass:3},
  ]) {
    const p=new PhysioWorld(),prop=p.createProp(spec);
    const actor=p.addActor('player',{position:[-1,0,0]});
    advance(p,4);
    assert.equal(prop.body.sleepState,CANNON.Body.SLEEPING,'settled prop must actually be asleep');
    const before=prop.body.position.x;
    for(let i=0;i<100;i++){p.moveActor('player',[-1+(i+1)*.012,0,0]);p.step(1/60)}
    assert(prop.body.position.x>before+.08,`${spec.type} was not pushed after idle; actor state ${actor.body.sleepState}, prop state ${prop.body.sleepState}`);
    assert.equal(actor.body.sleepState,CANNON.Body.AWAKE,'kinematic character must not sleep');
    p.dispose();
  }
});

test('very slow character movement still wakes a sleeping object', () => {
  const p=new PhysioWorld(),ball=p.createProp({positionM:[0,.24,0],radiusM:.24,mass:2});
  const actor=p.addActor('player',{position:[-.57,0,0]});advance(p,4);
  assert.equal(ball.body.sleepState,CANNON.Body.SLEEPING);
  const before=ball.body.position.x;
  for(let i=0;i<280;i++){p.moveActor('player',[-.57+(i+1)*.001,0,0]);p.step(1/60)}
  assert(ball.body.position.x>before+.04,`slow contact did not wake the ball; actor ${actor.body.sleepState}, ball ${ball.body.sleepState}`);
  p.dispose();
});

test('independent player and NPC proxies of different heights wake their own props after idle', () => {
  const p=new PhysioWorld();
  const balls=[-2,2].map(z=>p.createProp({positionM:[0,.24,z],radiusM:.24,mass:2}));
  const actors=[['player',1.25,-2],['npc',2.05,2]].map(([id,height,z])=>p.addActor(id,{position:[-1,0,z],height}));
  advance(p,4);
  for(const ball of balls)assert.equal(ball.body.sleepState,CANNON.Body.SLEEPING);
  for(let i=0;i<100;i++){
    p.moveActor('player',[-1+(i+1)*.012,0,-2]);
    p.moveActor('npc',[-1+(i+1)*.012,0,2]);
    p.step(1/60);
  }
  for(const [i,ball] of balls.entries())assert(ball.body.position.x>.08,`${actors[i].id} failed to push its ball`);
  assert(actors.every(a=>a.body.sleepState===CANNON.Body.AWAKE));
  p.dispose();
});

test('a stationary awake character does not keep a resting prop awake', () => {
  const p=new PhysioWorld(),ball=p.createProp({positionM:[0,.24,0],radiusM:.24,mass:2});
  const actor=p.addActor('idle',{position:[-.52,0,0]});advance(p,5);
  assert.equal(actor.body.sleepState,CANNON.Body.AWAKE);
  assert.equal(ball.body.sleepState,CANNON.Body.SLEEPING,'idle actors should not continuously wake props');
  p.dispose();
});

test('teleporting an actor does not sweep and launch sleeping props', () => {
  const p=new PhysioWorld(),ball=p.createProp({positionM:[0,.24,0],radiusM:.24,mass:2});
  p.addActor('player',{position:[-2,0,0]});advance(p,4);
  const before=ball.body.position.clone();
  p.moveActor('player',[2,0,0],{teleport:true});p.step(1/60);
  assert(ball.body.position.distanceTo(before)<.001);
  assert.equal(ball.body.sleepState,CANNON.Body.SLEEPING);p.dispose();
});

test('grab, move, release and cleanup constraints; throw speed is bounded', () => {
  const p=new PhysioWorld();const box=p.createProp({type:'box',positionM:[0,.3,0]});
  const g=p.grab(box,[0,.3,0]);assert(g);p.moveGrab(g,[1,1,0]);advance(p,.5);
  assert(box.body.position.x>.5 && box.body.position.y>.5,`drag failed ${box.body.position}`);
  p.releaseGrab(g,[100,0,0]);assert(box.body.velocity.length()<=12.001);assert.equal(p.world.constraints.length,0);
  const again=p.grab(box,box.body.position);p.removeProp(box);assert(!p.grabs.has(again));assert.equal(p.world.constraints.length,0);p.dispose();
});

test('borrowed worlds keep gravity, host bodies, and stepping policy', () => {
  const w=new CANNON.World();w.gravity.set(0,-3,0);const host=new CANNON.Body({mass:0});w.addBody(host);
  const p=new PhysioWorld({world:w});assert.equal(w.gravity.y,-3);assert.throws(()=>p.step(.01),/Borrowed/);
  const ball=p.createProp();applyEnvironmentEffects({world:w,props:p.props,dt:1/60});w.step(1/60);
  assert(ball.body.position.y<.5);
  assert.equal(p.removeProp({body:host}),false,'a foreign host body cannot be removed through a prop-shaped object');
  assert(w.bodies.includes(host));
  assert.equal(p.removeProp(ball),true);assert.equal(p.removeProp(ball),false,'removal is idempotent');
  p.dispose();assert.equal(w.bodies.length,1);assert.equal(w.bodies[0],host);
});
