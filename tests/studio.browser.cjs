/* Real browser regression: built-in viewport, actual RAF/keyboard/contacts,
 * pointer dragging, independent scopes, UI commands, lifecycle and compact dock.
 * PHYSIO_URL may point to production preview or a self-contained file:// HTML;
 * without it this starts an isolated Vite server. No movement or physics frames
 * are simulated directly in the browser. */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {resolve}=require('node:path');
const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));

(async()=>{
  let server,browser,url=process.env.PHYSIO_URL;
  try{
    if(!url){
      const {createServer}=await import('vite');
      server=await createServer({configFile:resolve(__dirname,'../vite.config.js'),logLevel:'silent',server:{host:'127.0.0.1',port:0,strictPort:false}});
      await server.listen();url=`http://127.0.0.1:${server.httpServer.address().port}/`;
    }
    url+=(url.includes('?')?'&':'?')+'debug';
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,
      args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader','--js-flags=--max-old-space-size=256']});
    const page=await browser.newPage({viewport:{width:1100,height:720},deviceScaleFactor:1,reducedMotion:'reduce'}),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
    await page.waitForSelector('[data-app-ready="true"]',{timeout:90000});
    await page.waitForFunction(()=>window.__physioDebug?.viewport3d?.getPlugin('physio-scene'),null,{timeout:30000});
    const initial=await page.evaluate(()=>{
      const app=window.__physioDebug,v=app.viewport3d;let skinned=0;v.getPlugin('physio-scene').mannequin.traverse(o=>{if(o.isSkinnedMesh)skinned++});
      return {viewport:v.id,plugins:v.listPlugins(),skinned,canvas:v.canvas.tagName,props:app.session.snapshot().props.length};
    });
    assert.equal(initial.viewport,'viewport3d');assert.equal(initial.canvas,'CANVAS');assert.equal(initial.skinned,1);assert.equal(initial.props,1);
    assert(initial.plugins.some(p=>p.id==='physio-scene'&&p.active));
    console.log('PASS built-in viewport3d, real mannequin and registered scene plugin');

    // In the editor physics simulation the keyboard drives the controlled
    // entity (the capsule here — re-selected after addProp possessed the
    // sphere). Wait for a sleeping ball, verify editor driving, launch the
    // actual project preview, then collide using real keys and the live RAF.
    await page.evaluate(()=>{const s=__physioDebug.session,id=s.addProp('sphere'),b=s.getEntries().find(x=>x.id===id).entry.body;b.position.set(.92,.24,.24);b.velocity.setZero();b.wakeUp();s.select('capsule');});
    await page.waitForFunction(()=>window.__physioDebug.session.getEntries().find(x=>x.id==='ball-1')?.entry.body.sleepState===2,null,{timeout:60000});
    const before=await page.evaluate(()=>window.__physioDebug.session.snapshot());
    await page.locator('canvas').focus();await page.keyboard.down('a');await page.waitForTimeout(400);await page.keyboard.up('a');
    assert(dist(before.actor.position,await page.evaluate(()=>window.__physioDebug.session.snapshot().actor.position))>.005,'editor physics keyboard drives the controlled capsule');
    await page.evaluate(()=>window.__physioDebug.session.resetActor());await page.waitForTimeout(300);
    await page.locator('[data-preview-start]').click();
    await page.waitForFunction(()=>window.__physioDebug.preview?.controlling);
    try{
      await page.keyboard.down('a');
      await page.waitForFunction(x=>window.__physioDebug.session.snapshot().props.find(p=>p.id==='ball-1').position[0]>x+.12,before.props.find(p=>p.id==='ball-1').position[0],{timeout:30000,polling:'raf'});
    }finally{await page.keyboard.up('a');}
    const after=await page.evaluate(()=>window.__physioDebug.session.snapshot());
    const moved=dist(before.props.find(p=>p.id==='ball-1').position,after.props.find(p=>p.id==='ball-1').position);
    assert(moved>.12&&dist(before.actor.position,after.actor.position)>.1);
    if(await page.evaluate(()=>!!document.pointerLockElement)){
      await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.pointerLockElement);
    }
    if(await page.evaluate(()=>window.__physioDebug.preview.active))await page.keyboard.press('Escape');
    await page.waitForFunction(()=>!window.__physioDebug.preview.active);
    console.log(`PASS view blocks keyboard; launched player + live RAF pushed sleeping ball ${moved.toFixed(3)} m`);

    await page.locator('[data-reset]').click();
    await page.locator('[data-run]').click();
    assert.equal(await page.evaluate(()=>window.__physioDebug.session.running),false);
    const paused=await page.evaluate(()=>window.__physioDebug.session.snapshot().actor.position);
    await page.locator('canvas').focus();await page.keyboard.down('w');await page.waitForTimeout(500);await page.keyboard.up('w');
    assert.deepEqual(await page.evaluate(()=>window.__physioDebug.session.snapshot().actor.position),paused);
    assert.equal(await page.locator('[data-step]').isEnabled(),true);await page.locator('[data-step]').click();
    await page.locator('[data-run]').click();assert.equal(await page.evaluate(()=>window.__physioDebug.session.running),true);
    console.log('PASS pause, single step, reset and disabled input while paused');

    await page.locator('.lm-TabBar-tab').filter({hasText:'Объекты сцены'}).click();
    await page.locator('[data-add="box"]').click();
    await page.waitForFunction(()=>window.__physioDebug.session.snapshot().props.length===2);
    let selected=await page.evaluate(()=>window.__physioDebug.session.snapshot().selected);assert.equal(selected.type,'box');
    await page.locator('[data-mass]').fill('5.5');await page.locator('[data-mass]').press('Tab');
    await page.waitForFunction(()=>window.__physioDebug.session.snapshot().selected?.mass===5.5);
    await page.locator('[data-impulse]').click();
    assert((await page.evaluate(()=>window.__physioDebug.session.snapshot().selected.speed))>.1);
    await page.locator('[data-remove]').click();assert.equal(await page.evaluate(()=>window.__physioDebug.session.snapshot().props.length),1);
    await page.locator('.lm-TabBar-tab').filter({hasText:'Физика'}).click();
    await page.getByRole('tab',{name:'Среда',exact:true}).click();
    await page.locator('[data-gravity]').focus();await page.keyboard.press('Home');
    await page.waitForFunction(()=>window.__physioDebug.session.snapshot().gravity===-25);
    await page.locator('[data-time]').focus();await page.keyboard.press('End');
    await page.waitForFunction(()=>window.__physioDebug.session.snapshot().timeScale===2);
    await page.getByRole('tab',{name:'Симуляция',exact:true}).click();await page.locator('[data-reset]').click();
    assert.equal(await page.evaluate(()=>window.__physioDebug.session.snapshot().gravity),-9.81);
    console.log('PASS object creation, selection, mass, impulse, removal and environment controls');

    // Colliders of every character entity (capsule included, one system)
    // follow the Display > Colliders toggle; click his torso point first.
    const playerPoint=await page.evaluate(()=>{
      const v=__physioDebug.viewport3d,plugin=v.getPlugin('physio-scene');
      const p=plugin.actor.position.clone();p.y+=.3;
      const proj=p.project(v.camera),rect=v.canvas.getBoundingClientRect();
      return {x:rect.left+(proj.x+1)/2*rect.width,y:rect.top+(1-proj.y)/2*rect.height};
    });
    await page.mouse.click(playerPoint.x,playerPoint.y);await page.waitForTimeout(300);
    await page.locator('[data-v3d-graphics-toggle]').click();
    for(const [id,selector] of [['floor-grid','grid'],['collider','collider'],['object','object']]){
      const control=page.locator(`[data-v3d-display-control="${id}"]`),was=await control.isChecked();
      await control.setChecked(!was);
      const visible=await page.evaluate(selector=>selector==='grid'?__physioDebug.environment.grid.visible:selector==='collider'?__physioDebug.viewport3d.getPlugin('physio-scene').getObjectById('capsule').getObjectByName('PhysioCharacterCollider').visible:__physioDebug.viewport3d.getPlugin('physio-scene').controlledObject.visible,selector);
      assert.equal(visible,!was);await control.setChecked(was);
    }
    await page.locator('[data-v3d-graphics-toggle]').click();
    console.log('PASS viewport Display toggles update actual 3D objects');
    await page.getByRole('button',{name:'Справка',exact:true}).click();await page.getByRole('button',{name:'Лицензии и ограничения',exact:true}).click();
    assert.equal(await page.locator('dialog').isVisible(),true);const notices=await page.locator('dialog pre').textContent();assert(notices.includes('noncommercial')&&notices.includes('Cannon ES'));
    await page.locator('dialog button').click();assert.equal(await page.locator('dialog').isVisible(),false);
    await page.getByRole('button',{name:'Справка',exact:true}).click();await page.getByRole('button',{name:'Лицензии и ограничения',exact:true}).click();await page.keyboard.press('Escape');assert.equal(await page.locator('dialog').isVisible(),false);
    console.log('PASS embedded third-party notices, dialog close and reopen');
    await page.evaluate(()=>{const s=__physioDebug.session,id=s.addProp('sphere'),b=s.getEntries().find(x=>x.id===id).entry.body;b.position.set(.92,.24,.24);b.velocity.setZero();b.wakeUp();});

    // Pick the real object in the canvas, drag it with the pointer and release.
    await page.waitForTimeout(600);
    const pointer=await page.evaluate(()=>{
      const {viewport3d:v,session}=window.__physioDebug;let object=null;
      v.scene.traverse(node=>{if(node.userData?.physioId==='ball-1')object=node;});
      const p=object.getWorldPosition(new v.THREE.Vector3()).project(v.camera),r=v.canvas.getBoundingClientRect();
      return {x:r.left+(p.x+1)*r.width/2,y:r.top+(1-p.y)*r.height/2,start:session.snapshot().props.find(x=>x.id==='ball-1').position};
    });
    await page.mouse.move(pointer.x,pointer.y);await page.mouse.down();
    await page.waitForFunction(()=>window.__physioDebug.session.snapshot().selectedId==='ball-1',null,{timeout:10000});
    await page.mouse.move(pointer.x-90,pointer.y-55,{steps:8});
    await page.waitForFunction(start=>{const p=window.__physioDebug.session.snapshot().selected?.position;return p&&Math.hypot(...p.map((v,i)=>v-start[i]))>.08;},pointer.start,{timeout:30000});
    await page.mouse.up();assert.equal(await page.evaluate(()=>window.__physioDebug.session.physio.grabs.size),0);
    console.log('PASS real pointer selection, grab, drag and release');

    // Dragging the ball made it the controlled entity (sphere cannot crouch);
    // hand control back to the capsule entity for the posture checks.
    await page.evaluate(()=>window.__physioDebug.session.select('capsule'));
    await page.locator('.lm-TabBar-tab').filter({hasText:'Управление'}).click();
    await page.locator('[data-crouch]').click();assert.equal(await page.evaluate(()=>window.__physioDebug.session.snapshot().actor.crouching),true);
    await page.locator('[data-prone]').click();const prone=await page.evaluate(()=>window.__physioDebug.session.snapshot().actor);assert(prone.prone&&!prone.crouching);
    await page.locator('[data-prone]').click();await page.locator('[data-jump]').click();
    await page.waitForFunction(()=>window.__physioDebug.session.snapshot().actor.position[1]>.1,null,{timeout:30000});
    console.log('PASS control scope posture exclusivity and live jump');

    // A framework scope becoming unavailable deactivates the plugin and
    // releases its scene/input. Re-enable it without duplicating canvases.
    let life=await page.evaluate(()=>{
      const a=window.__physioDebug,v=a.viewport3d;a.availability.setAvailable('physics',false);
      let groups=0;v.scene.traverse(o=>{if(o.name==='PhysioStudioScene')groups++});
      return {active:!!v.getPlugin('physio-scene'),groups,canvases:document.querySelectorAll('canvas').length};
    });
    assert.deepEqual(life,{active:false,groups:0,canvases:1});
    life=await page.evaluate(()=>{
      const a=window.__physioDebug,v=a.viewport3d;a.availability.setAvailable('physics',true);
      let groups=0;v.scene.traverse(o=>{if(o.name==='PhysioStudioScene')groups++});
      return {active:!!v.getPlugin('physio-scene'),groups,canvases:document.querySelectorAll('canvas').length};
    });
    assert.deepEqual(life,{active:true,groups:1,canvases:1});
    const destroyed=await page.evaluate(()=>{
      const a=window.__physioDebug,v=a.viewport3d,s=a.session,c=v.canvas,x=a.exchange;a.destroy();
      return {viewport:v.disposed,session:s.disposed,canvasConnected:c.isConnected,channel:x.channel('control'),second:a.destroy()};
    });
    assert.deepEqual(destroyed,{viewport:true,session:true,canvasConnected:false,channel:null,second:false});
    await page.evaluate(()=>window.__physioBoot());
    await page.waitForSelector('[data-app-ready="true"]',{timeout:30000});
    assert.equal(await page.locator('canvas').count(),1);
    console.log('PASS scope deactivation/reactivation, full disposal and clean reboot');

    await page.setViewportSize({width:390,height:844});
    await page.waitForTimeout(500);
    await page.locator('[data-v3d-graphics-toggle]').click();
    await page.locator('[data-v3d-display-control="floor-grid"]').waitFor({state:'visible',timeout:15000});
    await page.locator('[data-v3d-graphics-toggle]').click();
    await page.locator('.lm-TabBar-tab').filter({hasText:'Физика'}).click();
    assert.equal(await page.locator('[data-run]').isVisible(),true);
    assert.equal(await page.locator('canvas').isVisible(),true);
    if(process.env.PHYSIO_SCREENSHOT)await page.screenshot({path:process.env.PHYSIO_SCREENSHOT});
    assert.deepEqual(errors,[],`Browser errors: ${JSON.stringify(errors)}`);
    console.log('PASS compact dock and browser without page errors');
  }finally{await browser?.close();await server?.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
