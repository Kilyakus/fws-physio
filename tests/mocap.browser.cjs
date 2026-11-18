/* Actual Physio Studio gameplay: real keyboard, RAF, source selection and
 * changing mannequin bone transforms. PHYSIO_URL accepts http: or file:. */
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const {writeFileSync}=require('node:fs');
const {chromium}=require('playwright');
const angle=(a,b)=>2*Math.acos(Math.min(1,Math.abs(a.reduce((v,x,i)=>v+x*b[i],0))));
const delta=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
function variation(frames,key){let n=0;for(const a of frames)for(const b of frames)n=Math.max(n,angle(a[key],b[key]));return n;}
function range(frames,key){const nums=frames.map(x=>x[key]);return Math.max(...nums)-Math.min(...nums);}
const source=(frame,text)=>frame.animation.sources.some(s=>typeof s==='string'?s===text:s.source.includes(text));
(async()=>{
 let server,browser,url=process.env.PHYSIO_URL;
 try{
  if(!url){const {createServer}=await import('vite');server=await createServer({configFile:resolve(__dirname,'../vite.config.js'),logLevel:'silent',server:{host:'127.0.0.1',port:0}});await server.listen();url=`http://127.0.0.1:${server.httpServer.address().port}/`;}
  url+=(url.includes('?')?'&':'?')+'debug';
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,
    args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--js-flags=--max-old-space-size=256']});
  const page=await browser.newPage({viewport:{width:1100,height:720},reducedMotion:'reduce'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>Object.defineProperty(HTMLCanvasElement.prototype,'requestPointerLock',{configurable:true,value:undefined}));
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForFunction(()=>window.__physioDebug?.viewport3d?.getPlugin('physio-scene'),null,{timeout:90000});
  await page.evaluate(()=>{
    window.__motionTrace=[];
    const sample=()=>{
      const d=window.__physioDebug,scene=d?.viewport3d?.getPlugin('physio-scene');
      if(scene){const body=scene.mannequin,THREE=d.viewport3d.THREE,actor=d.session.snapshot().actor;
        const bone=name=>body.getObjectByName(name),head=bone('Head'),l=bone('thighL'),k=bone('shinL'),r=bone('thighR'),hip=bone('Hips');
        window.__motionTrace.push({animation:scene.animation,position:actor.position,grounded:actor.grounded,
          headY:head.getWorldPosition(new THREE.Vector3()).y,thigh:l.quaternion.toArray(),knee:k.quaternion.toArray(),
          otherThigh:r.quaternion.toArray(),hips:hip.quaternion.toArray()});
      }requestAnimationFrame(sample);
    };requestAnimationFrame(sample);
  });
  const mark=()=>page.evaluate(()=>window.__motionTrace.length);
  const frames=async start=>page.evaluate(start=>window.__motionTrace.slice(start),start);
  async function waitSamples(start,mode,needle,count=7){
    await page.waitForFunction(({start,mode,needle,count})=>window.__motionTrace.slice(start).filter(f=>f.animation.mode===mode&&
      f.animation.sources.some(s=>typeof s==='string'?s===needle:s.source.includes(needle))).length>=count,
      {start,mode,needle,count},{timeout:45000,polling:'raf'});
    return (await frames(start)).filter(f=>f.animation.mode===mode&&source(f,needle));
  }
  const begin=async()=>{await page.locator('[data-preview-start]').click();await page.waitForFunction(()=>window.__physioDebug.preview.controlling);};
  const end=async()=>{await page.locator('[data-preview-exit]').click();await page.waitForFunction(()=>!window.__physioDebug.preview.active);};
  const reset=()=>page.evaluate(()=>window.__physioDebug.session.resetActor());
  const log={};
  await begin();await page.waitForFunction(()=>window.__physioDebug.viewport3d.getPlugin('physio-scene').animation.mode==='idle');
  const stand=await page.evaluate(()=>{const s=window.__physioDebug.viewport3d.getPlugin('physio-scene'),t=window.__physioDebug.viewport3d.THREE;
    const head=s.mannequin.getObjectByName('Head'),foot=s.mannequin.getObjectByName('footL');
    return {headY:head.getWorldPosition(new t.Vector3()).y,leg:s.mannequin.getObjectByName('thighL').quaternion.toArray(),
      footScreenY:foot.getWorldPosition(new t.Vector3()).project(window.__physioDebug.viewport3d.camera).y};});
  assert(stand.footScreenY>-.98,'default CineCam should show the feet');
  let start=await mark();await page.keyboard.down('w');let walk=await waitSamples(start,'mocap-gait','CMU 08_01');await page.keyboard.up('w');
  assert(variation(walk,'thigh')>.07&&variation(walk,'knee')>.04,'captured walk must move thigh and knee');
  assert(walk.some(f=>delta(f.position,walk[0].position)>.10),'walk moves physics');
  log.walk={samples:walk.length,thighRadians:variation(walk,'thigh'),kneeRadians:variation(walk,'knee')};
  await reset();start=await mark();await page.keyboard.down('Shift');await page.keyboard.down('w');
  let run=await waitSamples(start,'mocap-gait','CMU 16_46');await page.keyboard.up('w');await page.keyboard.up('Shift');
  assert(variation(run,'thigh')>.07&&variation(run,'knee')>.04,'captured run must move thigh and knee');
  assert(run.some(f=>Math.hypot(f.position[0],f.position[2])>.15),'run moves physics');
  log.sprint={samples:run.length,thighRadians:variation(run,'thigh'),kneeRadians:variation(run,'knee')};
  await reset();start=await mark();await page.keyboard.press('Space');
  let jump=await waitSamples(start,'mocap-jump','jump',5);
  assert(jump.some(f=>f.position[1]>.1)&&jump.every(f=>!f.grounded),'jump must be airborne in the physics');
  assert(variation(jump,'knee')>.025,'captured jump must change real knee rotations');
  await page.waitForFunction(()=>window.__physioDebug.session.snapshot().actor.grounded,null,{timeout:45000});
  const allJump=await frames(start);assert(allJump.some(f=>f.animation.mode==='mocap-land'&&source(f,'jump')),'landing source must play');
  log.jump={samples:jump.length,kneeRadians:variation(jump,'knee'),height:Math.max(...jump.map(f=>f.position[1])),landing:true};
  await reset();start=await mark();await page.keyboard.press('c');
  await page.waitForFunction(()=>{const p=window.__physioDebug.viewport3d.getPlugin('physio-scene');return p.animation.mode==='crouch-idle'&&p.animation.crouchMix>.98;},null,{timeout:45000});
  let crouch=await waitSamples(start,'crouch-idle','crouch-idle',7);
  const settled=crouch.filter(f=>f.animation.crouchMix>.98);
  assert(settled.length&&settled.at(-1).headY<stand.headY-.15,'actual captured crouch must lower the head');
  assert(angle(settled.at(-1).thigh,stand.leg)>.2,'crouch must bend actual thigh');
  assert(variation(crouch,'hips')>.01,'crouch idle has sampled motion');
  log.crouch={samples:crouch.length,headDrop:stand.headY-settled.at(-1).headY,thighRadians:angle(settled.at(-1).thigh,stand.leg)};
  start=await mark();await page.keyboard.down('w');let crouchWalk=await waitSamples(start,'crouch-walk','crouch-walk');await page.keyboard.up('w');
  assert(variation(crouchWalk,'thigh')>.08&&variation(crouchWalk,'knee')>.05,'captured crouch walking must move both leg segments');
  assert(crouchWalk.some(f=>delta(f.position,crouchWalk[0].position)>.08),'crouch walking moves physics');
  log.crouchWalk={samples:crouchWalk.length,thighRadians:variation(crouchWalk,'thigh'),kneeRadians:variation(crouchWalk,'knee')};
  await page.keyboard.press('c');await end();
  for(const [kind,needle] of [['walk','CMU 08_01'],['jog','CMU 16_35'],['run','CMU 09_01'],['sprint','CMU 16_46']]){
    await page.locator('.lm-TabBar-tab').filter({hasText:'Управление'}).click();
    await page.locator('[data-animation-gait]').selectOption(kind);
    assert.equal(await page.evaluate(()=>window.__physioDebug.exchange.channel('display').value.animationGait),kind);
    await reset();await begin();start=await mark();await page.keyboard.down('w');
    const selected=await waitSamples(start,'mocap-gait',needle);await page.keyboard.up('w');
    assert(variation(selected,'thigh')>.05,`${kind}: selected clip did not animate actual thigh`);
    assert(selected.every(f=>f.animation.sources.length===1&&Math.abs(f.animation.sources[0].weight-1)<1e-8),`${kind}: expected forced sample`);
    log[`selected_${kind}`]={samples:selected.length,thighRadians:variation(selected,'thigh')};await end();
  }
  await page.locator('.lm-TabBar-tab').filter({hasText:'Управление'}).click();
  await page.locator('[data-animation-gait]').selectOption('auto');
  assert.equal(await page.evaluate(()=>window.__physioDebug.exchange.channel('display').value.animationGait),'auto');
  assert.deepEqual(errors,[]);if(process.env.MOCAP_TRACE_FILE)writeFileSync(process.env.MOCAP_TRACE_FILE,JSON.stringify(log,null,2));
  console.log('PASS gameplay: CMU walk/run/jump + landing, FBX crouch/stride; real physical movement and skeletal rotations');
  console.log('PASS all four source selections through UI change the animated bones; default CineCam shows feet');
  console.log(JSON.stringify(log,null,2));
 }finally{await browser?.close();await server?.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
