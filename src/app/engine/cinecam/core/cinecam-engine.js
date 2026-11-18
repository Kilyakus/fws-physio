import { CineCamInputController } from '../input/cinecam-input.js';
import { resolveCineCamConfig } from '../config/cinecam-config.js';
import { CineCamRig } from '../rig/cinecam-rig.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function clamp01(value) {
  return clamp(value, 0, 1);
}

/**
 * Собирает универсальную позу первого лица из уже найденной позиции глаз.
 * Источник `eyePosition` остаётся за проектом: это может быть кость, сокет,
 * физическое тело или обычная позиция персонажа.
 */
export function buildCineCamFirstPersonPose(eyePosition, yawRad, pitchRad, options = {}) {
  const config = resolveCineCamConfig(options.config || {});
  const cp = Math.cos(pitchRad);
  const sp = Math.sin(pitchRad);
  const viewX = -Math.sin(yawRad) * cp;
  const viewY = -sp;
  const viewZ = -Math.cos(yawRad) * cp;
  const fp = config.firstPerson;
  const eyeForwardM = Number.isFinite(options.eyeForwardM) ? options.eyeForwardM : fp.eyeForwardM;
  const sprint01 = clamp01(options.sprint01 || 0);

  return {
    cam: {
      x: eyePosition.x + viewX * eyeForwardM,
      y: eyePosition.y + viewY * eyeForwardM,
      z: eyePosition.z + viewZ * eyeForwardM,
    },
    focus: {
      x: eyePosition.x + viewX * fp.lookDistanceM,
      y: eyePosition.y + viewY * fp.lookDistanceM,
      z: eyePosition.z + viewZ * fp.lookDistanceM,
    },
    distanceM: 0,
    closeT: 0,
    lookingAtCamera: false,
    focusMode: 'first-person',
    reticleVisible: true,
    anchorYM: Number.isFinite(options.groundYM) ? options.groundYM : eyePosition.y,
    yawRad,
    fovSprintBoost: config.movement.fovSprintBoostDeg * sprint01,
  };
}

/**
 * Применяет позу в метрах к Three.js-совместимой камере.
 * `worldOrigin` и `unitsPerMeter` позволяют подключить локальную SI-камеру
 * к сцене с любым масштабом. `groundHeightAtMeters` — необязательный sampler.
 */
export function applyCineCamPose(camera, pose, options = {}) {
  if (!camera || !pose?.cam || !pose?.focus || !camera.position || typeof camera.lookAt !== 'function') {
    return false;
  }
  const unitsPerMeter = Number.isFinite(options.unitsPerMeter) && options.unitsPerMeter > 0
    ? options.unitsPerMeter
    : 1;
  const origin = options.worldOrigin || {};
  const originX = Number.isFinite(origin.x) ? origin.x : 0;
  const originY = Number.isFinite(origin.y) ? origin.y : 0;
  const originZ = Number.isFinite(origin.z) ? origin.z : 0;
  const minClearanceM = Number.isFinite(options.minGroundClearanceM)
    ? options.minGroundClearanceM
    : 0;

  let camYM = pose.cam.y;
  if (typeof options.groundHeightAtMeters === 'function') {
    const groundYM = options.groundHeightAtMeters(pose.cam.x, pose.cam.z);
    if (Number.isFinite(groundYM)) camYM = Math.max(camYM, groundYM + minClearanceM);
  }

  const cameraPosition = {
    x: originX + pose.cam.x * unitsPerMeter,
    y: originY + camYM * unitsPerMeter,
    z: originZ + pose.cam.z * unitsPerMeter,
  };
  const focusPosition = {
    x: originX + pose.focus.x * unitsPerMeter,
    y: originY + pose.focus.y * unitsPerMeter,
    z: originZ + pose.focus.z * unitsPerMeter,
  };
  if (!Object.values(cameraPosition).every(Number.isFinite) ||
      !Object.values(focusPosition).every(Number.isFinite)) {
    return false;
  }

  if (typeof camera.position.set === 'function') {
    camera.position.set(cameraPosition.x, cameraPosition.y, cameraPosition.z);
  } else {
    Object.assign(camera.position, cameraPosition);
  }
  // Guard against degenerate zero-horizontal-offset lookAt (where Three.js Matrix4.lookAt falls back to +Z, flipping 180° when yaw ≈ π)
  const lookDx = focusPosition.x - cameraPosition.x;
  const lookDz = focusPosition.z - cameraPosition.z;
  if (Math.hypot(lookDx, lookDz) < 1e-4) {
    const fallbackYaw = Number.isFinite(pose?.yawRad) ? pose.yawRad : 0;
    camera.lookAt(
      cameraPosition.x - Math.sin(fallbackYaw) * 0.05,
      focusPosition.y,
      cameraPosition.z - Math.cos(fallbackYaw) * 0.05
    );
  } else {
    camera.lookAt(focusPosition.x, focusPosition.y, focusPosition.z);
  }
  return true;
}

/** Плавно применяет FOV-ускорение к перспективной камере. */
export function updateCineCamFov(camera, dt, pose, baseFovDeg, followLambda = 5.5) {
  if (!camera || camera.isPerspectiveCamera === false || !Number.isFinite(camera.fov)) return false;
  const base = Number.isFinite(baseFovDeg) ? baseFovDeg : 42;
  const target = base + (Number.isFinite(pose?.fovSprintBoost) ? pose.fovSprintBoost : 0);
  if (Math.abs(camera.fov - target) <= 0.02) return true;
  const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
  const alpha = 1 - Math.exp(-Math.max(0, followLambda) * safeDt);
  camera.fov += (target - camera.fov) * alpha;
  camera.updateProjectionMatrix?.();
  return true;
}

/**
 * Готовая библиотека игровой камеры: конфигурация, орбитальная камера,
 * DOM-ввод, режим первого лица и адаптер применения позы.
 */
export class CineCam {
  constructor(options = {}) {
    this.config = resolveCineCamConfig(options.config || {});
    this.camera = options.camera || null;
    this.state = options.state || {};
    this.state.yawRad = Number.isFinite(this.state.yawRad)
      ? this.state.yawRad
      : this.config.input.initialYawRad;
    this.state.pitchRad = Number.isFinite(this.state.pitchRad)
      ? this.state.pitchRad
      : this.config.input.initialPitchRad;
    this.state.distanceM = Number.isFinite(this.state.distanceM)
      ? this.state.distanceM
      : this.config.zoom.initialDistanceM;
    this.state.firstPerson = Boolean(this.state.firstPerson);
    this.state.pointerLocked = Boolean(this.state.pointerLocked);
    this.baseFovDeg = this.config.projection.baseFovDeg;

    this.rig = options.rig || new CineCamRig({
      config: this.config,
      initialDistanceM: this.state.distanceM,
    });
    this.input = new CineCamInputController({
      canvas: options.canvas,
      state: this.state,
      config: this.config,
      isEnabled: options.isEnabled,
      isMenuOpen: options.isMenuOpen,
      onPointerLockChange: options.onPointerLockChange,
      onMouseDelta: options.onMouseDelta,
      restoreAngles: () => this.restoreAngles(),
      zoomWheel: options.zoomWheel,
      windowTarget: options.windowTarget,
      documentTarget: options.documentTarget,
    });
  }

  /**
   * Перечитывает конфигурацию на лету и передаёт её ригу без сброса состояния.
   * Так рост персонажа можно поменять в любой момент: камера остаётся на
   * месте, но «телесные» метры компоновки пересчитываются под новое тело.
   */
  setConfig(config) {
    this.config = resolveCineCamConfig(config || {});
    if (this.rig && typeof this.rig.applyConfig === 'function') {
      this.rig.applyConfig(this.config);
    }
    // Keep live pointer sensitivity and zoom in sync with the rig as well.
    if (this.input) this.input.config = resolveCineCamConfig(this.config);
    return this.config;
  }

  restoreAngles() {
    if (!Number.isFinite(this.state.yawRad)) {
      this.state.yawRad = Number.isFinite(this.rig.lastYaw)
        ? this.rig.lastYaw
        : this.config.input.initialYawRad;
    }
    if (!Number.isFinite(this.state.pitchRad)) {
      this.state.pitchRad = Number.isFinite(this.rig.lastPitch)
        ? this.rig.lastPitch
        : this.config.input.initialPitchRad;
    }
  }

  /** Обновляет орбитальную камеру, подставляя текущие значения ввода по умолчанию. */
  updateThirdPerson(dt, input = {}) {
    this.restoreAngles();
    return this.rig.update(dt, {
      ...input,
      yaw: Number.isFinite(input.yaw) ? input.yaw : this.state.yawRad,
      pitch: Number.isFinite(input.pitch) ? input.pitch : this.state.pitchRad,
      targetDistanceM: Number.isFinite(input.targetDistanceM)
        ? input.targetDistanceM
        : this.state.distanceM,
    });
  }

  /** Строит первую-персональную позу из позиции глаз, найденной проектом. */
  firstPersonPose(eyePosition, options = {}) {
    return buildCineCamFirstPersonPose(eyePosition, this.state.yawRad, this.state.pitchRad, {
      config: this.config,
      groundYM: options.groundYM,
      sprint01: options.sprint01,
      eyeForwardM: options.eyeForwardM,
    });
  }

  /** Применяет позу к подключённой камере; можно передать адаптер другого движка. */
  applyPose(pose, options = {}) {
    if (typeof options.applyCineCamPose === 'function') {
      return options.applyCineCamPose(this.camera, pose, options);
    }
    return applyCineCamPose(this.camera, pose, options);
  }

  updateFov(dt, pose, baseFovDeg = this.baseFovDeg) {
    return updateCineCamFov(
      this.camera,
      dt,
      pose,
      baseFovDeg,
      this.config.projection.fovFollowLambda
    );
  }

  setFirstPerson(enabled) {
    this.state.firstPerson = Boolean(enabled);
    return this.state.firstPerson;
  }

  toggleFirstPerson() {
    return this.setFirstPerson(!this.state.firstPerson);
  }

  restoreFov(baseFovDeg = this.baseFovDeg) {
    if (!this.camera || this.camera.isPerspectiveCamera === false || !Number.isFinite(this.camera.fov)) {
      return false;
    }
    const target = Number.isFinite(baseFovDeg) ? baseFovDeg : this.config.projection.baseFovDeg;
    if (Math.abs(this.camera.fov - target) > 0.01) {
      this.camera.fov = target;
      this.camera.updateProjectionMatrix?.();
    }
    return true;
  }

  requestPointerLock() {
    return this.input.requestPointerLock();
  }

  exitPointerLock() {
    return this.input.exitPointerLock();
  }

  reset(xM, groundYM, zM, distanceM, yawRad = this.state.yawRad, pitchRad = this.state.pitchRad) {
    if (Number.isFinite(distanceM)) this.state.distanceM = distanceM;
    if (Number.isFinite(yawRad)) this.state.yawRad = yawRad;
    if (Number.isFinite(pitchRad)) this.state.pitchRad = pitchRad;
    this.rig.reset(xM, groundYM, zM, distanceM, yawRad, pitchRad);
  }

  dispose() {
    this.input.dispose();
  }
}
