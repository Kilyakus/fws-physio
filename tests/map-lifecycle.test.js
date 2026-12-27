import test from 'node:test';import assert from 'node:assert/strict';
import {createPhysioSession} from '../src/app/engine/simulation/session.js';
import {createMapCollision} from '../src/plugins/worlds/map-collision.js';
import {createPhysioMapAdapter} from '../src/plugins/worlds/physio-adapter.js';

test('metre-based map supports capsule on stairs and ramps and blocks walls and cylinders',()=>{
 const collide=createMapCollision({boxes:[{position:[0,.1,0],halfExtents:[1,.1,1]},{position:[3,1,0],halfExtents:[.2,1,1],isWall:true}],ramps:[{axis:'z',minXM:-1,maxXM:1,minZM:2,maxZM:4,hStartM:0,hEndM:.5}],cylinders:[{xM:-3,zM:0,radiusM:.2,heightM:2}]});
 assert.equal(collide({x:0,y:.15,z:0},.28),.2);
 assert.equal(collide({x:0,y:.25,z:3},.28),.25);
 const pos={x:2.6,y:0,z:0};collide(pos,.28);assert(Math.abs(pos.x-2.52)<1e-8);
 const col={x:-2.7,y:0,z:0};collide(col,.28);assert(Math.abs(col.x+2.52)<1e-8);
});
test('rotated parapet collider matches its visible segment (no invisible protrusion)',()=>{
 const R=13.05,angle=Math.PI/4,cx=Math.sin(angle)*R,cz=Math.cos(angle)*R;
 const collide=createMapCollision({boxes:[{position:[cx,.21,cz],halfExtents:[1.64,.21,.16],rotationY:angle,isWall:true}]});
 // Approach the segment head-on from the arena centre at radius 12.7 m: the
 // visible inner face is at R-.16=12.89, so the capsule (r=.28) must stop
 // exactly at R-.16-.28=12.61 — not earlier, as an axis-aligned square did.
 const d=12.7,pos={x:Math.sin(angle)*d,y:0,z:Math.cos(angle)*d};
 collide(pos,.28);
 const stopped=Math.hypot(pos.x,pos.z);
 assert(Math.abs(stopped-(R-.16-.28))<1e-9,`stopped at ${stopped}, expected ${R-.44}`);
 assert(Math.abs(pos.x-pos.z)<1e-9,'push-out stays on the radial direction');
});
test('map cleanup does not remove user props and reset rebuilds owned map props',()=>{
 const s=createPhysioSession({initialProps:[]}),cleanup=[];const user=s.addProp('box');
 const context=createPhysioMapAdapter(s)({own:fn=>cleanup.push(fn)});
 context.physics.addBox({position:[2,.2,0],halfExtents:[.3,.2,.3]});context.physics.addPool({type:'water',xM:1,zM:1,halfXM:1,halfZM:1});
 context.state.mapBridge.spawnMapProp({type:'sphere',positionM:[0,1,1],radiusM:.2});context.commitPhysics();
 assert.equal(s.snapshot().props.length,3);assert.equal(s.physio.statics.length,1);
 cleanup.forEach(fn=>fn());assert.equal(s.snapshot().props.length,2);assert(s.snapshot().props.some(x=>x.id===user),'user prop survives cleanup');assert.equal(s.physio.statics.length,0);assert.equal(s.physio.pools.length,0);s.dispose();
});

test('Gym map settings are isolated by viewport context and reset on disposal', async()=>{
 const gym=await import('../src/plugins/worlds/gym/world.js');
 const a={},b={};
 assert.deepEqual(gym.getSettings(a),{props:true,waves:true});
 gym.updateSettings({props:false,waves:false},a);
 assert.deepEqual(gym.getSettings(a),{props:false,waves:false});
 assert.deepEqual(gym.getSettings(b),{props:true,waves:true});
 gym.updateSettings({waves:false},b);gym.dispose(a);
 assert.deepEqual(gym.getSettings(a),{props:true,waves:true});
 assert.deepEqual(gym.getSettings(b),{props:true,waves:false});gym.dispose(a);gym.dispose(b);
});

test('two live Gym instances keep map physics and settings isolated',async()=>{
 const THREE=await import('three'),{createViewportEnvironments,createViewportDisplay}=await import('framework-preparatorio/scopes/viewport3d');
 const gym=await import('../src/plugins/worlds/gym/world.js');
 const sessions=[createPhysioSession({initialProps:[]}),createPhysioSession({initialProps:[]})],displays=sessions.map(()=>createViewportDisplay());
 const envs=sessions.map((session,i)=>createViewportEnvironments({THREE,scene:new THREE.Scene(),camera:new THREE.PerspectiveCamera(),renderer:{}},{display:displays[i],environments:[{id:'gym',module:gym}],createContext:createPhysioMapAdapter(session),afterMount:ctx=>ctx.commitPhysics()}));
 try{
  assert.equal(await envs[0].set('gym'),true);assert.equal(await envs[1].set('gym'),true);
  assert.deepEqual(sessions.map(s=>s.snapshot().props.length),[25,25]);
  displays[0].list().find(x=>x.id==='map-setting-props').set(false);
  assert.deepEqual(sessions.map(s=>s.snapshot().props.length),[1,25]);
  await envs[0].set('studio');assert.equal(sessions[1].snapshot().props.length,25);
  envs[1].update(1/60);assert.equal(envs[1].currentId,'gym');
 } finally {envs.forEach(x=>x.dispose());displays.forEach(x=>x.dispose());sessions.forEach(x=>x.dispose());}
});
