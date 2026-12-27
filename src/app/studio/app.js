import {mountSharedGizmoHost,viewportClasses} from './viewport3d-shell.js';
import * as THREE from 'three';
import {createStudio,createCustomSelect,syncRangeFill} from 'uix-preparatorio';
import {mountScopeNodes,createScopeAvailability,bindScopeDependencies,activateViewport3DScope} from 'framework-preparatorio';
import {createPhysioSession} from '../../../api/engine.js';
import {createScopeExchange,createDisplayState,mountPhysioObjectSelector,makePhysioObjectPortraits} from '../../../api/studio.js';
import {createPhysioRegistry,defaultLayouts,layoutMode,placements} from './registry.js';
import {activateControl,activateObjects,activatePhysics} from './scopes.js';
import {discoverViewportEnvironments} from 'framework-preparatorio/scopes/viewport3d';
const worldEnvironments=discoverViewportEnvironments({manifests:import.meta.glob('../../plugins/worlds/*/manifest.json',{eager:true,import:'default'}),entries:import.meta.glob('../../plugins/worlds/*/world.js')});
import {createPhysioMapAdapter} from '../../plugins/worlds/physio-adapter.js';
import {createPhysioScenePlugin} from '../../plugins/viewport3d/scene.js';
import {CHARACTER_MODE,createStudioPreview} from './preview.js';
import {installLayouts} from './layouts.js';
import {createLicenseDialog} from './license-dialog.js';
import {mountStructurePanel} from './structure-panel.js';

const STUDIO_ID='fws-physio';
function panelsFor(registry){return registry.list().map(scope=>({
  id:scope.areaId,title:scope.label,hint:scope.hint,iconPath:scope.iconPath,hideable:scope.hideable,
  className:`physio-area physio-area-${scope.areaId}`,...(placements[scope.id]??{}),
  render(body){const slot=document.createElement('div');slot.dataset.scopeSlot=scope.id;body.append(slot);},
}));}

/** Build one owned studio instance; all scopes use channels rather than each other's DOM. */
export async function createStudioApp({mount='#app'}={}) {
  const registry=createPhysioRegistry();
  const session=createPhysioSession({initialProps:[]}),display=createDisplayState();
  const exchange=createScopeExchange({session,display});
  const availability=createScopeAvailability(registry.list().map(scope=>scope.id));
  let studio=null,layouts=null,viewportDispose=null,preview=null,offDependencies=()=>{},offAvailability=()=>{},offView=()=>{},offEnvironment=()=>{},fallbackFrame=null,destroyed=false;
  const active=[];
  const licenses=createLicenseDialog();
  // The input adapter only needs this small interface. Camera ownership stays
  // with the studio preview rather than being written onto the Physio session.
  const gameCamera={get active(){return !!preview?.cameraActive;},toggleFirstPerson:()=>preview?.toggleFirstPerson()};
  const inputEngine={pressKey:code=>session.pressKey(code),releaseKey:code=>session.releaseKey(code),clearKeys:()=>session.clearKeys(),
    jump:()=>session.jump(),toggleCrouch:()=>session.toggleCrouch(),toggleProne:()=>session.toggleProne(),gameCamera};
  const safely=fn=>{try{fn?.();}catch(error){console.warn('Physio cleanup:',error);}};
  const destroy=()=>{
    if(destroyed)return false;destroyed=true;licenses.dispose();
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
        {label:'Сбросить расположение панелей',onClick:()=>layouts?.reset()}]},{label:'Справка',items:[{label:'Лицензии и ограничения',onClick:()=>licenses.show()}]}]});
    const meta=document.createElement('div');meta.className='studio-meta';
    meta.innerHTML='<span class="studio-meta-dot"></span><span>ФИЗИЧЕСКАЯ СЦЕНА</span>';
    const startButton=document.createElement('button');startButton.type='button';startButton.className='preview-start';
    startButton.dataset.previewStart='';startButton.disabled=true;
    startButton.innerHTML='<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5 13 8l-9 5.5z"/></svg><span>Запустить</span>';
    studio.root.querySelector('.b-topbar').append(meta,startButton);
    mountScopeNodes(registry,document);layouts=installLayouts(studio,{namespace:STUDIO_ID});
    offDependencies=bindScopeDependencies(registry.list(),availability,document);
    const scopeContext={exchange,session,availability,studio};
    for(const [id,activate] of [['physics',activatePhysics],['objects',activateObjects],['control',activateControl]]){
      const scope=registry.get(id),node=studio.root.querySelector(scope.selector);
      if(!node)throw new Error(`Не найден корень области ${id}`);
      const release=activate({...scopeContext,node,scope});if(typeof release!=='function')throw new Error(`Область ${id} не освободила ресурсы`);active.push(release);
    }
    const node=studio.root.querySelector(registry.get('viewport3d').selector);
    mountSharedGizmoHost(node.querySelector('[data-v3d-stage]'));
    // Сброс вида и автовращение — встроенная навигация framework 1.5
    // ([data-v3d-reset-view] / [data-v3d-auto-rotate] в шаблоне viewport3d);
    // своя кнопка дублировала бы её, поэтому здесь не создаётся.
    const objectNode=document.createElement('div'),structureNode=studio.root.querySelector('.ai-structure');objectNode.dataset.objectSelect='';node.querySelector('[data-v3d-object-host]').append(objectNode);
    let portraits={};
    const source={list:()=>[{id:'capsule',label:'Манекен',description:'HUMAN · Капсульный персонаж',portrait:portraits.capsule},{id:'box',label:'Куб',description:'DYNAMIC · физическое тело',portrait:portraits.box},{id:'sphere',label:'Сфера',description:'DYNAMIC · физическое тело',portrait:portraits.sphere}],current:()=>{const kind=session.snapshot().controlledKind;return kind==='sphere'?'sphere':kind==='box'?'box':'capsule';},select:id=>session.setPlayerModel(id)};
    const objectPanel=mountPhysioObjectSelector({node:node.querySelector('[data-v3d-object-host]'),modelSource:source,createSelect:createCustomSelect});
    const structure=mountStructurePanel({panelNode:studio.panels.structure.node,structureNode,session,
      getRoot:()=>viewportDispose?.viewport3d?.getPlugin('physio-scene')?.controlledObject??null,
      labelFor:snapshot=>snapshot.controlledLabel??source.list().find(item=>item.id===snapshot.playerModel)?.label??'Объект'});
    let lastKey='';
    const offObject=session.subscribe(snapshot=>{const key=snapshot.controlledId+'|'+snapshot.playerModel;if(key!==lastKey){lastKey=key;objectPanel.refresh();structure.render()}},{immediate:false});
    active.push(()=>{offObject();structure.dispose();objectPanel.dispose()});
    let previousTime=null;
    const environmentOptions={studioColors:{background:0x323326,pedestal:0x66654c,grid:{major:0xd4d2b8,minor:0x959780}},getGridFocus:()=>session.snapshot().actor.position,gridVisible:display.snapshot().gridVisible,environments:worldEnvironments,createContext:createPhysioMapAdapter(session),afterMount:ctx=>ctx.commitPhysics?.()};
    try {
      viewportDispose=activateViewport3DScope({node,viewport3d:{THREE,
        options:{scopes:registry.list().map(s=>s.id),apis:{physio:session,display},ignoreZeroSize:true,
          cameraOptions:{kind:'perspective',args:[35,1,.05,100]},rendererOptions:{antialias:true,alpha:true,powerPreference:'high-performance'},
          retryWithoutAntialias:true,maxPixelRatio:1.5,
          configure({renderer}){renderer.setClearColor(0x000000,0);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.04;}},
        plugins:[createPhysioScenePlugin({inputRoot:studio.root,inputEngine,
          isInputEnabled:()=>availability.has('control')&&((!!preview?.controlling)||(!preview?.active&&session.running)),isControlling:()=>!!preview?.controlling})],
        ui:{createCustomSelect,syncRangeFill},classes:viewportClasses,shadingOptions:{getObject:()=>viewportDispose?.viewport3d?.getPlugin('physio-scene')?.controlledObject},environmentOptions,
        status:{layers:[{items:[
          {id:'physio-mode',row:0,side:'left',order:10,text:()=>preview?.active?'Игровой просмотр':'Редактор'},
          {id:'physio-state',row:0,side:'left',order:20,text:()=>session.running?'Физика: работает':'Физика: пауза'},
          {id:'physio-focus',row:0,side:'left',order:30,text:()=>`Объект: ${session.snapshot().controlledLabel??'—'}`},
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
          // render, so boom obstruction and zoom hysteresis agree
          // with what the player actually sees.
          if(!preview?.syncControl()){
            const yaw=Math.atan2(viewport.camera.position.x-target.x,viewport.camera.position.z-target.z);
            session.setCameraView({yaw,reticleVisible:false,firstPerson:false});
          }
          viewportDispose?.environment?.update(dt);const advanced=session.step(dt),scenePlugin=viewport.getPlugin('physio-scene');scenePlugin?.sync(advanced);const structureRoot=scenePlugin?.controlledObject;if(structureRoot&&structureRoot!==structure.currentRoot())structure.render();preview?.update(dt);viewport.render();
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
        if(state.viewReset!==seen){seen=state.viewReset;const orbit=viewportDispose.orbit;if(orbit&&'autoRotate' in orbit)orbit.autoRotate=false;orbit?.reset();}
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
    structure.render();
    studio.root.dataset.appReady='true';
    const api={studio,registry,exchange,availability,session,get viewport3d(){return viewportDispose?.viewport3d??null;},get modes(){return viewportDispose?.modes??null;},get environment(){return viewportDispose?.environment??null;},get preview(){return preview;},destroy};
    if(new URLSearchParams(location.search).has('debug')){window.__physioDebug=api;window.__physioBoot=createStudioApp;}
    return api;
  }catch(error){destroy();throw error;}
}
