/* Gameplay regressions on actual browser UI, pointer, RAF and touch input.
 * PHYSIO_URL can be an HTTP URL or file:// standalone HTML. Each case closes
 * its WebGL page before the next so software renderers fit in modest RAM. */
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const {chromium}=require('playwright');
const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const xy=a=>[a[0],a[2]];
const trigger='[data-v3d-mode-host] [role="combobox"]';
const ready=async page=>{
  await page.waitForSelector('[data-app-ready="true"]',{timeout:90000});
  await page.waitForFunction(()=>window.__physioDebug?.preview&&window.__physioDebug.viewport3d?.getPlugin('physio-scene'),null,{timeout:30000});
};
const choose=async(page,label)=>{
  // «Управление» requires a selected possessable entity (mode gating rule).
  if(label==='Управление')await page.evaluate(()=>{const s=window.__physioDebug.session;if(!s.snapshot().selected?.possessable)s.select(s.snapshot().controlledId??'capsule');});
  await page.locator(trigger).click();
  await page.locator('[role="option"]').filter({hasText:label}).click();
};
const unlock=async page=>{
  if(await page.evaluate(()=>!!document.pointerLockElement)){
    await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.pointerLockElement,null,{timeout:10000});
  }
};
const cameraState=()=>{
  const a=window.__physioDebug,v=a.viewport3d,c=v.camera,scene=v.getPlugin('physio-scene'),head=scene.mannequin.getObjectByName('Head');
  return {position:c.position.toArray(),eye:scene.cameraAnchors().eye?.toArray(),quaternion:c.quaternion.toArray(),fov:c.fov,near:c.near,head:head.scale.toArray(),
    noseVerticalOffset:a.preview.cameraController?.config.firstPerson.noseVerticalOffsetM,
    actor:a.session.snapshot().actor,mode:a.modes.value.mode,active:a.preview.active,controlling:a.preview.controlling,
    yaw:a.preview.cameraController?.state.yawRad,pitch:a.preview.cameraController?.state.pitchRad,distance:a.preview.cameraController?.state.distanceM,
    baseFov:a.preview.cameraController?.config.projection.baseFovDeg,
    first:a.preview.cameraController?.state.firstPerson,pose:a.preview.lastPose?.focusMode,locked:document.pointerLockElement===v.canvas};
};
(async()=>{
  let server,browser,sandboxServer,url=process.env.PHYSIO_URL;
  try{
    if(!url){
      const {createServer}=await import('vite');
      server=await createServer({configFile:resolve(__dirname,'../vite.config.js'),logLevel:'silent',server:{host:'127.0.0.1',port:0}});
      await server.listen();url=`http://127.0.0.1:${server.httpServer.address().port}/`;
    }
    url+=(url.includes('?')?'&':'?')+'debug';
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,
      args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--js-flags=--max-old-space-size=256']});

    // Desktop: selector, independent pause, camera, controls, modes, cleanup.
    let context=await browser.newContext({viewport:{width:1100,height:720},deviceScaleFactor:1,reducedMotion:'reduce'});
    let page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error'&&/shader error|webglprogram/i.test(m.text()))errors.push(m.text());});
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});await ready(page);
    assert.equal(await page.locator('[data-preview-start]').isVisible(),true);
    assert.equal(await page.locator('.studio-meta').textContent().then(s=>s.includes('PHYSIO / 01')),false);
    await page.locator(trigger).click();
    assert.deepEqual((await page.locator('[role="option"]').allTextContents()).map(s=>s.trim().split(/Свободный|Управление персонажем/)[0]),['Просмотр','Управление']);
    await page.keyboard.press('Escape');
    await choose(page,'Управление');assert.equal(await page.evaluate(()=>window.__physioDebug.modes.value.mode),'character');
    const inactive=await page.evaluate(cameraState);await page.locator('canvas').focus();
    await page.keyboard.down('w');await page.waitForTimeout(450);await page.keyboard.up('w');
    assert(dist(xy(inactive.actor.position),xy((await page.evaluate(cameraState)).actor.position))>.005,'keyboard drives the controlled entity in editor physics');
    await page.locator('[data-run]').click();assert.equal(await page.evaluate(()=>window.__physioDebug.session.running),false);
    const editor=await page.evaluate(cameraState);
    await page.locator('[data-preview-start]').click();
    await page.waitForFunction(()=>window.__physioDebug.preview.controlling&&window.__physioDebug.session.running);
    await page.waitForFunction(()=>{const r=document.querySelector('canvas').getBoundingClientRect(),s=document.querySelector('[data-v3d-status]').getBoundingClientRect();return r.x===0&&r.y===0&&r.width===innerWidth&&Math.abs(r.bottom-s.top)<1&&Math.abs(s.bottom-innerHeight)<1;});
    assert.equal(await page.locator('[data-preview-exit]').isVisible(),true);
    await page.waitForFunction(()=>Math.abs(window.__physioDebug.viewport3d.camera.fov-
      window.__physioDebug.preview.cameraController.config.projection.baseFovDeg)<.2,null,{timeout:10000});
    const started=await page.evaluate(cameraState);
    assert.equal(started.mode,'character');assert(dist(started.position,editor.position)>.5);
    assert.equal(started.first,false);
    assert.equal(started.baseFov,42,'gameplay must use the Physio Camera FOV, not the editor lens');
    try{
      await page.keyboard.down('w');
      await page.waitForFunction(p=>{const a=window.__physioDebug.session.snapshot().actor.position;return Math.hypot(a[0]-p[0],a[2]-p[2])>.14;},started.actor.position,{timeout:30000,polling:'raf'});
    }finally{await page.keyboard.up('w');}
    await page.waitForTimeout(350);
    let moved=await page.evaluate(cameraState);assert(dist(xy(moved.actor.position),xy(started.actor.position))>.14);
    assert(dist(moved.position,started.position)>.05,'Camera must follow the moving actor');
    await page.keyboard.press('c');await page.waitForFunction(()=>window.__physioDebug.session.snapshot().actor.crouching);
    await page.keyboard.press('x');await page.waitForFunction(()=>window.__physioDebug.session.snapshot().actor.prone&&!window.__physioDebug.session.snapshot().actor.crouching);
    await page.keyboard.press('x');await page.keyboard.press('Space');
    await page.waitForFunction(()=>window.__physioDebug.session.snapshot().actor.position[1]>.05,null,{timeout:30000});
    await page.waitForFunction(()=>window.__physioDebug.session.snapshot().actor.grounded,null,{timeout:30000});
    // Pausing through the session during preview clears held movement keys;
    // the project preview stays open and resumes only after another keydown.
    await page.keyboard.down('w');await page.waitForTimeout(150);
    const paused=await page.evaluate(()=>{const a=window.__physioDebug;a.session.setRunning(false);return a.session.snapshot().actor.position;});
    await page.waitForTimeout(350);assert(dist(xy(paused),xy((await page.evaluate(cameraState)).actor.position))<.001);
    assert.deepEqual(await page.evaluate(()=>[...window.__physioDebug.session.controller.keys]),[]);
    assert.equal(await page.locator('[data-preview-touch] button').first().isDisabled(),true);
    await page.keyboard.up('w');await page.evaluate(()=>window.__physioDebug.session.setRunning(true));
    console.log('PASS selector, preview-only keyboard, simulation pause, full canvas, movement, posture and jump');

    // Headless Chromium's locked CDP mouse warps to (0,0), generating equal
    // and opposite deltas. Exercise the locked handler with explicit relative
    // events; real drag events without lock are covered in the cases below.
    const yaw0=(await page.evaluate(cameraState)).yaw;
    const box=await page.locator('canvas').boundingBox(),cx=box.x+box.width*.7,cy=box.y+box.height*.35;
    if((await page.evaluate(cameraState)).locked){
      await page.evaluate(()=>{for(const dx of [0,70]){const e=new MouseEvent('mousemove',{bubbles:true});Object.defineProperties(e,{movementX:{value:dx},movementY:{value:8}});window.dispatchEvent(e);}});
    }else{
      await page.mouse.move(cx,cy);await page.mouse.down();await page.mouse.move(cx+95,cy+20,{steps:6});await page.mouse.up();
    }
    await page.waitForFunction(y=>Math.abs(Math.atan2(Math.sin(window.__physioDebug.preview.cameraController.state.yawRad-y),Math.cos(window.__physioDebug.preview.cameraController.state.yawRad-y)))>.03,yaw0,{timeout:10000});
    const distance0=(await page.evaluate(cameraState)).distance;
    await page.mouse.wheel(0,220);
    await page.waitForFunction(d=>window.__physioDebug.preview.cameraController.state.distanceM>d+.1,distance0,{timeout:10000});
    const pitchBeforeFirstPerson=(await page.evaluate(cameraState)).pitch;
    await page.keyboard.press('v');await page.waitForFunction(()=>window.__physioDebug.preview.cameraController.state.firstPerson&&window.__physioDebug.preview.lastPose?.focusMode==='first-person');
    const fp=await page.evaluate(cameraState);
    assert(Math.abs(fp.pitch-pitchBeforeFirstPerson)<1e-9,'FP must preserve the active Physio camera pitch');
    assert(fp.near<editor.near&&fp.head[0]<editor.head[0]*.001);
    assert(fp.position.every(Number.isFinite)&&fp.position[1]>1.35);
    assert(Math.abs(fp.position[1]-fp.eye[1]-fp.noseVerticalOffset)<.01,
      'rendered FP camera must stay attached to the live Physio eye anchor');
    await page.keyboard.press('v');await page.waitForFunction(()=>!window.__physioDebug.preview.cameraController.state.firstPerson);
    assert(dist((await page.evaluate(cameraState)).head,editor.head)<1e-8);
    console.log('PASS Camera mouse look, wheel zoom, first/third person, eye anchor and head restore');

    // A locked cursor has no client coordinates. Put a test box on the centre
    // ray (with simulation paused for stable setup), pick with a real Shift
    // click, then supply relative movement explicitly because CDP warps its
    // locked pointer. Verify the actual Physio grab anchor and release.
    if((await page.evaluate(cameraState)).locked){
      const id=await page.evaluate(()=>{
        const a=window.__physioDebug,v=a.viewport3d,s=a.session,plugin=v.getPlugin('physio-scene');
        s.setRunning(false);s.setGravity(0);const id=s.addProp('box');
        const b=s.getEntries().find(e=>e.id===id).entry.body;
        const cap=s.getEntries().find(e=>e.id==='capsule')?.entry.body;
        if(cap){cap.position.set(4,.9,4);cap.velocity.set(0,0,0);cap.angularVelocity.set(0,0,0);cap.aabbNeedsUpdate=true;}
        const point=v.camera.position.clone().addScaledVector(v.camera.getWorldDirection(new v.THREE.Vector3()),5.5);
        b.position.set(point.x,point.y,point.z);b.velocity.set(0,0,0);b.angularVelocity.set(0,0,0);b.aabbNeedsUpdate=true;
        plugin.sync(0);return id;
      });
      await page.keyboard.down('Shift');await page.mouse.down();
      await page.waitForFunction(id=>window.__physioDebug.viewport3d.getPlugin('physio-scene').grabbing&&window.__physioDebug.session.snapshot().selectedId===id,id,{timeout:10000});
      const anchor=await page.evaluate(()=>{const p=[...window.__physioDebug.session.physio.grabs][0].anchor.position;return [p.x,p.y,p.z];});
      await page.evaluate(()=>{const c=window.__physioDebug.viewport3d.canvas;c.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerId:1,pointerType:'mouse',buttons:1,movementX:90,movementY:-35}));});
      const anchorAfter=await page.evaluate(()=>{const p=[...window.__physioDebug.session.physio.grabs][0].anchor.position;return [p.x,p.y,p.z];});
      assert(dist(anchor,anchorAfter)>.05,'relative pointer motion must move the locked grab anchor');
      await page.mouse.up();await page.keyboard.up('Shift');
      assert.equal(await page.evaluate(()=>window.__physioDebug.session.physio.grabs.size),0);
      await page.evaluate(()=>{const s=window.__physioDebug.session;s.removeSelected();s.setGravity(-9.81);s.setRunning(true);});
      console.log('PASS centre-reticle Shift grab with pointer lock and relative movement');
    }

    // Escape dismisses pointer lock first and select popup before ending game.
    await unlock(page);assert.equal(await page.evaluate(()=>window.__physioDebug.preview.active),true);
    await page.locator(trigger).click();await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(()=>window.__physioDebug.preview.active),true);
    assert.equal(await page.locator(trigger).getAttribute('aria-expanded'),'false');
    await choose(page,'Просмотр');
    assert.equal(await page.evaluate(()=>window.__physioDebug.preview.controlling),false);
    const inView=await page.evaluate(cameraState);assert(dist(inView.position,editor.position)<1e-8);
    await page.locator('canvas').focus();await page.keyboard.down('w');await page.waitForTimeout(400);await page.keyboard.up('w');
    assert(dist(xy(inView.actor.position),xy((await page.evaluate(cameraState)).actor.position))<.01);
    // In view mode the built-in orbit still works; on return to game and then
    // editor the original camera snapshot must be restored, including FOV.
    await page.mouse.move(cx,cy);await page.mouse.down();await page.mouse.move(cx+65,cy+30,{steps:6});await page.mouse.up();
    assert(dist((await page.evaluate(cameraState)).position,editor.position)>.05);
    await choose(page,'Управление');await page.waitForFunction(()=>window.__physioDebug.preview.controlling);
    await page.locator('canvas').click({position:{x:box.width*.7,y:box.height*.35}});
    await page.locator('canvas').focus();await page.keyboard.down('w');await page.waitForTimeout(450);
    await unlock(page);
    if(await page.evaluate(()=>window.__physioDebug.preview.active))await page.keyboard.press('Escape');
    await page.waitForFunction(()=>!window.__physioDebug.preview.active);const exited=await page.evaluate(cameraState);
    await page.waitForTimeout(450);await page.keyboard.up('w');
    assert(dist(xy(exited.actor.position),xy((await page.evaluate(cameraState)).actor.position))<.01,'keys must clear on exit');
    assert.equal(exited.mode,'character');assert.equal(await page.evaluate(()=>window.__physioDebug.session.running),false,'previous simulation pause restored');
    assert(dist(exited.position,editor.position)<1e-8&&dist(exited.quaternion,editor.quaternion)<1e-8);
    assert.equal(exited.near,editor.near);assert.equal(exited.fov,editor.fov);
    console.log('PASS Escape/menu priority, view/control switching, orbit, cleared keys and exact editor camera/mode/pause restore');

    await page.locator('[data-preview-start]').click();await page.waitForFunction(()=>window.__physioDebug.preview.controlling);
    await page.keyboard.down('w');await page.waitForTimeout(250);
    let state=await page.evaluate(()=>{
      const a=window.__physioDebug;a.availability.setAvailable('physics',false);
      return {preview:a.preview.active,plugin:!!a.viewport3d.getPlugin('physio-scene'),disabled:document.querySelector('[data-preview-start]').disabled,mode:a.modes.value.mode,keys:[...a.session.controller.keys]};
    });
    await page.keyboard.up('w');assert.deepEqual(state,{preview:false,plugin:false,disabled:true,mode:'view',keys:[]});
    await page.evaluate(()=>window.__physioDebug.availability.setAvailable('physics',true));
    assert.equal(await page.locator('[data-preview-start]').isEnabled(),true);
    assert.equal(await page.locator('canvas').count(),1);
    for(const scope of ['control','viewport3d']){
      await page.locator('[data-preview-start]').click();await page.waitForFunction(()=>window.__physioDebug.preview.controlling);
      const disabled=await page.evaluate(id=>{const a=window.__physioDebug;a.availability.setAvailable(id,false);
        return {active:a.preview.active,enabled:!document.querySelector('[data-preview-start]').disabled,mode:a.modes.value.mode};},scope);
      assert.deepEqual(disabled,{active:false,enabled:false,mode:'view'},`${scope} must stop preview`);
      await page.evaluate(id=>window.__physioDebug.availability.setAvailable(id,true),scope);
      assert.equal(await page.locator('[data-preview-start]').isEnabled(),true);
    }
    await page.locator('[data-preview-start]').click();await page.waitForFunction(()=>window.__physioDebug.preview.controlling);
    await page.keyboard.press('v');await page.waitForFunction(()=>window.__physioDebug.preview.cameraController.state.firstPerson);
    const teardown=await page.evaluate(()=>{
      const a=window.__physioDebug,v=a.viewport3d,s=a.session,head=v.getPlugin('physio-scene').mannequin.getObjectByName('Head');
      a.destroy();return {disposed:v.disposed,session:s.disposed,head:head.scale.toArray(),canvasConnected:v.canvas.isConnected,second:a.destroy()};
    });
    assert(teardown.disposed&&teardown.session&&!teardown.canvasConnected&&!teardown.second&&teardown.head[0]>.9);
    await page.waitForFunction(()=>!document.pointerLockElement,null,{timeout:10000});
    await page.evaluate(()=>window.__physioBoot());await ready(page);assert.equal(await page.locator('canvas').count(),1);
    assert.deepEqual(errors,[]);
    console.log('PASS unavailable scopes stop preview; first-person teardown restores head, releases lock and permits clean reboot');
    await context.close();

    // A browser that offers no pointer lock must retain real canvas dragging.
    context=await browser.newContext({viewport:{width:900,height:650},deviceScaleFactor:1});page=await context.newPage();errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>Object.defineProperty(HTMLCanvasElement.prototype,'requestPointerLock',{configurable:true,value:undefined}));
    await page.goto(url,{waitUntil:'domcontentloaded'});await ready(page);await page.locator('[data-preview-start]').click();
    await page.waitForFunction(()=>window.__physioDebug.preview.controlling);
    assert.equal(await page.evaluate(()=>!!document.pointerLockElement),false);
    await page.evaluate(()=>{const s=__physioDebug.session,id=s.addProp('box'),b=s.getEntries().find(x=>x.id===id).entry.body;b.position.set(-.88,.22,.48);b.velocity.setZero();b.wakeUp();const cap=s.getEntries().find(x=>x.id==='capsule')?.entry.body;if(cap){cap.position.set(4,.9,4);cap.velocity.set(0,0,0);cap.angularVelocity.set(0,0,0);cap.aabbNeedsUpdate=true;}});
    await page.waitForFunction(()=>__physioDebug.viewport3d.getPlugin('physio-scene').obstacles.some(x=>x.userData.physioId==='box-1'));
    const projectBox=()=>page.evaluate(()=>{
      const a=window.__physioDebug,v=a.viewport3d,mesh=v.getPlugin('physio-scene').obstacles.find(x=>x.userData.physioId==='box-1');
      const p=mesh.getWorldPosition(new v.THREE.Vector3()).project(v.camera),r=v.canvas.getBoundingClientRect();
      return {x:r.left+(p.x+1)*r.width/2,y:r.top+(1-p.y)*r.height/2,start:a.session.snapshot().props.find(x=>x.id==='box-1').position};
    });
    // Camera glides to the new box avatar after possession; only click
    // once the projection is stable, otherwise the click misses the box.
    let prop=null,prevPt=null;
    for(let i=0;i<30&&!prop;i++){
      const cur=await projectBox();
      if(prevPt&&Math.hypot(cur.x-prevPt.x,cur.y-prevPt.y)<2)prop=cur;
      prevPt=cur;await page.waitForTimeout(200);
    }
    assert(prop,'box projection must stabilize for real pointer test');
    assert(prop.x>0&&prop.x<900&&prop.y>0&&prop.y<650,'box must be visible for real pointer test');
    const grabYaw=(await page.evaluate(cameraState)).yaw;
    await page.mouse.move(prop.x,prop.y);await page.keyboard.down('Shift');await page.mouse.down();
    await page.waitForFunction(()=>window.__physioDebug.viewport3d.getPlugin('physio-scene').grabbing&&window.__physioDebug.session.snapshot().selectedId==='box-1');
    await page.mouse.move(prop.x-90,prop.y-60,{steps:8});
    await page.waitForFunction(start=>{const p=window.__physioDebug.session.snapshot().selected?.position;return p&&Math.hypot(...p.map((v,i)=>v-start[i]))>.08;},prop.start,{timeout:30000});
    assert.equal((await page.evaluate(cameraState)).yaw,grabYaw,'camera must stay still while dragging a prop');
    await page.mouse.up();await page.keyboard.up('Shift');assert.equal(await page.evaluate(()=>window.__physioDebug.session.physio.grabs.size),0);
    const fallbackYaw=(await page.evaluate(cameraState)).yaw;
    await page.mouse.move(520,240);await page.mouse.down();await page.mouse.move(620,255,{steps:6});await page.mouse.up();
    await page.waitForFunction(y=>Math.abs(window.__physioDebug.preview.cameraController.state.yawRad-y)>.03,fallbackYaw,{timeout:10000});
    const fallbackZoom=(await page.evaluate(cameraState)).distance;await page.mouse.wheel(0,-180);
    await page.waitForFunction(d=>window.__physioDebug.preview.cameraController.state.distanceM<d-.1,fallbackZoom,{timeout:10000});
    await page.keyboard.press('Escape');await page.waitForFunction(()=>!window.__physioDebug.preview.active);
    assert.deepEqual(errors,[]);console.log('PASS real Shift+drag prop, camera drag and zoom when pointer lock is unavailable');
    await context.close();

    // A compact layout can launch from another tab. Use actual CDP touch events
    // for directional hold, drag-look and first-person action.
    context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});page=await context.newPage();errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url,{waitUntil:'domcontentloaded'});await ready(page);
    await page.locator('.lm-TabBar-tab').filter({hasText:'Физика'}).tap();
    assert.equal(await page.locator('[data-run]').isVisible(),true);
    assert.equal(await page.locator('[data-preview-start]').isVisible(),true);
    await page.waitForFunction(()=>!!localStorage.getItem('fws-physio.panels.compact.v2')); 
    const savedLayout=await page.evaluate(()=>localStorage.getItem('fws-physio.panels.compact.v2'));
    await page.locator('[data-preview-start]').tap();await page.waitForFunction(()=>window.__physioDebug.preview.controlling);
    assert.equal(await page.evaluate(()=>localStorage.getItem('fws-physio.panels.compact.v2')),savedLayout,'preview must not overwrite the saved dock layout');
    await page.waitForFunction(()=>{const r=document.querySelector('canvas').getBoundingClientRect(),s=document.querySelector('[data-v3d-status]').getBoundingClientRect();return r.x===0&&r.y===0&&r.width===innerWidth&&Math.abs(r.bottom-s.top)<1&&Math.abs(s.bottom-innerHeight)<1;});
    assert.equal(await page.locator('[data-preview-touch]').isVisible(),true);
    const cdp=await context.newCDPSession(page),up=await page.locator('[data-preview-touch] [data-move="up"]').boundingBox();
    const point=(x,y)=>({x:Math.round(x),y:Math.round(y),radiusX:2,radiusY:2,force:1,id:1});
    const actor0=(await page.evaluate(cameraState)).actor.position;
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point(up.x+up.width/2,up.y+up.height/2)]});
    try{await page.waitForFunction(p=>{const a=window.__physioDebug.session.snapshot().actor.position;return Math.hypot(a[0]-p[0],a[2]-p[2])>.1;},actor0,{timeout:30000});}
    finally{await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
    const yawTouch=(await page.evaluate(cameraState)).yaw;
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point(235,300)]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[point(300,330)]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await page.waitForFunction(y=>Math.abs(window.__physioDebug.preview.cameraController.state.yawRad-y)>.03,yawTouch,{timeout:10000});
    // Two simultaneous fingers: move with one while looking with the other.
    const held=point(up.x+up.width/2,up.y+up.height/2),look={...point(235,300),id:2},lookMoved={...point(285,320),id:2};
    const multi=await page.evaluate(cameraState);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[held]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[held,look]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[held,lookMoved]});
    try{
      await page.waitForFunction(s=>{const a=window.__physioDebug.session.snapshot().actor.position,y=window.__physioDebug.preview.cameraController.state.yawRad;
        return Math.hypot(a[0]-s.actor.position[0],a[2]-s.actor.position[2])>.08&&Math.abs(y-s.yaw)>.03;},multi,{timeout:30000});
    }finally{
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[held]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }
    assert.deepEqual(await page.evaluate(()=>[...window.__physioDebug.session.controller.keys]),[]);
    // Let the previous low-level CDP gesture finish before a separate tap.
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(()=>!!document.pointerLockElement),false,'touch launch keeps absolute touch coordinates');
    await page.locator('[data-preview-action="camera"]').tap();await page.waitForFunction(()=>window.__physioDebug.preview.cameraController.state.firstPerson);
    if(process.env.PHYSIO_MOBILE_SCREENSHOT)await page.screenshot({path:process.env.PHYSIO_MOBILE_SCREENSHOT});
    await unlock(page);await page.locator('[data-preview-exit]').tap();await page.waitForFunction(()=>!window.__physioDebug.preview.active);
    assert.equal(await page.locator('[data-run]').isVisible(),true,'previous compact tab must return');
    assert.equal(await page.evaluate(()=>window.__physioDebug.modes.value.mode),'view');
    const layoutAfter=await page.evaluate(()=>localStorage.getItem('fws-physio.panels.compact.v2'));
    const normalizeLayout=node=>{if(Array.isArray(node))return node.map(normalizeLayout);if(node&&typeof node==='object')return Object.fromEntries(Object.entries(node).map(([k,v])=>[k,normalizeLayout(v)]));return typeof node==='number'?Math.round(node*1e6)/1e6:node};
    assert.deepEqual(normalizeLayout(JSON.parse(layoutAfter)),normalizeLayout(JSON.parse(savedLayout)),'preview restores the previous dock layout');
    await page.locator('[data-preview-start]').tap();await page.waitForFunction(()=>window.__physioDebug.preview.controlling);
    await page.setViewportSize({width:1100,height:720});
    await page.waitForFunction(()=>{const r=document.querySelector('canvas').getBoundingClientRect(),s=document.querySelector('[data-v3d-status]').getBoundingClientRect();return r.width===1100&&Math.abs(r.bottom-s.top)<1&&Math.abs(s.bottom-720)<1;});
    await unlock(page);await page.locator('[data-preview-exit]').click();await page.waitForFunction(()=>!window.__physioDebug.preview.active);
    assert.equal(await page.locator('[data-run]').isVisible(),true,'wide layout is restored after resize during preview');
    assert.equal(await page.locator('canvas').isVisible(),true);
    assert.deepEqual(errors,[]);console.log('PASS compact launch, real touch input, tab restore and breakpoint change during preview');
    await context.close();

    // The Arena HTML viewer is a sandboxed iframe without allow-pointer-lock.
    // Serve a file:// standalone through a loopback-only temporary server so
    // this scenario remains testable even when the main run used a local file.
    let sandboxUrl=url;
    if(url.startsWith('file:')){
      const {readFileSync}=require('node:fs'),{fileURLToPath}=require('node:url'),http=require('node:http');
      const source=new URL(url);source.search='';const html=readFileSync(fileURLToPath(source));
      sandboxServer=http.createServer((req,res)=>{res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end(html);});
      await new Promise(done=>sandboxServer.listen(0,'127.0.0.1',done));
      sandboxUrl=`http://127.0.0.1:${sandboxServer.address().port}/?debug`;
    }
    context=await browser.newContext({viewport:{width:920,height:650},deviceScaleFactor:1});page=await context.newPage();errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.setContent('<iframe id="frame" sandbox="allow-scripts" style="position:fixed;inset:0;width:100%;height:100%;border:0"></iframe>');
    await page.locator('#frame').evaluate((el,src)=>el.src=src,sandboxUrl);
    await page.waitForFunction(()=>document.querySelector('#frame').getAttribute('src')!=='');
    const frame=page.frames().find(f=>f!==page.mainFrame());
    await ready(frame);await frame.locator('[data-preview-start]').click();
    await frame.waitForFunction(()=>window.__physioDebug.preview.controlling);
    await frame.waitForTimeout(300);assert.equal(await frame.evaluate(()=>!!document.pointerLockElement),false);
    const sandboxYaw=(await frame.evaluate(cameraState)).yaw,frameCanvas=await frame.locator('canvas').boundingBox();
    const x=frameCanvas.x+frameCanvas.width*.6,y=frameCanvas.y+frameCanvas.height*.35;
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+100,y+18,{steps:6});await page.mouse.up();
    await frame.waitForFunction(v=>Math.abs(window.__physioDebug.preview.cameraController.state.yawRad-v)>.03,sandboxYaw,{timeout:10000});
    assert.deepEqual(errors,[]);console.log('PASS sandbox iframe without pointer-lock permission: real drag fallback');
    await context.close();
  }finally{
    await browser?.close();await server?.close();if(sandboxServer)await new Promise(done=>sandboxServer.close(done));
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
