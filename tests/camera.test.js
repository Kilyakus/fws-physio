// Camera API regressions adapted from Rephlexia Studio; exercised against the Physio public API.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CameraInputController,
  Camera,
  DEFAULT_CAMERA_CONFIG,
  CameraRig,
  applyCameraPose,
  buildCameraFirstPersonPose,
  resolveCameraConfig,
  updateCameraFov,
} from 'framework-preparatorio/camera';

function eventTarget() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, callback) { listeners.set(type, callback); },
    removeEventListener(type, callback) {
      if (listeners.get(type) === callback) listeners.delete(type);
    },
    dispatch(type, event = {}) { listeners.get(type)?.(event); },
  };
}


test('Camera: штатная конфигурация сохраняет параметры камеры проекта', () => {
  assert.equal(Object.isFrozen(DEFAULT_CAMERA_CONFIG), true);
  assert.equal(Object.isFrozen(DEFAULT_CAMERA_CONFIG.framing), true);
  assert.equal(DEFAULT_CAMERA_CONFIG.input.initialYawRad, Math.PI);
  assert.equal(DEFAULT_CAMERA_CONFIG.input.initialPitchRad, 0.24);
  assert.equal(DEFAULT_CAMERA_CONFIG.zoom.initialDistanceM, 3.1);
  assert.equal(DEFAULT_CAMERA_CONFIG.zoom.minDistanceM, 0.85);
  assert.equal(DEFAULT_CAMERA_CONFIG.zoom.maxDistanceM, 10.5);
  assert.equal(DEFAULT_CAMERA_CONFIG.framing.noReticleFocusHeightScale, 0.9);
  assert.equal(DEFAULT_CAMERA_CONFIG.framing.reticleHideDistanceM, undefined);
  assert.equal(DEFAULT_CAMERA_CONFIG.movement.reticleHideDistanceM, 2.85);
  const rig = new CameraRig();
  assert.equal(rig.appliedDistanceM, 3.1);
  assert.equal(rig.heightHoldDelaySec, 1.2);
  assert.equal(rig.fovSprintBoost, 4.5);
});

test('Camera: секционные и совместимые плоские настройки объединяются с defaults', () => {
  const config = resolveCameraConfig({
    input: { mouseSensitivityRadPerPixel: 0.004 },
    zoom: { initialDistanceM: 4.2 },
    framing: { noReticleFocusHeightScale: 0.75 },
    heightHoldDelaySec: 0.6,
    reticleHideDistanceM: 2.1,
  });
  assert.equal(config.input.mouseSensitivityRadPerPixel, 0.004);
  assert.equal(config.zoom.initialDistanceM, 4.2);
  assert.equal(config.framing.noReticleFocusHeightScale, 0.75);
  assert.equal(config.height.holdDelaySec, 0.6);
  assert.equal(config.movement.reticleHideDistanceM, 2.1);
  assert.equal(config.zoom.maxDistanceM, DEFAULT_CAMERA_CONFIG.zoom.maxDistanceM);
  assert.equal(config.framing.shoulderOffsetCloseM, DEFAULT_CAMERA_CONFIG.framing.shoulderOffsetCloseM);

  const rig = new CameraRig({ config });
  assert.equal(rig.appliedDistanceM, 4.2);
  assert.equal(rig.heightHoldDelaySec, 0.6);
  assert.equal(rig.noReticleFocusHeightScale, 0.75);
});

test('Camera: pose переводится в сцену через масштаб, origin и наземный адаптер', () => {
  const camera = {
    position: {
      x: 0, y: 0, z: 0,
      set(x, y, z) { this.x = x; this.y = y; this.z = z; },
    },
    lookAt(x, y, z) { this.target = { x, y, z }; },
  };
  const pose = {
    cam: { x: 1, y: 1.4, z: -2 },
    focus: { x: 0.5, y: 1.2, z: -1 },
  };
  assert.equal(applyCameraPose(camera, pose, {
    unitsPerMeter: 10,
    worldOrigin: { x: 100, y: 20, z: -50 },
    groundHeightAtMeters: () => 1.2,
    minGroundClearanceM: 0.32,
  }), true);
  assert.deepEqual(camera.position, { x: 110, y: 35.2, z: -70, set: camera.position.set });
  assert.deepEqual(camera.target, { x: 105, y: 32, z: -60 });

  const module = new Camera({ camera });
  assert.equal(module.applyPose({ cam: { x: NaN, y: 0, z: 0 }, focus: { x: 0, y: 0, z: 0 } }), false);
});

test('Camera: режим первого лица использует общие настройки направления, eye-offset и FOV', () => {
  const pose = buildCameraFirstPersonPose(
    { x: 1, y: 1.65, z: 3 },
    0,
    0,
    { groundYM: 0, sprint01: 1 }
  );
  assert.equal(pose.focusMode, 'first-person');
  assert.equal(pose.reticleVisible, true);
  assert.ok(Math.abs(pose.cam.z - 2.895) < 1e-9);
  assert.ok(Math.abs(pose.focus.z - 1) < 1e-9);
  assert.equal(pose.fovSprintBoost, 4.5);
  const rigidNosePose = buildCameraFirstPersonPose(
    { x: 0, y: 1.64, z: 0 },
    0,
    0,
    { eyeForwardM: 0.015 },
  );
  assert.ok(Math.abs(rigidNosePose.cam.z + 0.015) < 1e-9,
    'a rigid nose anchor can override the generic eye offset');

  const camera = {
    isPerspectiveCamera: true,
    fov: 42,
    updates: 0,
    updateProjectionMatrix() { this.updates++; },
  };
  assert.equal(updateCameraFov(camera, 1 / 60, pose, 42, 5.5), true);
  assert.ok(camera.fov > 42 && camera.fov < 46.5);
  assert.equal(camera.updates, 1);
});

test('camera input: автономный ввод использует настраиваемую чувствительность и зум', () => {
  const canvas = eventTarget();
  const windowTarget = eventTarget();
  const documentTarget = eventTarget();
  documentTarget.pointerLockElement = null;
  const state = { yawRad: 0, pitchRad: 0, distanceM: 3.1, firstPerson: false, pointerLocked: false };
  const input = new CameraInputController({
    canvas,
    windowTarget,
    documentTarget,
    state,
    config: {
      input: { mouseSensitivityRadPerPixel: 0.01, wheelZoomMetersPerPixel: 0.001 },
    },
  });

  documentTarget.pointerLockElement = canvas;
  documentTarget.dispatch('pointerlockchange');
  windowTarget.dispatch('mousemove', { movementX: 0, movementY: 0, buttons: 0 });
  windowTarget.dispatch('mousemove', { movementX: 10, movementY: 5, buttons: 0 });
  assert.ok(Math.abs(state.yawRad + 0.1) < 1e-9);
  assert.ok(Math.abs(state.pitchRad - 0.05) < 1e-9);

  let prevented = false;
  canvas.dispatch('wheel', { deltaY: 100, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.ok(Math.abs(state.distanceM - 3.2) < 1e-9);
  input.dispose();
  assert.equal(windowTarget.listeners.has('mousemove'), false);
  assert.equal(documentTarget.listeners.has('pointerlockchange'), false);
});

test('Physio exports the same camera from its dedicated and engine entrypoints', async () => {
  const camera = await import('framework-preparatorio/camera');
  const engine = await import('fws-physio/engine');
  assert.equal(camera.default, camera.Camera);
  assert.ok(!('Camera' in engine));
  assert.ok(!('CameraRig' in engine));
  assert.equal(typeof camera.applyCameraBodyHeight, 'function');
});

test('camera drag fallback starts only on canvas and stops on release or blur', () => {
  const canvas=eventTarget(),win=eventTarget(),doc=eventTarget();
  doc.pointerLockElement=null;
  const state={yawRad:0,pitchRad:0,distanceM:3.1,firstPerson:false,pointerLocked:false};
  const input=new CameraInputController({canvas,windowTarget:win,documentTarget:doc,state,
    config:{input:{mouseSensitivityRadPerPixel:.01}}});
  assert.equal(input.requestPointerLock(),false,'absence of pointer lock is reported');
  win.dispatch('mousemove',{buttons:1,movementX:10,movementY:0});assert.equal(state.yawRad,0);
  canvas.dispatch('mousedown',{button:0});
  win.dispatch('mousemove',{buttons:1,movementX:10,movementY:0});assert(Math.abs(state.yawRad+.1)<1e-9);
  win.dispatch('mouseup');win.dispatch('mousemove',{buttons:1,movementX:10,movementY:0});assert(Math.abs(state.yawRad+.1)<1e-9);
  canvas.dispatch('mousedown',{button:0});win.dispatch('blur');win.dispatch('mousemove',{buttons:1,movementX:10,movementY:0});assert(Math.abs(state.yawRad+.1)<1e-9);
  input.dispose();assert.equal(win.listeners.size,0);assert.equal(canvas.listeners.size,0);assert.equal(doc.listeners.size,0);
});

test('late successful pointer capture is released after camera input disposal', async () => {
  const canvas=eventTarget(),win=eventTarget(),doc=eventTarget();let resolve,exited=0;
  doc.pointerLockElement=null;doc.exitPointerLock=()=>{doc.pointerLockElement=null;exited++;};
  canvas.requestPointerLock=()=>new Promise(done=>{resolve=done;});
  const input=new CameraInputController({canvas,windowTarget:win,documentTarget:doc});
  assert.equal(input.requestPointerLock(),true);input.dispose();
  doc.pointerLockElement=canvas;resolve();await new Promise(done=>setTimeout(done,0));
  assert.equal(exited,1);assert.equal(doc.pointerLockElement,null);
});

test('live camera config updates the rig and its mouse input together', () => {
  const camera=new Camera();
  camera.setConfig({input:{mouseSensitivityRadPerPixel:.007},zoom:{maxDistanceM:8},height:{bodyHeightM:1.6}});
  assert.equal(camera.rig.bodyHeightM,1.6);
  assert.equal(camera.input.config.input.mouseSensitivityRadPerPixel,.007);
  assert.equal(camera.input.config.zoom.maxDistanceM,8);
  camera.dispose();
});
