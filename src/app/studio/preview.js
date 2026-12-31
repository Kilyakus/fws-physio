import {createCrosshair} from 'framework-preparatorio/crosshair';
import { Camera, applyCameraBodyHeight, resolveCameraConfig } from 'framework-preparatorio/camera';
import {clamp, wrapAngle} from '../engine/math/scalar.js';

/** Physio contributes the application mode; free view/orbit remain framework built-ins. */
export const CHARACTER_MODE=Object.freeze({id:'character',label:'Управление',
  description:'Управление персонажем и игровая камера.',tools:['orbit'],defaultTool:'orbit'});

const setText=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
const finitePoint=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z);

/** Prefer Physio's actual eye sockets; fall back to its live neck anchor, then
 * posture-scaled body height. */
export function resolvePhysioEyePoint({eye,neck,actor,config}={}) {
  const fp=config?.firstPerson||{};
  const baseY=Number.isFinite(actor?.position?.[1])?actor.position[1]:0;
  const expected=actor?.prone?(fp.eyeHeightProneM??.3):actor?.crouching?(fp.eyeHeightCrouchM??1.12):(fp.eyeHeightStandM??1.66);
  const minEyeRise=actor?.prone ? 0.12 : actor?.crouching ? 0.5 : 1.0;
  const maxEyeRise=actor?.prone ? 0.65 : actor?.crouching ? 1.5 : 2.0;
  if(finitePoint(eye)&&eye.y-baseY>=minEyeRise&&eye.y-baseY<=maxEyeRise)return {x:eye.x,y:eye.y,z:eye.z,source:'eyes'};
  if(finitePoint(neck))return {x:neck.x,y:neck.y+(fp.headBoneEyeOffsetM??.11),z:neck.z,source:'neck'};
  return {x:actor?.position?.[0]||0,y:baseY+expected,z:actor?.position?.[2]||0,source:'body-height'};
}

/**
 * Studio-specific adapter around Physio's Camera. The library owns the rig
 * and mouse input; this host owns the mannequin anchors, collision query,
 * editor view, preview UI, lifecycle and touch input. No second frame loop.
 */
export function createStudioPreview({studio,layouts,node,viewport,orbit,modes,session,availability,startButton}) {
  const {THREE,camera,canvas}=viewport,doc=canvas.ownerDocument,win=doc.defaultView;
  const abort=new AbortController(),{signal}=abort;
  const exit=node.querySelector('[data-preview-exit]');
  let hintText='ЛКМ — обзор или перетаскивание предметов · колёсико — масштаб';
  const crosshair=createCrosshair({element:node.querySelector('[data-preview-reticle]'),zIndex:8}),touch=node.querySelector('[data-preview-touch]');
  const touchButtons=[...touch.querySelectorAll('button')],raycaster=new THREE.Raycaster();
  let mode=modes.value.mode,previewing=false,disposed=false,cameraController=null,lastPose=null,editorView=null;
  let previousMode='view',wasPaused=false,sprint=0,touchPointer=null;
  const scene=()=>viewport.disposed?null:viewport.getPlugin('physio-scene');
  const available=()=>!disposed&&availability.has('viewport3d')&&availability.has('physics')&&availability.has('control')&&!!scene();
  const selectedPossessable=state=>!!state?.selected?.possessable;
  /** Gameplay preview needs a controlled, selected avatar. */
  function ensureControlledSelection(){
    const snap=session.snapshot();
    if(!snap.controlledId||!session.getEntries().some(e=>e.id===snap.controlledId))return session.setPlayerModel('capsule');
    if(!selectedPossessable(snap))session.select(snap.controlledId);
    return true;
  }
  const controlling=()=>previewing&&mode==='character'&&!!cameraController&&!disposed;
  const locked=()=>doc.pointerLockElement===canvas;
  function clearInput(){scene()?.clearInput();session.clearKeys();}
  function stopTouch(){
    if(touchPointer){try{if(canvas.hasPointerCapture?.(touchPointer.id))canvas.releasePointerCapture(touchPointer.id);}catch{}}
    touchPointer=null;
  }
  function syncUI(state=session.snapshot()){
    startButton.disabled=!available();
    startButton.title=startButton.disabled?'Для запуска необходимы 3D-сцена, физика и управление':'Запустить игровой просмотр';
    exit.hidden=!previewing;touch.hidden=!controlling();
    node.dataset.previewMode=previewing?mode:'editor';
    if(!previewing){hintText='ЛКМ — обзор или перетаскивание предметов · колёсико — масштаб';crosshair.setVisible(false);return;}
    const active=controlling(),capture=locked();
    setText(exit.querySelector('span'),capture?'Освободить курсор':'Вернуться в редактор');
    exit.setAttribute('aria-label',capture?'Освободить курсор: Escape':'Вернуться в редактор: Escape');
    if(!active){
      hintText='Просмотр сцены · выберите «Управление», чтобы вернуться к персонажу · Esc — редактор';
      crosshair.setVisible(false);
    }else if(!state.running){
      hintText='Симуляция на паузе · движение остановлено · Esc — курсор / редактор';
    }else{
      const coarse=win.matchMedia?.('(pointer: coarse)')?.matches;
      hintText=coarse
        ?'Кнопки — движение · проведите по экрану для обзора · «Вид» — камера'
        :capture
          ?'WASD — движение · Shift — бег · Пробел — прыжок · C / X — поза · V — камера · Esc — курсор'
          :'WASD — движение · мышь — камера · колесо — масштаб · Shift + ЛКМ — предмет · V — вид · Esc — редактор';
    }
    for(const button of touchButtons)button.disabled=!state.running;
    for(const [action,value] of [['crouch',state.actor.crouching],['prone',state.actor.prone]])
      touch.querySelector(`[data-preview-action="${action}"]`)?.setAttribute('aria-pressed',String(value));
    const cameraButton=touch.querySelector('[data-preview-action="camera"]');
    cameraButton?.setAttribute('aria-pressed',String(!!cameraController?.state.firstPerson));
  }
  function captureEditorView(){
    return {position:camera.position.clone(),quaternion:camera.quaternion.clone(),target:orbit.target.clone(),
      fov:camera.fov,near:camera.near,zoom:camera.zoom};
  }
  function restoreEditorView(){
    if(!editorView)return;
    orbit.target.copy(editorView.target);camera.position.copy(editorView.position);camera.quaternion.copy(editorView.quaternion);
    camera.fov=editorView.fov;camera.near=editorView.near;camera.zoom=editorView.zoom;camera.updateProjectionMatrix();
  }
  function startCamera(){
    if(cameraController||!previewing||mode!=='character')return false;
    const actor=session.snapshot().actor;
    // Keep the mannequin's feet in view at the default vertical FOV: the
    // close over-the-shoulder camera hid the very gait this preview shows.
    const config=resolveCameraConfig({zoom:{initialDistanceM:4.6},framing:{farOffsetUpM:0,zoomRiseFraction:0}});
    const reference=resolveCameraConfig(config);
    applyCameraBodyHeight(config,1.75,{reference});
    cameraController=new Camera({camera,canvas,config,windowTarget:win,documentTarget:doc,
      isEnabled:()=>controlling(),isMenuOpen:()=>!!scene()?.grabbing,
      onPointerLockChange:({nowLocked})=>{
        if(nowLocked&&!controlling())try{doc.exitPointerLock?.();}catch{}
        if(!disposed)syncUI();
      },
    });
    const yaw=wrapAngle(actor.rotationY+Math.PI);
    cameraController.reset(actor.position[0],actor.position[1],actor.position[2],cameraController.config.zoom.initialDistanceM,yaw,cameraController.config.input.initialPitchRad);
    sprint=0;lastPose=null;
    update(0);syncControl();return true;
  }
  /** The visible reticle and the mode come from the actual rendered pose,
   * including the rig's distance/obstruction hysteresis, not from zoom input. */
  function syncControl(){
    if(!controlling())return false;
    const reticleVisible=lastPose?.reticleVisible!==false;
    const aimOrigin=reticleVisible&&finitePoint(lastPose?.cam)?lastPose.cam:null;
    const aimPoint=reticleVisible&&finitePoint(lastPose?.focus)?lastPose.focus:null;
    // When the dot is visible, use the rendered Physio camera ray as the aim
    // source (not a guessed body-forward vector or just the orbit input yaw).
    const yaw=aimOrigin&&aimPoint&&Math.hypot(aimOrigin.x-aimPoint.x,aimOrigin.z-aimPoint.z)>1e-4
      ?Math.atan2(aimOrigin.x-aimPoint.x,aimOrigin.z-aimPoint.z):cameraController.state.yawRad;
    session.setCameraView({yaw,reticleVisible,firstPerson:cameraController.state.firstPerson,aimOrigin,aimPoint});
    return true;
  }
  function stopCamera(){
    stopTouch();scene()?.cancelGrab();scene()?.setFirstPerson(false);
    const old=cameraController;cameraController=null;lastPose=null;
    session.setCameraView({reticleVisible:false,firstPerson:false});
    old?.exitPointerLock();old?.dispose();
    restoreEditorView();crosshair.setVisible(false);
  }
  function setMode(next){
    if(next!=='view'&&next!=='character')return false;
    if(next==='character'&&(!available()||!selectedPossessable(session.snapshot())))return false;
    if(mode===next)return true;
    mode=next;scene()?.cancelGrab();clearInput();
    if(previewing){if(mode==='character')startCamera();else stopCamera();}
    syncUI();return true;
  }
  function resolveObstruction(fx,fy,fz,dx,dy,dz,wanted){
    const objects=scene()?.obstacles??[];if(!objects.length)return wanted;
    raycaster.set(new THREE.Vector3(fx,fy,fz),new THREE.Vector3(dx,dy,dz).normalize());raycaster.far=wanted;
    const hit=raycaster.intersectObjects(objects,false)[0];
    return hit?Math.max(cameraController.config.obstruction.minBoomDistanceM,hit.distance-cameraController.config.obstruction.hitInsetM):wanted;
  }
  function update(dt){
    if(!controlling())return;
    const actor=session.snapshot().actor,anchors=scene()?.cameraAnchors()??{};
    const keys=session.controller.keys,target=(keys.has('ShiftLeft')||keys.has('ShiftRight'))&&actor.speed>.08?1:0;
    const safe=Number.isFinite(dt)?Math.max(0,dt):0;
    sprint+=(target-sprint)*(1-Math.exp(-cameraController.config.movement.sprintBlendFollowLambda*safe));
    const inputs={xM:actor.position[0],zM:actor.position[2],groundYM:actor.position[1],facingYaw:actor.rotationY,
      crouch01:actor.crouching?1:0,prone01:actor.prone?1:0,velXM:actor.velocity[0],velZM:actor.velocity[2],
      verticalVelM:actor.velocity[1],sprint01:sprint,resolveObstructionM:resolveObstruction};
    if(anchors.neck){inputs.neckXM=anchors.neck.x;inputs.neckYM=anchors.neck.y;inputs.neckZM=anchors.neck.z;}
    let pose;
    if(cameraController.state.firstPerson){
      const eye=resolvePhysioEyePoint({eye:anchors.eye,neck:anchors.neck,actor,config:cameraController.config});
      const forward=cameraController.config.firstPerson.noseForwardM,yaw=cameraController.state.yawRad;
      const eyePoint={x:eye.x-Math.sin(yaw)*forward,y:eye.y+cameraController.config.firstPerson.noseVerticalOffsetM,z:eye.z-Math.cos(yaw)*forward};
      pose=cameraController.firstPersonPose(eyePoint,{groundYM:inputs.groundYM,sprint01:sprint,eyeForwardM:0});
      cameraController.applyPose(pose);
    }else{
      pose=cameraController.updateThirdPerson(safe,inputs);
      cameraController.applyPose(pose,{groundHeightAtMeters:()=>0,minGroundClearanceM:cameraController.config.projection.minGroundClearanceM});
    }
    // The gameplay view uses Physio Camera's own FOV baseline, not the
    // arbitrary editor viewport lens. The editor lens is restored on exit.
    cameraController.updateFov(safe,pose,cameraController.config.projection.baseFovDeg);lastPose=pose;crosshair.update(pose);
  }
  function toggleFirstPerson(){
    if(!controlling())return false;
    const enabled=cameraController.toggleFirstPerson();
    if(enabled){scene()?.setFirstPerson(true);camera.near=.025;}
    else {scene()?.setFirstPerson(false);camera.near=editorView?.near??.05;}
    camera.updateProjectionMatrix();update(0);syncControl();syncUI();return enabled;
  }
  function start({preferPointerLock=true}={}){
    if(previewing||!available())return false;
    previousMode=modes.value.mode;wasPaused=!session.running;editorView=captureEditorView();
    scene()?.cancelGrab();clearInput();previewing=true;
    try{
      scene()?.setGameplay(true);layouts.beginPreview();
      // Gameplay preview needs a controlled, selected avatar: resurrect the
      // player form if none, or select the current controlled entity.
      ensureControlledSelection();
      if(wasPaused)session.setRunning(true);
      if(!modes.setMode('character',{force:true}))throw new Error('Режим управления недоступен');
      // setMode(force) calls the host even if character was already selected.
      mode='character';if(!cameraController)startCamera();
      canvas.focus({preventScroll:true});syncUI();
      // Call within the initiating mouse click; sandbox restrictions fall back
      // to drag. Touch input needs absolute coordinates, so never lock for a
      // touch launch (a mouse on a hybrid device can still click the canvas).
      if(preferPointerLock)cameraController?.requestPointerLock();
      return true;
    }catch(error){
      console.warn('Не удалось запустить игровой просмотр:',error);
      stop({focus:false});return false;
    }
  }
  function stop({focus=true}={}){
    if(!previewing)return false;
    previewing=false;clearInput();stopCamera();scene()?.setGameplay(false);
    modes.setMode(previousMode,{force:true});mode=modes.value.mode;
    layouts.endPreview();
    if(wasPaused&&session.running)session.setRunning(false);
    wasPaused=false;editorView=null;syncUI();
    if(focus&&!disposed)startButton.focus({preventScroll:true});
    return true;
  }
  function reconcileAvailability(){
    // «Управление» is available only with a selected possessable entity;
    // without selection the framework falls back to «Просмотр» itself.
    const enabled=available()&&selectedPossessable(session.snapshot());
    if(!enabled&&previewing)stop({focus:false});
    modes.setAvailable('character',enabled);
    syncUI();
  }
  startButton.addEventListener('click',event=>start({preferPointerLock:
    event.pointerType!=='touch'&&!win.matchMedia?.('(pointer: coarse)')?.matches}),{signal});
  exit.addEventListener('click',()=>{if(locked())cameraController?.exitPointerLock();else stop();},{signal});
  doc.addEventListener('keydown',event=>{
    if(event.defaultPrevented||!previewing||event.key!=='Escape')return;
    if(locked()){cameraController?.exitPointerLock();event.preventDefault();return;}
    event.preventDefault();stop();
  },{signal});
  for(const button of touch.querySelectorAll('[data-preview-action]'))button.addEventListener('click',event=>{
    if(!controlling()||!session.running)return;
    const action=button.dataset.previewAction;
    if(action==='camera')toggleFirstPerson();
    else if(action==='crouch')session.toggleCrouch();
    else if(action==='prone')session.toggleProne();
    else if(action==='jump')session.jump();
    if(event.detail>0)button.blur();syncUI();
  },{signal});
  // Camera handles mouse/pointer lock. A single touch on the canvas rotates
  // with the same sensitivity and pitch clamps when a touch device is used.
  canvas.addEventListener('pointerdown',event=>{
    if(event.pointerType!=='touch'||!controlling()||touchPointer||scene()?.grabbing)return;
    touchPointer={id:event.pointerId,x:event.clientX,y:event.clientY};
    try{canvas.setPointerCapture(event.pointerId);}catch{}event.preventDefault();
  },{signal});
  canvas.addEventListener('pointermove',event=>{
    if(!touchPointer||touchPointer.id!==event.pointerId||!controlling())return;
    const input=cameraController.config.input,dx=clamp(event.clientX-touchPointer.x,-input.maxMouseDeltaPx,input.maxMouseDeltaPx);
    const dy=clamp(event.clientY-touchPointer.y,-input.maxMouseDeltaPx,input.maxMouseDeltaPx);
    touchPointer.x=event.clientX;touchPointer.y=event.clientY;
    cameraController.state.yawRad=wrapAngle(cameraController.state.yawRad-dx*input.mouseSensitivityRadPerPixel);
    const lo=cameraController.state.firstPerson?input.firstPersonPitchMinRad:input.thirdPersonPitchMinRad;
    const hi=cameraController.state.firstPerson?input.firstPersonPitchMaxRad:input.thirdPersonPitchMaxRad;
    cameraController.state.pitchRad=clamp(cameraController.state.pitchRad+dy*(input.verticalSensitivityRadPerPixel||input.mouseSensitivityRadPerPixel),lo,hi);
    event.preventDefault();
  },{signal});
  for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,event=>{
    if(touchPointer?.id===event.pointerId)touchPointer=null;
  },{signal});
  const offSession=session.subscribe(state=>{
    if(!state.running)clearInput();
    syncUI(state);
    // During gameplay keep avatar+selection alive (deleting the selected
    // entity mid-preview hands control to the heir instead of stranding
    // the camera); in the editor, availability simply follows selection.
    if(previewing)ensureControlledSelection();
    reconcileAvailability();
  },{immediate:false});
  syncUI();reconcileAvailability();
  return Object.freeze({start,stop,setMode,update,syncControl,toggleFirstPerson,reconcileAvailability,
    get hint(){return hintText;},get active(){return previewing;},get controlling(){return controlling();},get cameraActive(){return controlling();},
    get cameraController(){return cameraController;},get lastPose(){return lastPose;},get mode(){return mode;},
    dispose(){if(disposed)return false;if(previewing)stop({focus:false});disposed=true;crosshair.dispose();abort.abort();offSession();stopTouch();return true;}});
}
