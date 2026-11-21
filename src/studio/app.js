import {mountSharedGizmoHost,viewportClasses} from '../shared/viewport3d-shell.js';
import * as THREE from 'three';
import {createStudio,resolveConfig,serializeConfig,createCustomSelect,syncRangeFill} from 'uix-preparatorio';
import {mountScopeNodes,createScopeAvailability,bindScopeDependencies,activateViewport3DScope} from 'framework-preparatorio';
import {createPhysioSession} from '../../api/engine.js';
import {createScopeExchange,createDisplayState} from '../../api/scopes.js';
import {createPhysioRegistry,defaultLayouts,layoutMode,placements} from './registry.js';
import {activateControl,activateDisplay,activatePhysics} from './scopes.js';
import {createPhysioScenePlugin} from '../plugins/viewport3d/scene.js';
import {CHARACTER_MODE,createStudioPreview} from './preview.js';
import licenseNotices from '../../THIRD_PARTY_NOTICES.txt?raw';

const STUDIO_ID='fws-physio';
function panelsFor(registry){return registry.list().map(scope=>({
  id:scope.areaId,title:scope.label,hint:scope.hint,iconPath:scope.iconPath,hideable:scope.hideable,
  className:`physio-area physio-area-${scope.areaId}`,...(placements[scope.id]??{}),
  render(body){const slot=document.createElement('div');slot.dataset.scopeSlot=scope.id;body.append(slot);},
}));}

/** Responsive Lumino layouts, saved per breakpoint just as in Evolvia. */
function installLayouts(studio){
  let mode=layoutMode(window.innerWidth),restoring=false,previewSnapshot=null;
  const key=name=>`${STUDIO_ID}.panels.${name}.v1`;
  const read=name=>{try{return JSON.parse(localStorage.getItem(key(name))||'null');}catch{return null;}};
  const write=(name,value)=>{try{localStorage.setItem(key(name),JSON.stringify(value));}catch{}};
  const ids=node=>!node?[]:node.type==='tab-area'?(node.widgets??[]):(node.children??[]).flatMap(ids);
  function prune(node){
    if(!node||typeof node!=='object')return null;
    if(node.type==='tab-area'){
      const previous=node.widgets??[],widgets=previous.filter(id=>studio.panels[id]&&studio.isAreaVisible(id));if(!widgets.length)return null;
      const selected=previous[Math.max(0,node.currentIndex||0)],i=widgets.indexOf(selected);
      return {type:'tab-area',widgets,currentIndex:i>=0?i:Math.min(node.currentIndex||0,widgets.length-1)};
    }
    if(node.type!=='split-area'||!Array.isArray(node.children))return null;
    const children=node.children.map((child,i)=>({node:prune(child),size:node.sizes?.[i]??1})).filter(x=>x.node);
    if(!children.length)return null;if(children.length===1)return children[0].node;
    return {type:'split-area',orientation:node.orientation==='vertical'?'vertical':'horizontal',sizes:children.map(x=>x.size),children:children.map(x=>x.node)};
  }
  function save(){if(restoring||previewSnapshot||layoutMode(window.innerWidth)!==mode)return;const layout=serializeConfig(studio.dock.saveLayout().main);if(layout&&ids(layout).includes('viewport'))write(mode,layout);}
  function apply(next,force=false){
    const saved=force?null:read(next),source=saved&&ids(saved).includes('viewport')?saved:defaultLayouts[next];
    const config=prune(source)||prune(defaultLayouts[next]);restoring=true;
    try{
      studio.dock.restoreLayout({main:resolveConfig(config,studio.panels)});
      for(const id of Object.keys(studio.panels)){
        const widget=studio.panels[id];if(!widget||!studio.isAreaVisible(id)||studio.dock.contains(widget))continue;
        const p=placements[id]||{ref:'viewport',mode:'tab-after'},preferred=studio.panels[p.ref];
        const ref=next!=='compact'&&preferred&&studio.dock.contains(preferred)?preferred:studio.panels.viewport;
        studio.dock.addWidget(widget,{mode:next==='compact'?'tab-after':p.mode,ref});
      }
    }finally{restoring=false;}
    save();
  }
  const onResize=()=>{if(previewSnapshot)return;const next=layoutMode(window.innerWidth);if(next===mode)return;mode=next;apply(mode);studio.dock.fit();studio.dock.update();};
  studio.dock.layoutModified.connect(save);window.addEventListener('resize',onResize);
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(()=>studio.dock.update()):null;observer?.observe(studio.dock.node);
  apply(mode);
  function beginPreview(){
    if(previewSnapshot)return false;
    save();
    const inert=new Map(Object.entries(studio.panels).filter(([id])=>id!=='viewport').map(([,widget])=>[widget.node,widget.node.inert]));
    previewSnapshot={layout:studio.dock.saveLayout(),inert};
    for(const node of inert.keys())node.inert=true;
    // Promoting the live viewport by CSS leaves the underlying dock layout
    // intact; selecting it also makes preview work from a compact tab.
    studio.dock.activateWidget(studio.panels.viewport);
    studio.root.classList.add('is-preview');window.dispatchEvent(new Event('resize'));
    return true;
  }
  function endPreview(){
    if(!previewSnapshot)return false;
    const previous=previewSnapshot;studio.root.classList.remove('is-preview');
    for(const [node,value] of previous.inert)node.inert=value;
    restoring=true;
    try{
      const next=layoutMode(window.innerWidth);
      if(next!==mode){mode=next;previewSnapshot=null;apply(mode);}
      else studio.dock.restoreLayout(previous.layout);
    }finally{previewSnapshot=null;restoring=false;}
    save();studio.dock.fit();studio.dock.update();window.dispatchEvent(new Event('resize'));
    return true;
  }
  return {get mode(){return mode;},beginPreview,endPreview,
    reset(){for(const name of Object.keys(defaultLayouts))try{localStorage.removeItem(key(name));}catch{}studio.resetLayout();apply(mode,true);},
    dispose(){if(previewSnapshot)endPreview();save();observer?.disconnect();studio.dock.layoutModified.disconnect(save);window.removeEventListener('resize',onResize);}};
}

/** Build one owned studio instance; all scopes use channels rather than each other's DOM. */
export async function createStudioApp({mount='#app'}={}) {
  const registry=createPhysioRegistry();
  const session=createPhysioSession(),display=createDisplayState(),exchange=createScopeExchange({session,display});
  const availability=createScopeAvailability(registry.list().map(scope=>scope.id));
  let studio=null,layouts=null,viewportDispose=null,preview=null,offDependencies=()=>{},offAvailability=()=>{},offView=()=>{},offEnvironment=()=>{},fallbackFrame=null,destroyed=false;
  const active=[];
  // The input adapter only needs this small interface. Camera ownership stays
  // with the studio preview rather than being written onto the Physio session.
  const gameCamera={get active(){return !!preview?.cameraActive;},toggleFirstPerson:()=>preview?.toggleFirstPerson()};
  const inputEngine={pressKey:code=>session.pressKey(code),releaseKey:code=>session.releaseKey(code),clearKeys:()=>session.clearKeys(),
    jump:()=>session.jump(),toggleCrouch:()=>session.toggleCrouch(),toggleProne:()=>session.toggleProne(),gameCamera};
  const safely=fn=>{try{fn?.();}catch(error){console.warn('Physio cleanup:',error);}};
  const destroy=()=>{
    if(destroyed)return false;destroyed=true;
    if(fallbackFrame!=null)cancelAnimationFrame(fallbackFrame);fallbackFrame=null;
    safely(offEnvironment);safely(offView);safely(offAvailability);safely(offDependencies);
    for(const release of active.reverse())safely(release);
    safely(()=>exchange.dispose());safely(()=>display.dispose());safely(()=>session.dispose());safely(()=>layouts?.dispose());safely(()=>studio?.destroy());
    return true;
  };
  try{
    studio=await createStudio({id:STUDIO_ID,mount,title:'FWS PHYSIO',anchor:'viewport',toolsMenuLabel:'Панели',
      panels:panelsFor(registry),layout:defaultLayouts[layoutMode(window.innerWidth)],
      menus:[{label:'Вид',items:[{label:'Вернуть исходный вид',onClick:()=>exchange.channel('display').resetView()},
        {label:'Сбросить расположение панелей',onClick:()=>layouts?.reset()}]}]});
    const meta=document.createElement('div');meta.className='studio-meta';
    meta.innerHTML='<span class="studio-meta-dot"></span><span>ФИЗИЧЕСКАЯ СЦЕНА</span>';
    const startButton=document.createElement('button');startButton.type='button';startButton.className='preview-start';
    startButton.dataset.previewStart='';startButton.disabled=true;
    startButton.innerHTML='<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5 13 8l-9 5.5z"/></svg><span>Запустить</span>';
    studio.root.querySelector('.b-topbar').append(meta,startButton);
    mountScopeNodes(registry,document);layouts=installLayouts(studio);
    offDependencies=bindScopeDependencies(registry.list(),availability,document);
    const scopeContext={exchange,session,availability,studio,licenseNotices};
    for(const [id,activate] of [['display',activateDisplay],['physics',activatePhysics],['control',activateControl]]){
      const scope=registry.get(id),node=studio.root.querySelector(scope.selector);
      if(!node)throw new Error(`Не найден корень области ${id}`);
      const release=activate({...scopeContext,node,scope});if(typeof release!=='function')throw new Error(`Область ${id} не освободила ресурсы`);active.push(release);
    }
    const node=studio.root.querySelector(registry.get('viewport3d').selector);
    mountSharedGizmoHost(node.querySelector('[data-v3d-stage]'));
    node.querySelector('[data-camera-reset]').addEventListener('click',()=>exchange.channel('display').resetView());
    let previousTime=null;
    const environmentOptions={gridVisible:display.snapshot().gridVisible,preserveBackground:true};
    try {
      viewportDispose=activateViewport3DScope({node,viewport3d:{THREE,
        options:{scopes:registry.list().map(s=>s.id),apis:{physio:session,display},ignoreZeroSize:true,
          cameraOptions:{kind:'perspective',args:[35,1,.05,100]},rendererOptions:{antialias:true,alpha:true,powerPreference:'high-performance'},
          retryWithoutAntialias:true,maxPixelRatio:1.5,
          configure({renderer}){renderer.setClearColor(0x000000,0);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.04;}},
        plugins:[createPhysioScenePlugin({inputRoot:studio.root,inputEngine,
          isInputEnabled:()=>!!preview?.controlling&&availability.has('control'),isControlling:()=>!!preview?.controlling})],
        ui:{createCustomSelect,syncRangeFill},classes:viewportClasses,environmentOptions,
        navigationOptions:{isEnabled:()=>!preview?.cameraActive},
        modeOptions:{modes:[CHARACTER_MODE],onModeChange:id=>preview?.setMode(id)??true},
        onReady(viewport){environmentOptions.studioGrid=viewport.getPlugin('physio-scene')?.grid;viewport.canvas.setAttribute('aria-label','Физическая 3D-сцена. В редакторе: мышь — обзор или перетаскивание предметов. После запуска: WASD — движение, мышь — камера.');},
        orbitOptions:{target:new THREE.Vector3(0,.92,0),minDistance:2.4,maxDistance:15,isEnabled:()=>!preview?.cameraActive},
        loop(viewport,time){
          const dt=previousTime===null?0:Math.min(.05,Math.max(0,(time-previousTime)/1000));previousTime=time;
          const target=viewportDispose?.orbit?.target??new THREE.Vector3(0,.92,0);
          // Apply the camera input and its *visible* reticle state before the
          // same frame's physics/animation. The pose came from CineCam's last
          // render, as in Morphia, so boom obstruction and zoom hysteresis agree
          // with what the player actually sees.
          if(!preview?.syncControl()){
            const yaw=Math.atan2(viewport.camera.position.x-target.x,viewport.camera.position.z-target.z);
            session.setCameraView({yaw,reticleVisible:false,firstPerson:false});
          }
          const advanced=session.step(dt);viewport.getPlugin('physio-scene')?.sync(advanced);preview?.update(dt);viewport.render();
        },
      }});
      preview=createStudioPreview({studio,layouts,node,viewport:viewportDispose.viewport3d,orbit:viewportDispose.orbit,
        modes:viewportDispose.modes,session,availability,startButton});
      offAvailability=availability.onChange(({id,available})=>{
        if(!available&&['viewport3d','physics','control'].includes(id))preview?.stop({focus:false});
        viewportDispose.viewport3d.setScopeAvailable(id,available);preview?.reconcileAvailability();
      });
      let seen=display.snapshot().viewReset;
      offView=display.subscribe(state=>{
        if(state.viewReset!==seen){seen=state.viewReset;viewportDispose.orbit?.reset();}
        if(viewportDispose.environment?.gridWanted!==state.gridVisible)viewportDispose.environment?.setGrid(state.gridVisible);
      },{immediate:false});
      offEnvironment=viewportDispose.environment?.onChange(()=>{
        const wanted=viewportDispose.environment.gridWanted;if(display.snapshot().gridVisible!==wanted)display.setGridVisible(wanted);
      })??(()=>{});
      // Reverse cleanup: preview relinquishes camera and input before viewport.
      active.push(viewportDispose,()=>preview?.dispose());
    }catch(error){
      safely(offEnvironment);safely(offView);safely(offAvailability);
      offEnvironment=offView=offAvailability=()=>{};
      safely(()=>preview?.dispose());preview=null;safely(viewportDispose);viewportDispose=null;
      console.warn('3D-графика недоступна:',error);node.querySelector('[data-stage-error]').hidden=false;
      startButton.disabled=true;startButton.title='Для запуска необходима 3D-графика';
      const tick=time=>{const dt=previousTime===null?0:Math.min(.05,Math.max(0,(time-previousTime)/1000));previousTime=time;session.step(dt);fallbackFrame=requestAnimationFrame(tick);};
      fallbackFrame=requestAnimationFrame(tick);
    }
    studio.root.dataset.appReady='true';
    const api={studio,registry,exchange,availability,session,get viewport3d(){return viewportDispose?.viewport3d??null;},get modes(){return viewportDispose?.modes??null;},get preview(){return preview;},destroy};
    if(new URLSearchParams(location.search).has('debug')){window.__physioDebug=api;window.__physioBoot=createStudioApp;}
    return api;
  }catch(error){destroy();throw error;}
}
