import {mountSharedGizmoHost,viewportClasses} from '../shared/viewport3d-shell.js';
import * as THREE from 'three';
import {createStudio,resolveConfig,serializeConfig,createCustomSelect,syncRangeFill} from 'uix-preparatorio';
import {mountScopeNodes,createScopeAvailability,bindScopeDependencies,activateViewport3DScope} from 'framework-preparatorio';
import {createPhysioSession} from '../../api/engine.js';
import {createScopeExchange,createDisplayState,mountPhysioObjectSelector,collectObjectStructure,renderObjectStructure,makePhysioObjectPortraits} from '../../api/studio.js';
import * as evolviaHair from 'fws-evolvia/engine';
import {createPhysioRegistry,defaultLayouts,layoutMode,placements} from './registry.js';
import {activateControl,activatePhysics,activateHair} from './scopes.js';
import {discoverViewportEnvironments} from 'framework-preparatorio/scopes/viewport3d';
const worldEnvironments=discoverViewportEnvironments({manifests:import.meta.glob('../plugins/worlds/*/manifest.json',{eager:true,import:'default'}),entries:import.meta.glob('../plugins/worlds/*/world.js')});
import {createPhysioMapAdapter} from '../plugins/worlds/physio-adapter.js';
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
  const key=name=>`${STUDIO_ID}.panels.${name}.v2`;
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
  const session=createPhysioSession({initialProps:[]}),display=createDisplayState();
  const hairState=evolviaHair.createHairState(evolviaHair,{saved:{},preset:'bob',enabled:true,color:'#49382c'});
  const exchange=createScopeExchange({session,display,hair:hairState});
  const availability=createScopeAvailability(registry.list().map(scope=>scope.id));
  let studio=null,layouts=null,viewportDispose=null,preview=null,offDependencies=()=>{},offAvailability=()=>{},offView=()=>{},offEnvironment=()=>{},fallbackFrame=null,destroyed=false;
  const active=[];
  let licenseDialog=null;
  function showLicenses(){if(!licenseDialog){licenseDialog=document.createElement('dialog');licenseDialog.className='license-dialog';const head=document.createElement('div');head.className='license-dialog-head';const title=document.createElement('strong');title.textContent='Лицензии и ограничения';const close=document.createElement('button');close.type='button';close.textContent='Закрыть';close.onclick=()=>licenseDialog.close();head.append(title,close);const pre=document.createElement('pre');pre.textContent=licenseNotices;licenseDialog.append(head,pre);document.body.append(licenseDialog);}licenseDialog.showModal();}
  // The input adapter only needs this small interface. Camera ownership stays
  // with the studio preview rather than being written onto the Physio session.
  const gameCamera={get active(){return !!preview?.cameraActive;},toggleFirstPerson:()=>preview?.toggleFirstPerson()};
  const inputEngine={pressKey:code=>session.pressKey(code),releaseKey:code=>session.releaseKey(code),clearKeys:()=>session.clearKeys(),
    jump:()=>session.jump(),toggleCrouch:()=>session.toggleCrouch(),toggleProne:()=>session.toggleProne(),gameCamera};
  const safely=fn=>{try{fn?.();}catch(error){console.warn('Physio cleanup:',error);}};
  const destroy=()=>{
    if(destroyed)return false;destroyed=true;licenseDialog?.remove();licenseDialog=null;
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
        {label:'Сбросить расположение панелей',onClick:()=>layouts?.reset()}]},{label:'Справка',items:[{label:'Лицензии и ограничения',onClick:showLicenses}]}]});
    const meta=document.createElement('div');meta.className='studio-meta';
    meta.innerHTML='<span class="studio-meta-dot"></span><span>ФИЗИЧЕСКАЯ СЦЕНА</span>';
    const startButton=document.createElement('button');startButton.type='button';startButton.className='preview-start';
    startButton.dataset.previewStart='';startButton.disabled=true;
    startButton.innerHTML='<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5 13 8l-9 5.5z"/></svg><span>Запустить</span>';
    studio.root.querySelector('.b-topbar').append(meta,startButton);
    mountScopeNodes(registry,document);layouts=installLayouts(studio);
    offDependencies=bindScopeDependencies(registry.list(),availability,document);
    const scopeContext={exchange,session,availability,studio,licenseNotices};
    for(const [id,activate] of [['physics',activatePhysics],['control',activateControl],['hair',activateHair]]){
      const scope=registry.get(id),node=studio.root.querySelector(scope.selector);
      if(!node)throw new Error(`Не найден корень области ${id}`);
      const release=activate({...scopeContext,node,scope});if(typeof release!=='function')throw new Error(`Область ${id} не освободила ресурсы`);active.push(release);
    }
    const node=studio.root.querySelector(registry.get('viewport3d').selector);
    mountSharedGizmoHost(node.querySelector('[data-v3d-stage]'));
    // Reset is an action, not a HUD decoration: keep it in the viewport header.
    const reset=document.createElement('button');reset.type='button';reset.className='b-header-btn';reset.dataset.cameraReset='';reset.innerHTML='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3v3h3M2.7 6a5.5 5.5 0 1 1 .8 6"/></svg>';reset.title=reset.ariaLabel='Вернуть исходный вид';
    reset.addEventListener('click',()=>exchange.channel('display').resetView());node.querySelector('.v3d-navigation').append(reset);
    const objectNode=document.createElement('div'),structureNode=studio.root.querySelector('.ai-structure');objectNode.dataset.objectSelect='';node.querySelector('[data-v3d-object-host]').append(objectNode);
    let portraits={};
    const source={list:()=>[{id:'capsule',label:'Манекен',description:'HUMAN · Капсульный персонаж',portrait:portraits.capsule},{id:'box',label:'Куб',description:'PROP · физическое тело',portrait:portraits.box},{id:'sphere',label:'Сфера',description:'PROP · физическое тело',portrait:portraits.sphere}],current:()=>session.snapshot().playerModel,select:id=>session.setPlayerModel(id)};
    const objectPanel=mountPhysioObjectSelector({node:node.querySelector('[data-v3d-object-host]'),modelSource:source,createSelect:createCustomSelect});
    const tree=structureNode.querySelector('[data-structure-tree]'),search=structureNode.querySelector('[data-structure-search]'),stats=structureNode.querySelector('[data-structure-stats]'),open=new Set(['model','skeleton','geometry','materials']);
    const subtitle=studio.panels.structure.node.querySelector('.b-header-hint');subtitle.closest('.b-header')?.classList.add('prep-structure-header');subtitle.replaceChildren(search.closest('.structure-search'));
    const controller=new AbortController();let lastKey='',lastStructureRoot=null;
    const renderStructure=()=>{
      const snapshot=session.snapshot(),plugin=viewportDispose?.viewport3d?.getPlugin('physio-scene'),root=plugin?.controlledObject;
      lastStructureRoot=root??null;
      if(!root){tree.textContent='Ожидание объекта…';stats.textContent='';return}
      const data=collectObjectStructure(root),boneSet=new Set(data.bones),map=new Map(data.bones.map(b=>[b,{id:`bone:${b.uuid}`,label:b.name||'Кость',children:[]}])),bones=[];
      for(const b of data.bones){let parent=b.parent;while(parent&&!boneSet.has(parent))parent=parent.parent;if(parent)map.get(parent).children.push(map.get(b));else bones.push(map.get(b))}
      stats.textContent=`Костей: ${data.bones.length} · сеток: ${data.meshes.length} · материалов: ${data.materials.length}`;
      const nodes=[{id:'model',label:source.list().find(item=>item.id===snapshot.playerModel)?.label??'Объект',visible:root.visible,action:()=>{root.visible=!root.visible},children:[{id:'skeleton',label:'Скелет',detail:String(data.bones.length),children:bones},{id:'geometry',label:'Геометрия',detail:String(data.meshes.length),children:data.meshes.map(m=>({id:`mesh:${m.uuid}`,label:m.name||'Сетка',detail:m.type,visible:m.visible,action:()=>{m.visible=!m.visible}}))},{id:'materials',label:'Материалы',detail:String(data.materials.length),children:data.materials.map(({material:m})=>({id:`material:${m.uuid}`,label:m.name||'Материал',detail:m.type}))}]}];
      renderObjectStructure({tree,nodes,query:search.value,open,refresh:renderStructure});
    };
    search.addEventListener('input',renderStructure,{signal:controller.signal});
    const offObject=session.subscribe(snapshot=>{const key=snapshot.playerModel;if(key!==lastKey){lastKey=key;objectPanel.refresh();renderStructure()}},{immediate:false});
    active.push(()=>{controller.abort();offObject();objectPanel.dispose()});
    let previousTime=null;
    const environmentOptions={studioColors:{background:0x323326,pedestal:0x66654c,grid:{major:0xd4d2b8,minor:0x959780}},getGridFocus:()=>session.snapshot().actor.position,gridVisible:display.snapshot().gridVisible,environments:worldEnvironments,createContext:createPhysioMapAdapter(session),afterMount:ctx=>ctx.commitPhysics?.()};
    try {
      viewportDispose=activateViewport3DScope({node,viewport3d:{THREE,
        options:{scopes:registry.list().map(s=>s.id),apis:{physio:session,display,hair:hairState},ignoreZeroSize:true,
          cameraOptions:{kind:'perspective',args:[35,1,.05,100]},rendererOptions:{antialias:true,alpha:true,powerPreference:'high-performance'},
          retryWithoutAntialias:true,maxPixelRatio:1.5,
          configure({renderer}){renderer.setClearColor(0x000000,0);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.04;}},
        plugins:[createPhysioScenePlugin({inputRoot:studio.root,inputEngine,
          isInputEnabled:()=>!!preview?.controlling&&availability.has('control'),isControlling:()=>!!preview?.controlling})],
        ui:{createCustomSelect,syncRangeFill},classes:viewportClasses,shadingOptions:{getObject:()=>viewportDispose?.viewport3d?.getPlugin('physio-scene')?.controlledObject},environmentOptions,
        status:{layers:[{items:[
          {id:'physio-mode',row:0,side:'left',order:10,text:()=>preview?.active?'Игровой просмотр':'Редактор'},
          {id:'physio-state',row:0,side:'left',order:20,text:()=>session.running?'Физика: работает':'Физика: пауза'},
          {id:'physio-focus',row:0,side:'left',order:30,text:()=>`Объект: ${source.list().find(item=>item.id===session.snapshot().playerModel)?.label??'—'}`},
          {id:'physio-help',row:1,side:'left',text:()=>preview?.hint ?? 'ЛКМ — обзор или перетаскивание предметов · колёсико — масштаб'},
        ]}]},
        navigationOptions:{isEnabled:()=>!preview?.cameraActive},
        modeOptions:{modes:[CHARACTER_MODE],onModeChange:id=>preview?.setMode(id)??true},
        onReady(viewport){viewport.canvas.setAttribute('aria-label','Физическая 3D-сцена. В редакторе: мышь — обзор или перетаскивание предметов. После запуска: WASD — движение, мышь — камера.');},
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
          viewportDispose?.environment?.update(dt);const advanced=session.step(dt),scenePlugin=viewport.getPlugin('physio-scene');scenePlugin?.sync(advanced);const structureRoot=scenePlugin?.controlledObject;if(structureRoot&&structureRoot!==lastStructureRoot)renderStructure();preview?.update(dt);viewport.render();
        },
      }});
      const viewDisplay=viewportDispose.display;
      const removeViewControls=[viewDisplay.register({id:'object',label:'Объект',order:30,get:()=>display.snapshot().characterVisible,set:v=>display.setCharacterVisible(v)}),viewDisplay.register({id:'collider',label:'Коллайдер',order:40,get:()=>display.snapshot().colliderVisible,set:v=>display.setColliderVisible(v)})];
      const offDisplayRefresh=display.subscribe(()=>viewDisplay.refresh(),{immediate:false});active.push(()=>{offDisplayRefresh();for(const remove of removeViewControls)remove()});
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
    try{const plugin=viewportDispose?.viewport3d?.getPlugin('physio-scene');if(plugin){portraits=makePhysioObjectPortraits({renderer:viewportDispose.viewport3d.renderer,body:{group:plugin.mannequin},propColors:{box:0xa6a48c,sphere:0xc1b994}});objectPanel.refresh();}}catch(error){console.warn('Превью объектов недоступно:',error);}
    renderStructure();
    studio.root.dataset.appReady='true';
    const api={studio,registry,exchange,availability,session,get viewport3d(){return viewportDispose?.viewport3d??null;},get modes(){return viewportDispose?.modes??null;},get environment(){return viewportDispose?.environment??null;},get preview(){return preview;},destroy};
    if(new URLSearchParams(location.search).has('debug')){window.__physioDebug=api;window.__physioBoot=createStudioApp;}
    return api;
  }catch(error){destroy();throw error;}
}
