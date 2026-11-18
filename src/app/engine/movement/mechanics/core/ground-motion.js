/**
 * Наземное движение: разгон с инерцией, торможение «против хода», разворот с
 * упором (pivot) и режимы «бег / шаг».
 *
 * Вся арифметика взята из игрового `player/locomotion.js` без изменения чисел:
 * движок отвечает за механику, приложение — за то, ЧТО даёт множители
 * (состояние, усталость, бонусы) и что показывать на экране.
 */

import { clamp, dot2, len2, normalize2, angleDelta } from '../math/vec.js';

const DEFAULT_SPEED = 6.4;

/**
 * Произведение множителей скорости. Приложение передаёт только те, что у него
 * есть: `composeSpeedMultiplier({ stance: 1.1, guard: 0.5 })` → 0.55.
 */
export function composeSpeedMultiplier(mods = {}) {
  let mul = 1;
  for (const value of Object.values(mods)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    mul *= value;
  }
  return mul;
}

/**
 * Флаги походки: спринт (удержание вперёд на земле), шаг, и «упор» при резком
 * развороте на скорости. Возвращает актуальные значения, менять ничего не нужно.
 */
export function updateGaitState(state, frame, dt, options = {}) {
  const cfg = options.config;
  const MOVE = cfg.move;
  const wasSprinting = state.sprinting;
  const blocking = !!options.blocking;
  const attacking = !!options.attacking;
  const flinching = !!options.flinching;

  state.sprinting =
    !!state.sprintOn &&
    !!frame.forward &&
    (state.grounded || wasSprinting) &&
    !blocking &&
    !attacking &&
    !flinching &&
    !(state.landStagT > 0);

  state.walking = !state.sprintOn && state.grounded;

  // PIVOT — резкий разворот на скорости при свободной камере «ставит ноги»
  if (state.pivotT > 0) {
    state.pivotT -= dt;
  } else if (
    options.pivotAllowed !== false &&
    state.grounded &&
    frame.moving
  ) {
    const speed = len2(state.moveVel);
    if (speed > MOVE.pivotMinSpeed) {
      const cosA = dot2({ x: frame.moveX, z: frame.moveZ }, state.moveVel) / speed;
      if (cosA < Math.cos(MOVE.pivotAngle)) state.pivotT = MOVE.pivotTime;
    }
  }
  return { sprinting: state.sprinting, walking: state.walking, pivotT: state.pivotT };
}

/**
 * Наземное/воздушное управление с инерцией.
 * @param {object} state LocomotionState
 * @param {object} frame InputFrame
 * @param {number} dt
 * @param {{ config: object, speedMultiplier?: number, accelerating?: number, pivotAllowed?: boolean }} options
 * @returns {{ moving: boolean, topSpeed: number }}
 */
export function stepGroundMotion(state, frame, dt, options) {
  const cfg = options.config;
  const MOVE = cfg.move;
  const physics = cfg.physics || {};
  const speedMul = Number.isFinite(options.speedMultiplier) ? options.speedMultiplier : 1;
  const topSpeed =
    (physics.speed ?? DEFAULT_SPEED) *
    speedMul *
    (state.sprinting ? MOVE.sprintMul : state.walking ? MOVE.walkMul : 1);

  const moving = !!frame.moving && frame.moveMag > 0.001;
  const airborne = !state.grounded;

  let wantX = 0;
  let wantZ = 0;
  if (moving && !(state.pivotT > 0)) {
    wantX = frame.moveX * topSpeed;
    wantZ = frame.moveZ * topSpeed;
  } // упор: сначала гасим старую инерцию, а не рулим

  if (!(airborne && !moving)) {
    let dx = wantX - state.moveVel.x;
    let dz = wantZ - state.moveVel.z;
    const dl = Math.hypot(dx, dz);
    if (dl > 0.001) {
      dx /= dl;
      dz /= dl;
    }
    const against = !moving || wantX * state.moveVel.x + wantZ * state.moveVel.z < 0 || state.pivotT > 0;
    const run = state.sprintOn && !airborne;
    let accel;
    if (run) {
      accel = (against ? MOVE.runBrake : MOVE.runAccel) * (options.accelerating ?? 1);
    } else {
      accel =
        (against ? MOVE.brake : MOVE.accel) *
        (options.accelerating ?? 1) *
        (state.sprinting && !against ? MOVE.sprintAccel : 1);
    }
    if (airborne) {
      accel =
        MOVE.accel *
        (options.accelerating ?? 1) *
        MOVE.airControl *
        (Number.isFinite(options.airControlMul) ? options.airControlMul : 1);
    }
    if (dl > 0.001) {
      const step = Math.min(dl, accel * dt);
      state.moveVel.x += dx * step;
      state.moveVel.z += dz * step;
    }
  }
  return { moving, topSpeed };
}

/** Импульсная скорость (рывки, отскоки) с затуханием. */
export function dampImpulseVelocity(state, dt, drag) {
  const k = Math.max(0, 1 - dt * drag);
  state.vel.x *= k;
  state.vel.z *= k;
  return k;
}

/** Разворачивает моментум к (x, z), сохраняя скорость (второй прыжок «рулит»). */
export function turnMomentumTo(state, x, z) {
  const dir = normalize2(x, z);
  if (!dir) return;
  for (const v of [state.moveVel, state.vel]) {
    const speed = len2(v);
    v.x = dir.x * speed;
    v.z = dir.z * speed;
  }
}

/** Оставляет только часть моментума вдоль (x, z) — рывок «из» бега не складывается. */
export function commitMomentumTo(state, x, z) {
  const dir = normalize2(x, z);
  if (!dir) return;
  for (const v of [state.moveVel, state.vel]) {
    const along = v.x * dir.x + v.z * dir.z;
    v.x = dir.x * Math.max(0, along);
    v.z = dir.z * Math.max(0, along);
  }
}

/** Гасит компонент моментума, направленный в поверхность с нормалью (nx, nz). */
export function stripMomentumInto(state, nx, nz) {
  for (const v of [state.moveVel, state.vel]) {
    const along = v.x * nx + v.z * nz;
    if (along < 0) {
      v.x -= nx * along;
      v.z -= nz * along;
    }
  }
}
