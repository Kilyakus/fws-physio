import { resolveCineCamConfig } from '../config/cinecam-config.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function wrapAnglePi(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/**
 * DOM-ввод игровой камеры: pointer lock, мышь и колесо зума.
 * Не знает о конкретном игровом персонаже; состояние и доступность
 * передаются через `state`, `isEnabled` и `isMenuOpen`.
 */
export class CineCamInputController {
  constructor(options = {}) {
    this.canvas = options.canvas || null;
    /** Необязательный обработчик колеса: (deltaY, distanceM) → distanceM. */
    this.zoomWheel = options.zoomWheel || null;
    this.state = options.state || {};
    this.config = resolveCineCamConfig(options.config || {});
    this.isEnabled = options.isEnabled || (() => true);
    this.isMenuOpen = options.isMenuOpen || (() => false);
    this.onPointerLockChange = options.onPointerLockChange || (() => {});
    this.onMouseDelta = options.onMouseDelta || (() => {});
    this.restoreAngles = options.restoreAngles || (() => {});
    this.windowTarget = options.windowTarget ?? globalThis.window ?? null;
    this.documentTarget = options.documentTarget ?? globalThis.document ?? null;
    this._lastPointerLocked = Boolean(this.state.pointerLocked);
    this._ignoreNextMouseMove = false;
    this._attached = false;
    this._dragging = false;

    this._onMouseDown = (event) => this.handleMouseDown(event);
    this._onMouseMove = (event) => this.handleMouseMove(event);
    this._onMouseUp = () => { this._dragging = false; };
    this._onBlur = () => { this._dragging = false; };
    this._onWheel = (event) => this.handleWheel(event);
    this._onPointerLockChange = () => this.handlePointerLockChange();
    this.attach();
  }

  attach() {
    if (this._attached) return;
    this.canvas?.addEventListener?.('mousedown', this._onMouseDown);
    this.windowTarget?.addEventListener?.('mousemove', this._onMouseMove);
    this.windowTarget?.addEventListener?.('mouseup', this._onMouseUp);
    this.windowTarget?.addEventListener?.('blur', this._onBlur);
    this.canvas?.addEventListener?.('wheel', this._onWheel, { passive: false });
    this.documentTarget?.addEventListener?.('pointerlockchange', this._onPointerLockChange);
    this._attached = true;
  }

  handleMouseDown(event = {}) {
    if (!this.isEnabled() || this.isMenuOpen()) return;
    if (event.button != null && event.button !== 0 && event.button !== 2) return;
    // Fallback drag must start on the canvas, not in another editor control.
    this._dragging = true;
    this.requestPointerLock();
  }

  requestPointerLock() {
    if (!this.canvas || !this.isEnabled() || this.isMenuOpen()) return false;
    if (this.documentTarget?.pointerLockElement === this.canvas) return true;
    if (typeof this.canvas.requestPointerLock !== 'function') return false;
    try {
      const request = this.canvas.requestPointerLock();
      // Браузер вправе отказать асинхронно (sandbox, повторный вызов). Отказ
      // не должен ломать ввод: тяга мышью работает и без захвата указателя.
      // A late success after teardown must not trap the cursor.
      request?.then?.(() => { if (!this._attached || !this.isEnabled()) this.exitPointerLock(); }).catch?.(() => {});
      return true;
    } catch {
      // Браузер может запретить pointer lock; камера остаётся управляемой мышью.
      return false;
    }
  }

  exitPointerLock() {
    if (!this.canvas || this.documentTarget?.pointerLockElement !== this.canvas) return false;
    try {
      this.documentTarget?.exitPointerLock?.();
      return true;
    } catch {
      return false;
    }
  }

  handlePointerLockChange() {
    const wasLocked = Boolean(this.state.pointerLocked);
    const nowLocked = Boolean(this.canvas && this.documentTarget?.pointerLockElement === this.canvas);
    this.state.pointerLocked = nowLocked;
    this._lastPointerLocked = nowLocked;
    // Первое событие после pointer lock иногда содержит старую позицию мыши.
    if (!wasLocked && nowLocked) this._ignoreNextMouseMove = true;
    this.onPointerLockChange({ wasLocked, nowLocked });
  }

  handleMouseMove(event = {}) {
    if (!this.isEnabled() || this.isMenuOpen()) return;
    const locked = Boolean(this.canvas && this.documentTarget?.pointerLockElement === this.canvas);
    this.state.pointerLocked = locked;
    if (!locked && (!this._dragging || (!(event.buttons & 1) && !(event.buttons & 2)))) return;

    // Защита, если mousemove пришёл раньше pointerlockchange.
    if (locked !== this._lastPointerLocked) {
      this._lastPointerLocked = locked;
      if (locked) this._ignoreNextMouseMove = true;
    }
    if (this._ignoreNextMouseMove) {
      this._ignoreNextMouseMove = false;
      return;
    }

    this.restoreAngles();
    const input = this.config.input;
    const movementX = Number.isFinite(event.movementX)
      ? clamp(event.movementX, -input.maxMouseDeltaPx, input.maxMouseDeltaPx)
      : 0;
    const movementY = Number.isFinite(event.movementY)
      ? clamp(event.movementY, -input.maxMouseDeltaPx, input.maxMouseDeltaPx)
      : 0;
    if (movementX === 0 && movementY === 0) return;

    this.onMouseDelta({ movementX, movementY, event });
    this.state.yawRad = wrapAnglePi(
      this.state.yawRad - movementX * input.mouseSensitivityRadPerPixel
    );
    const minPitch = this.state.firstPerson
      ? input.firstPersonPitchMinRad
      : input.thirdPersonPitchMinRad;
    const maxPitch = this.state.firstPerson
      ? input.firstPersonPitchMaxRad
      : input.thirdPersonPitchMaxRad;
    this.state.pitchRad = clamp(
      this.state.pitchRad +
        movementY *
          (input.verticalSensitivityRadPerPixel || input.mouseSensitivityRadPerPixel),
      minPitch,
      maxPitch
    );
  }

  handleWheel(event = {}) {
    if (!this.isEnabled() || this.isMenuOpen()) return;
    event.preventDefault?.();
    if (this.state.firstPerson) return;
    const zoom = this.config.zoom;
    const deltaY = Number.isFinite(event.deltaY) ? event.deltaY : 0;
    // Студия может задать свою шкалу колеса (шаг в метрах на щелчок).
    if (this.zoomWheel) {
      this.state.distanceM = clamp(
        this.zoomWheel(deltaY, this.state.distanceM),
        zoom.minDistanceM,
        zoom.maxDistanceM
      );
      return;
    }
    this.state.distanceM = clamp(
      this.state.distanceM + deltaY * this.config.input.wheelZoomMetersPerPixel,
      zoom.minDistanceM,
      zoom.maxDistanceM
    );
  }

  dispose() {
    if (!this._attached) return;
    this.canvas?.removeEventListener?.('mousedown', this._onMouseDown);
    this.windowTarget?.removeEventListener?.('mousemove', this._onMouseMove);
    this.windowTarget?.removeEventListener?.('mouseup', this._onMouseUp);
    this.windowTarget?.removeEventListener?.('blur', this._onBlur);
    this.canvas?.removeEventListener?.('wheel', this._onWheel);
    this.documentTarget?.removeEventListener?.('pointerlockchange', this._onPointerLockChange);
    this._dragging = false;
    this._attached = false;
  }
}
