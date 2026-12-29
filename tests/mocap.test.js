import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import * as THREE from 'three';
import {createCapsuleMannequin} from 'character-mannequin';
import {MOCAP_ANIMATIONS,mocapData,mocapEntry,MocapPlayer,createModelPoseRig,
  MocapLocomotionAnimator,measureSkinnedLowestPoint,sampleCurve} from 'fws-physio/animation';
import {createLocomotionState} from 'fws-physio/engine';

const hashes={
  'walk':'70749c787a09ccb51bc8f15fd7addbe7cfe8886e9d96aaa43f8c01ae14139b59',
  'jog':'d3fec2e416cd7a4f0af94daf3c10bde3d05e4c6a787451a5b95e18455f3daeab',
  'run':'84738b3210d829d692db1b3080b0e2195e274c8db98577141bff51c405e982f0',
  'sprint':'7295b93152498dffe3068bedd910a73a0f9935ef3698d4728e13bdf035838ff0',
  'jump':'e3b694c442c659915c2b8d3682f0a3e8fa3e44da06435b9a5532615d55254f4e',
  'crouch-idle':'280db883e53bd43d8ee337a55e750da293ce246d90881e99ff1c625d4719685c',
  'crouch-walk':'2e4e1cd23176532b0ce859759b151b66da4db5b6f5eac609157d4c5f5786752e',
};
function fixture({ground=false}={}){
  const body=createCapsuleMannequin({THREE}).build();
  const box=new THREE.Box3().setFromObject(body.group),scale=1.75/box.getSize(new THREE.Vector3()).y;
  body.group.scale.setScalar(scale);body.group.position.y=-box.min.y*scale;
  const root=new THREE.Group();root.add(body.group);root.updateMatrixWorld(true);
  const rig=createModelPoseRig(root);
  const animator=new MocapLocomotionAnimator({root,rig,groundAt:()=>0,measureLowestPoint:ground?measureSkinnedLowestPoint:null});
  const state=createLocomotionState();
  return {body,root,rig,animator,state};
}
function tick(f,n,options={},speed=0){
  const dt=1/60;f.state.moveVel.z=speed;
  for(let i=0;i<n;i++){
    f.root.position.z+=speed*dt;f.state.position.z=f.root.position.z;
    f.animator.update(dt,f.state,options);
  }
}
function localQ(f,name){return f.rig.bones.get(name).quaternion.clone();}

await test('seven sample files are byte-identical to the transferred source inventory',async()=>{
  assert.equal(MOCAP_ANIMATIONS.length,7);
  for(const [id,sha] of Object.entries(hashes)){
    const content=await readFile(new URL(`../src/app/engine/animation/clips/${id}/clip.js`,import.meta.url));
    assert.equal(createHash('sha256').update(content).digest('hex'),sha,id);
    assert.equal(mocapEntry(`mocap-${id}`).mocapKind,id);assert(mocapData(id));
  }
  assert.equal(mocapData('missing'),null);assert.equal(mocapEntry('bad'),null);
});

await test('each captured gait drives real mannequin bones; forced selection and speed blending use source data',()=>{
  const named={walk:'CMU 08_01',jog:'CMU 16_35',run:'CMU 09_01',sprint:'CMU 16_46'};
  const outputs={};
  for(const [kind,source] of Object.entries(named)){
    const f=fixture();tick(f,15,{running:true,forcedGait:kind},2.1);const q=localQ(f,'leftUpperLeg');
    tick(f,12,{running:true,forcedGait:kind},2.1);const q2=localQ(f,'leftUpperLeg');
    const actual=f.animator.lastState;
    assert.equal(actual.mode,'mocap-gait');assert.equal(actual.sources.length,1);
    assert(actual.sources[0].source.includes(source));assert.equal(actual.sources[0].weight,1);
    assert(q.angleTo(q2)>.035,`${kind}: upper leg did not move`);
    outputs[kind]=q2;
  }
  assert(outputs.walk.angleTo(outputs.run)>.03,'walk/run should not be identical bone poses');
  const f=fixture();tick(f,25,{running:true},2.4);
  assert(f.animator.lastState.sources.length>=1,'automatic gait must use CMU samples');
  assert.throws(()=>f.animator.update(0,f.state,{forcedGait:'invented'}),/Unknown captured gait/);
});

await test('body-relative left, right and backward travel uses directional leg paths',()=>{
  function sample(x,z){
    const f=fixture(),poses=[];f.state.moveVel.x=x;f.state.moveVel.z=z;
    for(let i=0;i<70;i++){
      f.root.position.x+=x/60;f.root.position.z+=z/60;
      f.state.position.x=f.root.position.x;f.state.position.z=f.root.position.z;
      f.animator.update(1/60,f.state,{forcedGait:'walk'});
      if(i>=25)poses.push(localQ(f,'leftUpperLeg'));
    }
    return {state:f.animator.lastState,poses};
  }
  const forward=sample(0,1.6),right=sample(-1.6,0),left=sample(1.6,0),back=sample(0,-1.6),diagonal=sample(-1.13,-1.13);
  assert.equal(forward.state.mode,'mocap-gait');assert(forward.state.sources[0].source.includes('CMU 08_01'));
  for(const [name,s] of Object.entries({right,left,back,diagonal})){
    assert.equal(s.state.mode,'directional-gait',`${name} must not play a forward-only clip`);
    assert.deepEqual(s.state.sources,[]);assert.equal(s.state.gait.captured,false);
    let variation=0;for(const a of s.poses)for(const b of s.poses)variation=Math.max(variation,a.angleTo(b));
    assert(variation>.06,`${name} must animate the actual upper-leg bone`);
  }
  assert(right.state.gait.right>.99&&left.state.gait.right<-.99);
  assert(back.state.gait.forward<-.99&&diagonal.state.gait.forward<-.70&&diagonal.state.gait.right>.70);
  assert(right.state.gait.strafeWeight>.95&&left.state.gait.strafeWeight>.95);
  assert(back.state.gait.backwardWeight>.95&&diagonal.state.gait.backwardWeight>.68);
  assert(right.poses.at(-1).angleTo(left.poses.at(-1))>.08,'left/right apply distinct bone poses');
  assert(right.poses.at(-1).angleTo(forward.poses.at(-1))>.08,'strafe is not the forward leg pose');
});

await test('changing CMU pelvis samples changes the actual applied gait, not just a clip label',()=>{
  const run=()=>{const f=fixture();tick(f,34,{running:true,forcedGait:'walk'},2.0);return localQ(f,'hips');};
  const baseline=run(),channel=mocapData('walk').pelvis.pitch,saved=[...channel];
  try{
    channel.fill(.7);
    const edited=run();assert(baseline.angleTo(edited)>.25,`sample perturbation changed hips only ${baseline.angleTo(edited)}`);
  }finally{channel.splice(0,channel.length,...saved);}
});

await test('CMU jump flight samples change the animated knees and never move the physics root',()=>{
  const run=()=>{
    const f=fixture();tick(f,10);f.state.grounded=false;f.state.vy=6;f.animator.update(1/60,f.state);
    f.state.vy=0;for(let i=0;i<12;i++)f.animator.update(1/60,f.state);
    assert.equal(f.animator.lastState.mode,'mocap-jump');assert.deepEqual(f.animator.lastState.sources,['jump']);
    assert.deepEqual(f.root.position.toArray(),[0,0,0]);return localQ(f,'leftLowerLeg');
  };
  const baseline=run(),channel=mocapData('jump').flight.lk,saved=[...channel];
  try{channel.fill(1.2);const edited=run();assert(baseline.angleTo(edited)>.25,'jump knee must follow CMU flight samples');}
  finally{channel.splice(0,channel.length,...saved);}
  const f=fixture(),player=new MocapPlayer({id:'mocap-jump',root:f.root,rig:f.rig});
  const pose=player.apply({bones:{}},.275),expected=sampleCurve(mocapData('jump').flight.lk,.5)*180/Math.PI;
  assert(Math.abs(pose.bones.leftLowerLeg[0]-expected)<1e-9);
});

await test('Nara matched crouch idle/walk animate the actual rig, use IK and keep soles on the floor',()=>{
  const f=fixture({ground:true});tick(f,20);const idleHead=f.rig.bones.get('head').getWorldPosition(new THREE.Vector3()).y;
  const standing=localQ(f,'leftUpperLeg');tick(f,28,{crouching:true});
  assert.equal(f.animator.lastState.mode,'crouch-idle');assert.equal(f.animator.lastState.crouchMix,1);
  assert(localQ(f,'leftUpperLeg').angleTo(standing)>.25);
  assert(f.rig.bones.get('head').getWorldPosition(new THREE.Vector3()).y<idleHead-.2);
  assert(Math.abs(measureSkinnedLowestPoint(f.root,{step:1}))<.015);
  const before=localQ(f,'leftUpperLeg');let excursion=0;for(let i=0;i<26;i++){tick(f,1,{crouching:true},1.1);excursion=Math.max(excursion,localQ(f,'leftUpperLeg').angleTo(before));}
  assert.equal(f.animator.lastState.mode,'crouch-walk');assert.equal(f.animator.lastState.sources[0],'nara-motion');
  assert(excursion>.1);
  assert(Math.abs(measureSkinnedLowestPoint(f.root,{step:1}))<.08);
  const p=new MocapPlayer({id:'mocap-crouch-idle',root:f.root,rig:f.rig}),pose=p.apply({bones:{}},0);
  const e=pose.bones.hips.map(THREE.MathUtils.degToRad),actual=new THREE.Quaternion().setFromEuler(new THREE.Euler(...e,'YXZ'));
  const source=new THREE.Quaternion().fromArray(mocapData('crouch-idle').channels.hips[0]).normalize();
  assert(actual.angleTo(source)<1e-6,'the FBX channel quaternion must actually be sampled');
  tick(f,33,{},0);assert.equal(f.animator.lastState.crouchMix,0);
  tick(f,25,{prone:true});assert.equal(f.animator.lastState.mode,'prone-procedural');assert.deepEqual(f.animator.lastState.sources,[]);
});

await test('Nara matched take drives actual spine and arms; supports backward and lateral steps',()=>{
  const f=fixture({ground:true});tick(f,60,{crouching:true});
  const d=f.animator.nara;assert.match(d.matcher.state.clip,/crouch/);
  for(let i=0;i<90;i++){
    tick(f,1,{crouching:true});
    for(const {name,n,b,offset} of d.map){
      if(/Leg|Foot|Toes/.test(name))continue;
      const actual=n.getWorldQuaternion(new THREE.Quaternion()).normalize();
      const source=b.getWorldQuaternion(new THREE.Quaternion()).multiply(offset).normalize();
      assert(actual.angleTo(source)<.0001,name);
    }
  }
  tick(f,60,{crouching:true,cameraCoupled:true,backwardInput:true},-1);
  assert(f.rig.bones.get("leftFoot").getWorldPosition(new THREE.Vector3()).z<-.6);
  f.state.moveVel.z=0;f.state.moveVel.x=1;
  let min=Infinity,max=-Infinity;const poses=[];
  for(let i=0;i<65;i++){
    f.root.position.x+=1/60;f.state.position.x=f.root.position.x;
    f.animator.update(1/60,f.state,{crouching:true,cameraCoupled:true});
    if(i%4===0){const y=measureSkinnedLowestPoint(f.root,{step:1});min=Math.min(min,y);max=Math.max(max,y);poses.push(localQ(f,'leftUpperLeg'));}
  }
  let variation=0;for(const a of poses)for(const b of poses)variation=Math.max(variation,a.angleTo(b));
  assert(variation>.06,'crouch strafe must animate real leg bones');
  assert(min>-.015&&max<.03,`crouch strafe soles must stay on the plane: ${min}, ${max}`);
  assert.equal(f.root.position.y,0,'floor correction never moves the physical root');
});

await test('world-space skinned measurements track the root once; teleports release old foot locks',()=>{
  const f=fixture({ground:true});tick(f,30,{forcedGait:'walk'},1.5);
  const before=measureSkinnedLowestPoint(f.root,{step:1});f.root.position.y+=2.5;
  const after=measureSkinnedLowestPoint(f.root,{step:1});assert(Math.abs(after-before-2.5)<1e-8);
  f.root.position.set(10,0,0);f.state.position.x=10;f.state.position.z=0;
  f.animator.update(1/60,f.state,{forcedGait:'walk'});
  for(const name of ['hips','leftUpperLeg','leftLowerLeg','rightUpperLeg','rightLowerLeg'])
    assert(f.rig.bones.get(name).quaternion.toArray().every(Number.isFinite),name);
  assert(f.animator.lastState.phase<1,'teleport should reset the gait clock');
});

await test('post-foot-lock crouch soles stay above the floor for a complete stride without moving the physical root',()=>{
  const f=fixture({ground:true});tick(f,30);tick(f,100,{crouching:true});
  let lowest=Infinity,highest=-Infinity;
  for(let i=0;i<120;i++){
    tick(f,1,{crouching:true},1.1);
    const y=measureSkinnedLowestPoint(f.root,{step:1});
    lowest=Math.min(lowest,y);highest=Math.max(highest,y);
    assert.equal(f.root.position.y,0,'ground correction must not move the physics root');
  }
  assert(lowest>-.01,`crouch sole penetrated ${lowest.toFixed(4)} m after foot-lock IK`);
  assert(highest<.02,`crouch sole floated ${highest.toFixed(4)} m`);
});

await test('all captured grounded gaits avoid floor penetration while preserving running flight phases',()=>{
  const f=fixture({ground:true});tick(f,30);
  for(const [id,speed] of [['walk',1.5],['jog',2.4],['run',3.2],['sprint',4.3]]){
    let lowest=Infinity,highest=-Infinity;
    for(let i=0;i<100;i++){
      tick(f,1,{running:true,forcedGait:id},speed);
      if(i%4===0){
        const y=measureSkinnedLowestPoint(f.root,{step:1});
        lowest=Math.min(lowest,y);highest=Math.max(highest,y);
      }
    }
    assert(lowest>-.01,`${id} reached ${lowest.toFixed(4)} m below the floor`);
    if(id!=='walk')assert(highest>.02,`${id} lost its captured flight phases`);
    assert.equal(f.root.position.y,0);
  }
});
import routes,{advance} from './nara-routes.js';
function checkSupports(f,metrics){
 const d=f.animator.nara,m=d.matcher;
 assert.equal(f.animator.lastState.sources[0],'nara-motion');
 assert(m.locks.some(l=>l.on));
 for(const [i,side] of ['left','right'].entries()){
  const l=m.locks[i],link=d.map.find(x=>x.name===side+'Foot');
  const q=link.n.getWorldQuaternion(new THREE.Quaternion()).multiply(link.offset.clone().invert());
  const p=link.n.getWorldPosition(new THREE.Vector3());
  assert(p.toArray().every(Number.isFinite));
  if(l.pitch===undefined||!l.on||d.phase<.99)continue;
  const ball=p.add(new THREE.Vector3(0,-.0703,.1331).multiplyScalar(d.scale).applyQuaternion(q));
  const error=Math.hypot(ball.x-l.at.x*d.scale,ball.z-l.at.z*d.scale);
  metrics.max=Math.max(metrics.max,error);metrics.n++;
 }
}
for(const fps of [30,60,120])test(`Nara supports at ${fps} fps`,()=>{
 const f=fixture({ground:true}),dt=1/fps,metrics={max:0,n:0};tick(f,60,{crouching:true});
 for(const [x,z] of [[0,1.1],[0,-1.1],[1,0],[-1,0],[.8,.8],[0,0]]){
  for(let i=0;i<fps*1.5;i++){
   f.root.position.x+=x*dt;f.root.position.z+=z*dt;Object.assign(f.state.moveVel,{x,z});
   f.animator.update(dt,f.state,{crouching:true});checkSupports(f,metrics);
  }
 }
 console.log(fps,metrics);assert(metrics.n>fps*6);assert(metrics.max<.002);
});
for(const sign of [-1,1])test(`Nara rapid rotation ${sign} and recovery`,()=>{
 const f=fixture({ground:true}),opt={crouching:true};tick(f,60,opt);let steps=0;
 for(let i=0;i<340;i++){
  f.root.rotation.y=sign*Math.min(140,i)*.09;tick(f,1,opt);
  const d=f.animator.nara;assert(d.matcher.locks.some(l=>l.on));
  if(d.matcher.locks.some(l=>!l.on))steps++;
  for(const {n} of d.map)assert(n.quaternion.toArray().every(Number.isFinite));
 }
 assert(steps>0);assert(f.animator.nara.matcher.locks.every(l=>l.on));
});
for(const route of routes)test(`Nara route: ${route.id}`,()=>{
 const f=fixture({ground:true}),metrics={n:0,max:0};let steps=0;
 for(let i=0;i<route.duration*60;i++){
  advance(f,route,i/60,1/60);const a=f.animator;
  if(!route.command(i/60)[0]||a.nara.phase<.99)continue;
  checkSupports(f,metrics);if(a.nara.matcher.locks.some(l=>!l.on))steps++;
 }
 console.log(route.id,metrics);assert(metrics.n>30);assert(metrics.max<.002);
 if(route.id!=='kneel')assert(steps>0);
});
test('crouch entry and exit: soles clear the floor throughout the blend',()=>{
 const f=fixture({ground:true});tick(f,30);
 for(let i=0;i<70;i++){
  tick(f,1,{crouching:i<36});assert(Math.abs(measureSkinnedLowestPoint(f.root,{step:1}))<.012);
 }
});
test('Packed bank restores all 18420 original Nara crouch frames byte-for-byte',async()=>{
 const {bank:[rows,ranges]}=await import('../src/app/engine/animation/nara/bank.js');
 const offset=ranges.find(([name])=>name.includes('crouch_'))[1]*84;
 assert.equal(rows.length-offset,18420*84);
 assert.equal(createHash('sha256').update(rows.subarray(offset)).digest('hex'),'c9f7704b11399dec92ea502d7032292df06e0b2f74f6a79c09a69f1ed7c24291');
});
test('crouch holds all joints in idle, wakes on turn and step, settles again',()=>{
 const f=fixture({ground:true}),low={crouching:true};
 const pose=()=>Array.from(f.rig.bones.values()).flatMap(n=>[...n.position.toArray(),...n.quaternion.toArray()]);
 const hold=()=>{tick(f,150,low);const fixed=pose();for(let i=0;i<120;i++){tick(f,1,low);assert(pose().every((x,j)=>Math.abs(x-fixed[j])<1e-9))}return fixed};
 const start=hold();f.root.rotation.y=1;tick(f,16,low);assert.notDeepEqual(pose(),start);
 const turned=hold();tick(f,25,low,1);assert.notDeepEqual(pose(),turned);hold();
 tick(f,36);assert.equal(f.animator.crouchMix,0);
});
