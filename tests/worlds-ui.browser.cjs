const {chromium}=require('playwright');const assert=require('node:assert/strict');const {resolve}=require('node:path');
(async()=>{const browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});try{
 const page=await browser.newPage({viewport:{width:1280,height:820}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(process.env.PHYSIO_URL||`file://${resolve(__dirname,'../standalone/index.html')}?debug`);await page.waitForSelector('[data-app-ready=true]',{timeout:90000});
 assert.equal(await page.locator('[data-display-scope]').count(),0,'no separate Display area');
 const tabs=await page.locator('.lm-TabBar-tab').allTextContents();assert(tabs.some(t=>t.includes('Объект'))&&tabs.some(t=>t.includes('Структура')),JSON.stringify(tabs));
 await page.locator('.lm-TabBar-tab').filter({hasText:'Объект'}).first().click();
 // Object selector now lives in the 3D toolbar; the old .physio-object-scope section is not rendered in the layout.
 const geometry=await page.locator('[data-object-select]').first().evaluate(e=>({wrap:e.getBoundingClientRect().width,button:e.querySelector('[role=combobox]').getBoundingClientRect().width}));
 assert(geometry.wrap>100&&Math.abs(geometry.wrap-geometry.button)<1,JSON.stringify(geometry));
 await page.locator('.lm-TabBar-tab').filter({hasText:'Структура'}).click();assert(await page.locator('[data-structure-search]').evaluate(e=>!!e.closest('.b-header-hint')),'search in subtitle');
 await page.locator('[data-structure-search]').fill('геометрия');assert.match(await page.locator('[data-structure-tree]').textContent(),/Геометрия/);await page.locator('[data-structure-search]').fill('');
 assert.deepEqual(await page.evaluate(()=>({props:__physioDebug.session.snapshot().props.filter(p=>p.type!=='character').length,statics:__physioDebug.session.physio.statics.length,cell:__physioDebug.environment.grid.uniforms.uCell.value})),{props:0,statics:0,cell:1});
 await page.evaluate(()=>__physioDebug.session.controller.teleport([1,0,1]));await page.waitForFunction(()=>{const f=__physioDebug.environment.grid.uniforms.uFocus.value;return Math.abs(f.x-1)<.05&&Math.abs(f.y-1)<.05},{},{timeout:15000});await page.evaluate(()=>__physioDebug.session.controller.teleport([0,0,0]));
 const userId=await page.evaluate(()=>__physioDebug.session.addProp('box'));
 await page.locator('[data-v3d-graphics-toggle]').click();assert.deepEqual(await page.locator('[data-world]').allTextContents(),['Студия','Зал']);
 assert.equal(await page.locator('[data-v3d-display-control=floor-grid]').count(),1);
 const object=page.locator('[data-v3d-display-control=object]');await object.uncheck();assert.equal(await page.evaluate(()=>__physioDebug.viewport3d.getPlugin('physio-scene').controlledObject.visible),false);await object.check();
 await page.locator('[data-world=gym]').click();await page.waitForFunction(()=>__physioDebug.environment.currentId==='gym');
 assert.equal(await page.locator('[data-v3d-display-control=floor-grid]').count(),0);
 assert.deepEqual(await page.evaluate(()=>({props:__physioDebug.session.snapshot().props.filter(p=>p.type!=='character').length,statics:__physioDebug.session.physio.statics.length,pools:__physioDebug.session.physio.pools.length})),{props:25,statics:47,pools:2});
 const props=page.locator('[data-v3d-display-control=map-setting-props]'),waves=page.locator('[data-v3d-display-control=map-setting-waves]');assert(await props.isChecked()&&await waves.isChecked());
 await props.uncheck();assert.equal(await page.evaluate(()=>__physioDebug.session.snapshot().props.filter(p=>p.type!=='character').length),1);assert.equal(await page.evaluate(id=>__physioDebug.session.snapshot().props.filter(p=>p.type!=='character')[0].id,userId),userId);
 // Real Cannon sphere (r=0.22 m) lands on the Gym's 0.48 m podium: centre at 0.70 m, not the floor's 0.22 m.
 const landed=await page.evaluate(()=>{const s=__physioDebug.session;s.setPlayerModel('sphere');const b=s.playerProp.body;b.position.set(0,2,-5.5);b.velocity.set(0,0,0);b.wakeUp();for(let i=0;i<360;i++)s.step(1/60);return b.position.y});assert(landed>.68&&landed<.72,`sphere podium height ${landed}`);
 const boxLanded=await page.evaluate(()=>{const s=__physioDebug.session;s.setPlayerModel('box');const b=s.playerProp.body;b.position.set(0,2,-5.5);b.velocity.set(0,0,0);b.angularVelocity.set(0,0,0);b.quaternion.set(0,0,0,1);b.wakeUp();for(let i=0;i<360;i++)s.step(1/60);return b.position.y});assert(boxLanded>.68&&boxLanded<.72,`box podium height ${boxLanded}`);
 await page.evaluate(()=>__physioDebug.session.setPlayerModel('capsule'));await waves.uncheck();

 await props.check();
 // The landing probes above switch the controlled model, which replaces the user box, so only the 24 map props remain.
 assert.equal(await page.evaluate(()=>__physioDebug.session.snapshot().props.filter(p=>p.type!=='character').length),24);
 await page.evaluate(()=>__physioDebug.session.addProp('box'));// fresh user prop: it must survive the world switch below
 await page.evaluate(()=>{const root=__physioDebug.viewport3d.scene.getObjectByName('EnvGymCircularArena');window.__disposedGeometry=false;root.children.find(x=>x.geometry).geometry.addEventListener('dispose',()=>window.__disposedGeometry=true)});
 await page.locator('[data-world=studio]').click();await page.waitForFunction(()=>__physioDebug.environment.currentId==='studio');
 assert.deepEqual(await page.evaluate(()=>({props:__physioDebug.session.snapshot().props.filter(p=>p.type!=='character').length,statics:__physioDebug.session.physio.statics.length,pools:__physioDebug.session.physio.pools.length,gym:!!__physioDebug.viewport3d.scene.getObjectByName('EnvGymCircularArena'),disposed:__disposedGeometry})),{props:1,statics:0,pools:0,gym:false,disposed:true});
 assert.equal(await page.locator('[data-v3d-display-control=map-setting-props]').count(),0);assert.equal(await page.locator('[data-v3d-display-control=floor-grid]').count(),1);
 await page.locator('[data-world=gym]').click();await page.waitForFunction(()=>__physioDebug.environment.currentId==='gym');assert.equal(await waves.isChecked(),false,'map settings persist across switches');await waves.check();await page.evaluate(()=>__physioDebug.session.reset());assert.equal(await page.evaluate(()=>__physioDebug.session.snapshot().props.filter(p=>p.type!=='character').length),24,'reset recreates current map props');
 await page.locator('[data-world=studio]').click();await page.waitForFunction(()=>__physioDebug.environment.currentId==='studio');assert.equal(await page.evaluate(()=>__physioDebug.session.snapshot().props.filter(p=>p.type!=='character').length),0);
 assert.deepEqual(errors,[]);console.log('PASS Physio shared UI, subtitle search, default empty metric studio, Gym settings, physics, preservation and cleanup');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
