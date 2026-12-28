/* Camera/locomotion regression on the real preview, RAF, keyboard, mouse
 * and emulated touch. PHYSIO_URL accepts either HTTP or a standalone file. */
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const {writeFileSync}=require('node:fs');
const {chromium}=require('playwright');
const diff=(a,b)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)));
const variation=frames=>{let d=0;for(const a of frames)for(const b of frames){
  const dot=Math.abs(a.thigh.reduce((v,x,i)=>v+x*b.thigh[i],0));
  d=Math.max(d,2*Math.acos(Math.min(1,dot)));
}return d;};
const snapshot=()=>{
  const d=window.__physioDebug,s=d.session.snapshot().actor,p=d.preview,v=d.viewport3d;
  const scene=v.getPlugin('physio-scene'),reticle=document.querySelector('[data-preview-reticle]');
  const direction=v.camera.getWorldDirection(new v.THREE.Vector3());
  const eye=scene.cameraAnchors().eye;
  return {actor:s,renderYaw:scene.actor.rotation.y,yaw:p.cameraController?.state.yawRad,
    first:p.cameraController?.state.firstPerson,coupled:d.session.controller.cameraCoupled,
    visible:!reticle.hidden,focusMode:p.lastPose?.focusMode,animation:scene.animation,
    aimRay:d.session.controller.cameraAimRay,aimPose:p.lastPose?{cam:p.lastPose.cam,focus:p.lastPose.focus}:null,
    camera:v.camera.position.toArray(),direction:direction.toArray(),eye:eye?.toArray(),
    nose:p.cameraController?.config.firstPerson.noseForwardM,noseY:p.cameraController?.config.firstPerson.noseVerticalOffsetM};
};
const ready=page=>page.waitForFunction(()=>window.__physioDebug?.viewport3d?.getPlugin('physio-scene')&&
  document.querySelector('[data-app-ready="true"]'),null,{timeout:90000});
(async()=>{
  let server,browser,url=process.env.PHYSIO_URL;
  const log={};
  try{
    if(!url){const {createServer}=await import('vite');server=await createServer({configFile:resolve(__dirname,'../vite.config.js'),logLevel:'silent',server:{host:'127.0.0.1',port:0}});await server.listen();url=`http://127.0.0.1:${server.httpServer.address().port}/`;}
    url+=(url.includes('?')?'&':'?')+'debug';
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,
      args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--js-flags=--max-old-space-size=256']});
    let context=await browser.newContext({viewport:{width:1100,height:720},reducedMotion:'reduce'});
    let page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    // Headless pointer-lock warps CDP mouse events; fallback drag is genuine
    // Playwright input and runs through the same Camera handler.
    await page.addInitScript(()=>Object.defineProperty(HTMLCanvasElement.prototype,'requestPointerLock',{configurable:true,value:undefined}));
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});await ready(page);
    await page.locator('.lm-TabBar-tab').filter({hasText:'Управление'}).click();
    await page.locator('[data-animation-gait]').selectOption('sprint');
    await page.evaluate(()=>{
      // Keep the test camera unobstructed without altering its view/controls.
      const s=window.__physioDebug.session;
      for(const {id} of s.getEntries()){s.select(id);s.removeSelected();}
      window.__facingTrace=[];
      const frame=()=>{
        const d=window.__physioDebug,scene=d?.viewport3d?.getPlugin('physio-scene');
        if(scene&&d.preview?.controlling){
          const body=scene.mannequin,a=d.session.snapshot().actor,cam=d.preview.cameraController;
          window.__facingTrace.push({time:performance.now(),position:a.position,rotationY:a.rotationY,
            yaw:cam.state.yawRad,visible:!document.querySelector('[data-preview-reticle]').hidden,
            animation:scene.animation,thigh:body.getObjectByName('thighL').quaternion.toArray(),
            otherThigh:body.getObjectByName('thighR').quaternion.toArray()});
        }
        requestAnimationFrame(frame);
      };requestAnimationFrame(frame);
    });
    await page.locator('[data-preview-start]').click();
    await page.waitForFunction(()=>window.__physioDebug.preview.controlling&&window.__physioDebug.preview.lastPose?.reticleVisible===true,null,{timeout:45000});
    await page.waitForFunction(()=>window.__physioDebug.session.controller.cameraCoupled,null,{timeout:45000});
    const dot=await page.locator('[data-preview-reticle]').evaluate(node=>{
      const s=getComputedStyle(node),before=getComputedStyle(node,'::before'),after=getComputedStyle(node,'::after');
      const r=node.getBoundingClientRect(),parent=node.parentElement.getBoundingClientRect();
      return {className:node.className,id:node.id,tag:node.tagName,children:node.children.length,
        width:s.width,height:s.height,radius:s.borderRadius,background:s.backgroundColor,shadow:s.boxShadow,
        pointer:s.pointerEvents,before:before.content,after:after.content,
        x:r.left+r.width/2-(parent.left+parent.width/2),y:r.top+r.height/2-(parent.top+parent.height/2)};
    });
    assert.deepEqual([dot.tag,dot.className,dot.id,dot.children],['DIV','b-play-reticle','playReticle',0]);
    assert.deepEqual([dot.width,dot.height,dot.radius,dot.background,dot.pointer],['6px','6px','50%','rgba(255, 255, 255, 0.65)','none']);
    assert(dot.shadow.includes('rgba(0, 0, 0, 0.65)')&&dot.shadow.includes('6px'));
    assert.equal(dot.before,'none');assert.equal(dot.after,'none');assert(Math.abs(dot.x)<.1&&Math.abs(dot.y)<.1);
    log.reticle=dot;
    async function drag(dx,dy=0){
      const prev=await page.evaluate(()=>window.__physioDebug.preview.cameraController.state.yawRad);
      await page.mouse.move(690,220);await page.mouse.down();await page.mouse.move(690+dx,220+dy,{steps:8});await page.mouse.up();
      await page.waitForFunction(old=>Math.abs(Math.atan2(Math.sin(window.__physioDebug.preview.cameraController.state.yawRad-old),Math.cos(window.__physioDebug.preview.cameraController.state.yawRad-old)))>.1,prev,{timeout:15000});
    }
    async function waitAligned(){
      await page.waitForFunction(()=>{const d=window.__physioDebug,a=d.session.snapshot().actor,y=d.preview.cameraController.state.yawRad;
        return Math.abs(Math.atan2(Math.sin(a.rotationY-y-Math.PI),Math.cos(a.rotationY-y-Math.PI)))<.02&&
          Math.abs(Math.atan2(Math.sin(d.viewport3d.getPlugin('physio-scene').actor.rotation.y-a.rotationY),Math.cos(d.viewport3d.getPlugin('physio-scene').actor.rotation.y-a.rotationY)))<.001;
      },null,{timeout:45000,polling:'raf'});
    }
    const beforeTurn=await page.evaluate(snapshot);await drag(150);await waitAligned();
    const afterTurn=await page.evaluate(snapshot);
    assert(diff(afterTurn.actor.rotationY,beforeTurn.actor.rotationY)>.1,'reticle view turns the stationary body with the camera');
    assert(Math.hypot(afterTurn.actor.position[0]-beforeTurn.actor.position[0],afterTurn.actor.position[2]-beforeTurn.actor.position[2])<.005);
    log.aimedStationary={yawChange:diff(afterTurn.yaw,beforeTurn.yaw),bodyError:diff(afterTurn.actor.rotationY,afterTurn.yaw+Math.PI)};
    console.log('PASS exact Rephlexia dot and real mouse rotation of a stationary, reticle-locked body');

    async function moveCase(name,keys,input,expectedMode,minStrafe,minBack,first=false){
      await page.evaluate(()=>window.__physioDebug.session.resetActor());await waitAligned();
      const initial=await page.evaluate(snapshot),start=await page.evaluate(()=>window.__facingTrace.length);
      for(const key of keys)await page.keyboard.down(key);
      let frames;
      try{
        await page.waitForFunction(({start,expectedMode,minStrafe,minBack})=>window.__facingTrace.slice(start).filter(f=>
          f.visible&&f.animation.mode===expectedMode&&f.animation.gait?.strafeWeight>=minStrafe&&
          f.animation.gait?.backwardWeight>=minBack).length>=12,{start,expectedMode,minStrafe,minBack},{timeout:45000,polling:'raf'});
        frames=await page.evaluate(start=>window.__facingTrace.slice(start),start);
      }finally{for(const key of keys)await page.keyboard.up(key);}
      const valid=frames.filter(f=>f.animation.mode===expectedMode&&f.animation.gait?.strafeWeight>=minStrafe&&f.animation.gait?.backwardWeight>=minBack);
      assert(valid.length>=12,`${name}: insufficient ${expectedMode} frames`);
      const last=valid.at(-1),delta=[last.position[0]-initial.actor.position[0],last.position[2]-initial.actor.position[2]];
      const distance=Math.hypot(...delta),n=Math.hypot(...input),yaw=initial.yaw;
      const expected=[(input[0]*Math.cos(yaw)+input[1]*Math.sin(yaw))/n,(-input[0]*Math.sin(yaw)+input[1]*Math.cos(yaw))/n];
      const agreement=(delta[0]*expected[0]+delta[1]*expected[1])/Math.max(distance,1e-9);
      const bone=variation(valid);
      assert(distance>.15,`${name}: root did not move (${distance})`);
      assert(agreement>.96,`${name}: wrong movement axis (${agreement})`);
      assert(valid.every(f=>diff(f.rotationY,f.yaw+Math.PI)<.025),`${name}: body turned away from camera`);
      assert(bone>.04,`${name}: thigh did not actually animate (${bone})`);
      if(expectedMode==='directional-gait'){
        assert(valid.every(f=>f.animation.sources.length===0&&!f.animation.gait.captured),`${name}: forced forward mocap must not replace directional gait`);
      }else assert(valid.some(f=>f.animation.sources.some(x=>x.source?.includes('CMU 16_46'))),`${name}: selected forward mocap missing`);
      const g=last.animation.gait;
      if(input[0])assert(Math.sign(g.right)===Math.sign(input[0]),`${name}: lateral gait sign`);
      if(input[1])assert(Math.sign(g.forward)===-Math.sign(input[1]),`${name}: forward/back gait sign`);
      log[name]={firstPerson:first,distance,axisAgreement:agreement,bodyError:diff(last.rotationY,last.yaw+Math.PI),
        forward:g.forward,right:g.right,backwardWeight:g.backwardWeight,strafeWeight:g.strafeWeight,thighRadians:bone,mode:expectedMode};
    }
    await moveCase('forward',['w'],[0,-1],'mocap-gait',0,0);
    await moveCase('right',['d'],[1,0],'directional-gait',.75,0);
    await moveCase('left',['a'],[-1,0],'directional-gait',.75,0);
    await moveCase('back',['s'],[0,1],'directional-gait',0,.75);
    await moveCase('forwardRight',['w','d'],[1,-1],'mocap-gait',.30,0);
    await moveCase('backLeft',['s','a'],[-1,1],'directional-gait',.30,.55);
    console.log('PASS aimed forward, left, right, back and diagonals: body, physical displacement and animated bones');

    async function crouchCase(name,key,backward){
      await page.evaluate(()=>window.__physioDebug.session.resetActor());await waitAligned();
      await page.keyboard.press('c');
      await page.waitForFunction(()=>window.__physioDebug.viewport3d.getPlugin('physio-scene').animation.crouchMix>.98,null,{timeout:45000});
      const initial=await page.evaluate(snapshot),start=await page.evaluate(()=>window.__facingTrace.length);
      await page.keyboard.down(key);let frames;
      try{
        await page.waitForFunction(start=>window.__facingTrace.slice(start).filter(f=>f.animation.mode==='crouch-walk'&&f.animation.speed>.2).length>=14,start,{timeout:45000,polling:'raf'});
        frames=await page.evaluate(start=>window.__facingTrace.slice(start),start);
      }finally{await page.keyboard.up(key);}
      const valid=frames.filter(f=>f.animation.mode==='crouch-walk'&&f.animation.speed>.2),last=valid.at(-1);
      const moved=Math.hypot(last.position[0]-initial.actor.position[0],last.position[2]-initial.actor.position[2]);
      assert(moved>.12&&variation(valid)>.04,`${name}: crouch must move the root and bones`);
      assert(valid.every(f=>diff(f.rotationY,f.yaw+Math.PI)<.025),`${name}: aimed body must stay facing camera`);
      const changes=valid.slice(1).map((f,i)=>{
        const d=f.animation.phase-valid[i].animation.phase;return ((d+.5)%1+1)%1-.5;
      });
      const direction=backward?-1:1;
      assert(changes.filter(d=>d*direction>.0001).length>=8,`${name}: FBX playback must follow the input direction: ${changes}`);
      log[name]={distance:moved,thighRadians:variation(valid),phaseSteps:changes.filter(d=>d*direction>.0001).length,reverse:backward};
    }
    await crouchCase('crouchRight','d',false);
    await crouchCase('crouchBack','s',true);
    console.log('PASS aimed crouch strafe and reverse FBX playback on real keyboard/RAF');

    // Camera's own applied boom distance determines whether the dot is shown;
    // orbit in close mode must not pull a stationary body around.
    await page.evaluate(()=>window.__physioDebug.session.resetActor());
    await page.mouse.move(690,220);await page.mouse.wheel(0,-1300);
    await page.waitForFunction(()=>{const d=window.__physioDebug;return d.preview.lastPose?.reticleVisible===false&&!d.session.controller.cameraCoupled;},null,{timeout:45000,polling:'raf'});
    const free0=await page.evaluate(snapshot);await drag(-160);
    await page.waitForTimeout(400);const free1=await page.evaluate(snapshot);
    assert.equal(free1.visible,false);assert(diff(free1.yaw,free0.yaw)>.1);
    assert(diff(free1.actor.rotationY,free0.actor.rotationY)<.015,'without reticle the idle body must not follow camera');
    const old=free1.actor.position;await page.keyboard.down('d');
    try{await page.waitForFunction(old=>{const a=window.__physioDebug.session.snapshot().actor;
      const target=Math.atan2(a.velocity[0],a.velocity[2]),d=Math.atan2(Math.sin(a.rotationY-target),Math.cos(a.rotationY-target));
      return Math.hypot(a.position[0]-old[0],a.position[2]-old[2])>.3&&Math.abs(d)<.06;},old,{timeout:45000,polling:'raf'});
    }finally{await page.keyboard.up('d');}
    const freeMove=await page.evaluate(snapshot);assert(!freeMove.coupled);
    log.freeView={orbitYawChange:diff(free1.yaw,free0.yaw),idleBodyChange:diff(free1.actor.rotationY,free0.actor.rotationY),
      movementFacingError:diff(freeMove.actor.rotationY,Math.atan2(freeMove.actor.velocity[0],freeMove.actor.velocity[2]))};
    console.log('PASS close third-person view: mouse orbits idle body, movement turns toward velocity');

    await page.keyboard.press('v');
    await page.waitForFunction(()=>{const d=window.__physioDebug;return d.preview.cameraController?.state.firstPerson&&d.preview.lastPose?.focusMode==='first-person'&&d.session.controller.cameraCoupled;},null,{timeout:45000});
    await waitAligned();const fp0=await page.evaluate(snapshot);assert(fp0.visible&&fp0.first);
    // Camera and body stay rigid even while the physics session is paused.
    await page.evaluate(()=>window.__physioDebug.session.setRunning(false));await drag(165);await waitAligned();
    const fp1=await page.evaluate(snapshot);
    assert(diff(fp1.yaw,fp0.yaw)>.1);assert(diff(fp1.actor.rotationY,fp1.yaw+Math.PI)<.001);
    assert(Math.hypot(fp1.actor.position[0]-fp0.actor.position[0],fp1.actor.position[2]-fp0.actor.position[2])<.005);
    const targetEye=[fp1.eye[0]-Math.sin(fp1.yaw)*fp1.nose,fp1.eye[1]+fp1.noseY,fp1.eye[2]-Math.cos(fp1.yaw)*fp1.nose];
    assert(Math.hypot(...targetEye.map((v,i)=>v-fp1.camera[i]))<.005,'camera is anchored to the rotated head');
    assert(fp1.camera[1]>1.25,'standing first person stays at eye/head height, not the pelvis');
    const forward=[Math.sin(fp1.actor.rotationY),Math.cos(fp1.actor.rotationY)],look=[fp1.direction[0],fp1.direction[2]];
    assert((forward[0]*look[0]+forward[1]*look[1])/Math.hypot(...look)>.999,'camera and body look the same way');
    log.firstPersonIdle={yawChange:diff(fp1.yaw,fp0.yaw),bodyError:diff(fp1.actor.rotationY,fp1.yaw+Math.PI),eyeError:Math.hypot(...targetEye.map((v,i)=>v-fp1.camera[i]))};
    await page.evaluate(()=>window.__physioDebug.session.setRunning(true));
    await moveCase('firstPersonRight',['d'],[1,0],'directional-gait',.75,0,true);
    await moveCase('firstPersonBack',['s'],[0,1],'directional-gait',0,.75,true);
    await page.keyboard.press('v');
    await page.waitForFunction(()=>{const d=window.__physioDebug;return !d.preview.cameraController.state.firstPerson&&d.preview.lastPose?.reticleVisible===false&&!d.session.controller.cameraCoupled;},null,{timeout:45000});
    await page.evaluate(()=>window.__physioDebug.session.resetActor());
    await page.mouse.move(690,220);await page.mouse.wheel(0,1800);
    await page.waitForFunction(()=>{const d=window.__physioDebug;return d.preview.lastPose?.reticleVisible===true&&d.session.controller.cameraCoupled;},null,{timeout:45000,polling:'raf'});
    await waitAligned();
    await page.waitForFunction(()=>{const d=window.__physioDebug,r=d.session.controller.cameraAimRay,p=d.preview.lastPose;
      return r&&p&&Math.hypot(...r.origin.map((v,i)=>v-p.cam[['x','y','z'][i]]))<.06&&
        Math.hypot(...r.target.map((v,i)=>v-p.focus[['x','y','z'][i]]))<.06;},null,{timeout:10000,polling:'raf'});
    const relock=await page.evaluate(snapshot);assert(relock.visible&&!relock.first&&relock.aimRay);
    log.relock={bodyError:diff(relock.actor.rotationY,relock.yaw+Math.PI),aimRay:relock.aimRay};
    console.log('PASS first-person stationary and moving coupling, paused mouse look, return and zoom relock');

    // An obstacle can hide the reticle even with the wheel target still far
    // away. Exercise the actual scene raycast and boom hysteresis, not a fake
    // zoom-distance flag, then remove the obstruction and verify relock.
    const obstacle=await page.evaluate(()=>{
      const d=window.__physioDebug,s=d.session,p=d.preview,scene=d.viewport3d.getPlugin('physio-scene');
      const {focus}=p.lastPose,{yawRad:y,pitchRad:q}=p.cameraController.state;
      s.setGravity(0);const id=s.addProp('box'),body=s.getEntries().find(x=>x.id===id).entry.body;
      body.position.set(focus.x+Math.sin(y)*Math.cos(q)*1.45,focus.y+Math.sin(q)*1.45,focus.z+Math.cos(y)*Math.cos(q)*1.45);
      body.velocity.set(0,0,0);body.angularVelocity.set(0,0,0);body.wakeUp();scene.sync(0);
      const mesh=scene.obstacles.find(m=>m.userData.physioId===id);mesh.scale.setScalar(2);mesh.updateMatrixWorld(true);
      return id;
    });
    await page.waitForFunction(()=>{const d=window.__physioDebug;return d.preview.cameraController.state.distanceM>3.5&&d.preview.lastPose?.reticleVisible===false&&!d.session.controller.cameraCoupled;},null,{timeout:45000,polling:'raf'});
    const blocked=await page.evaluate(snapshot);
    await page.evaluate(id=>{const s=window.__physioDebug.session;s.select(id);s.removeSelected();},obstacle);
    await page.waitForFunction(()=>{const d=window.__physioDebug;return d.preview.lastPose?.reticleVisible===true&&d.session.controller.cameraCoupled;},null,{timeout:45000,polling:'raf'});
    await waitAligned();log.obstruction={hiddenWhileTargetFar:!blocked.visible,relocked:true};
    assert.deepEqual(errors,[]);await context.close();
    console.log('PASS real obstruction hides the reticle and releases coupling despite a far zoom target; removal relocks');

    // Exercise native pointer-lock activation as well. Chromium's headless CDP
    // warps locked mouse positions, so feed relative events to the locked
    // handler; the keyboard and the lock itself are real browser interactions.
    context=await browser.newContext({viewport:{width:1100,height:720},deviceScaleFactor:1,reducedMotion:'reduce'});
    page=await context.newPage();errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});await ready(page);
    await page.locator('[data-preview-start]').click();
    await page.waitForFunction(()=>document.pointerLockElement===window.__physioDebug.viewport3d.canvas,null,{timeout:30000});
    async function lockedLook(){
      const old=await page.evaluate(()=>window.__physioDebug.preview.cameraController.state.yawRad);
      await page.evaluate(()=>{for(const dx of [0,95]){const e=new MouseEvent('mousemove',{bubbles:true});Object.defineProperties(e,{movementX:{value:dx},movementY:{value:0}});window.dispatchEvent(e);}});
      await page.waitForFunction(old=>Math.abs(Math.atan2(Math.sin(window.__physioDebug.preview.cameraController.state.yawRad-old),Math.cos(window.__physioDebug.preview.cameraController.state.yawRad-old)))>.1,old,{timeout:15000});
      await waitAligned();
    }
    const locked0=await page.evaluate(snapshot);await lockedLook();const locked1=await page.evaluate(snapshot);
    assert(diff(locked1.actor.rotationY,locked0.actor.rotationY)>.1);
    await page.keyboard.down('d');
    try{await page.waitForFunction(pos=>{const d=window.__physioDebug,a=d.session.snapshot().actor,g=d.viewport3d.getPlugin('physio-scene').animation.gait;
      return Math.hypot(a.position[0]-pos[0],a.position[2]-pos[2])>.15&&g?.strafeWeight>.6&&Math.abs(Math.atan2(Math.sin(a.rotationY-d.preview.cameraController.state.yawRad-Math.PI),Math.cos(a.rotationY-d.preview.cameraController.state.yawRad-Math.PI)))<.02;},locked1.actor.position,{timeout:45000,polling:'raf'});
    }finally{await page.keyboard.up('d');}
    await page.keyboard.press('v');await page.waitForFunction(()=>window.__physioDebug.preview.cameraController.state.firstPerson,null,{timeout:45000});
    await lockedLook();const lockedFp=await page.evaluate(snapshot);
    assert(lockedFp.first&&diff(lockedFp.actor.rotationY,lockedFp.yaw+Math.PI)<.02);
    log.pointerLock={active:true,thirdYawChange:diff(locked1.yaw,locked0.yaw),firstPersonBodyError:diff(lockedFp.actor.rotationY,lockedFp.yaw+Math.PI)};
    assert.deepEqual(errors,[]);await context.close();
    console.log('PASS native pointer lock with relative-event look, real strafe key and first-person coupling');

    // Fresh browser for the touch section: after several software-rendered
    // WebGL contexts in one headless browser Chromium stops synthesizing
    // click from taps (pointer events still fire), unrelated to app code.
    await browser.close();
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,
      args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--js-flags=--max-old-space-size=256']});
    context=await browser.newContext({viewport:{width:390,height:780},deviceScaleFactor:1,hasTouch:true,isMobile:true,reducedMotion:'reduce'});
    page=await context.newPage();errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});await ready(page);
    await page.locator('[data-preview-start]').tap();await page.waitForFunction(()=>window.__physioDebug.preview.controlling&&window.__physioDebug.session.controller.cameraCoupled,null,{timeout:45000});
    const cdp=await context.newCDPSession(page);
    async function swipe(){
      const old=await page.evaluate(()=>window.__physioDebug.preview.cameraController.state.yawRad);
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:260,y:250,id:8}]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:345,y:260,id:8}]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await page.waitForFunction(old=>Math.abs(Math.atan2(Math.sin(window.__physioDebug.preview.cameraController.state.yawRad-old),Math.cos(window.__physioDebug.preview.cameraController.state.yawRad-old)))>.1,old,{timeout:45000});
      await waitAligned();
    }
    const mobile0=await page.evaluate(snapshot);await swipe();const mobile1=await page.evaluate(snapshot);
    assert(diff(mobile1.actor.rotationY,mobile0.actor.rotationY)>.1);
    // Chromium finishes the low-level swipe asynchronously before a new tap.
    await page.waitForTimeout(400);
    await page.locator('[data-preview-action="camera"]').tap();
    // Интервальный поллинг: после нескольких WebGL-контекстов в одном браузере
    // RAF в эмулируемом мобильном контексте может душиться, и ожидание с
    // polling:'raf' не заметит уже переключённое состояние.
    await page.waitForFunction(()=>window.__physioDebug.preview.cameraController.state.firstPerson,null,{timeout:45000,polling:500});
    const mobileFp0=await page.evaluate(snapshot);await swipe();const mobileFp1=await page.evaluate(snapshot);
    assert(diff(mobileFp1.yaw,mobileFp0.yaw)>.1&&diff(mobileFp1.actor.rotationY,mobileFp1.yaw+Math.PI)<.02);
    const button=await page.locator('[data-preview-touch] [data-move="right"]').boundingBox(),pos=mobileFp1.actor.position;
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:button.x+button.width/2,y:button.y+button.height/2,id:9}]});
    try{await page.waitForFunction(pos=>{const d=window.__physioDebug,a=d.session.snapshot().actor,g=d.viewport3d.getPlugin('physio-scene').animation.gait;
      return Math.hypot(a.position[0]-pos[0],a.position[2]-pos[2])>.15&&g?.strafeWeight>.55&&Math.abs(Math.atan2(Math.sin(a.rotationY-d.preview.cameraController.state.yawRad-Math.PI),Math.cos(a.rotationY-d.preview.cameraController.state.yawRad-Math.PI)))<.02;},pos,{timeout:45000,polling:'raf'});
    }finally{await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
    const mobileEnd=await page.evaluate(snapshot);
    log.touch={thirdYawChange:diff(mobile1.yaw,mobile0.yaw),firstYawChange:diff(mobileFp1.yaw,mobileFp0.yaw),
      bodyError:diff(mobileEnd.actor.rotationY,mobileEnd.yaw+Math.PI),distance:Math.hypot(mobileEnd.actor.position[0]-pos[0],mobileEnd.actor.position[2]-pos[2])};
    assert.deepEqual(errors,[]);await context.close();
    console.log('PASS emulated touch camera in both views and first-person lateral movement');
    if(process.env.FACING_TRACE_FILE)writeFileSync(process.env.FACING_TRACE_FILE,JSON.stringify(log,null,2));
    console.log(JSON.stringify(log,null,2));
  }finally{await browser?.close();await server?.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
