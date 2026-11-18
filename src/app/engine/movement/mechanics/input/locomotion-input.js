/**
 * Кадр ввода движения (`InputFrame`).
 *
 * Движок не знает ни о DOM, ни о раскладке клавиш: приложение передаёт готовые
 * оси и флаги. Это позволяет подключить Locomotion к чему угодно — клавиатуре,
 * геймпаду, ИИ-богу или записи матча.
 *
 *   moveX/moveZ  — направление желаемого движения в МИРОВЫХ координатах (уже
 *                  повёрнутое камерой); длина 0..1 задаёт долю скорости
 *   forward/right — оси камеры, если приложению нужно считать направление само
 *   jump         — нажатие в этом кадре (edge)
 *   sprintOn     — режим «бег/шаг»
 */

import { normalize2 } from '../math/vec.js';

export const EMPTY_INPUT = Object.freeze({
  moveX: 0,
  moveZ: 0,
  moveMag: 0,
  moving: false,
  forward: false,
  back: false,
  left: false,
  right: false,
  jump: false,
  sprintOn: true,
});

/**
 * Собирает кадр ввода из приложения.
 * @param {object} options
 * @param {Record<string, boolean>} [options.keys] — карта клавиш приложения
 * @param {() => {x:number,z:number}} [options.forward] — единичный forward камеры
 * @param {() => {x:number,z:number}} [options.right] — единичный right камеры
 * @param {object} [options.flags] — готовые флаги (`jump`, `sprintOn`)
 */
export function buildInputFrame(options = {}) {
  const keys = options.keys || {};
  const forward = typeof options.forward === 'function' ? options.forward() : options.forward;
  const right = typeof options.right === 'function' ? options.right() : options.right;
  const flags = options.flags || {};

  const f = forward ? normalize2(forward.x, forward.z) || { x: 0, z: 0 } : { x: 0, z: 0 };
  const r = right ? normalize2(right.x, right.z) || { x: 0, z: 0 } : { x: 0, z: 0 };
  const fwdKey = !!(keys['w'] ?? flags.forward);
  const backKey = !!(keys['s'] ?? flags.back);
  const rightKey = !!(keys['d'] ?? flags.right);
  const leftKey = !!(keys['a'] ?? flags.left);

  let mx = 0;
  let mz = 0;
  if (fwdKey) { mx += f.x; mz += f.z; }
  if (backKey) { mx -= f.x; mz -= f.z; }
  if (rightKey) { mx += r.x; mz += r.z; }
  if (leftKey) { mx -= r.x; mz -= r.z; }
  const mag = Math.hypot(mx, mz);
  let nx = 0;
  let nz = 0;
  if (mag > 1e-4) {
    nx = mx / mag;
    nz = mz / mag;
  }

  return {
    moveX: nx,
    moveZ: nz,
    moveMag: mag > 1e-4 ? Math.min(1, mag) : 0,
    moving: mag > 1e-4,
    forward: fwdKey,
    back: backKey,
    left: leftKey,
    right: rightKey,
    jump: !!flags.jump,
    sprintOn: flags.sprintOn !== false,
    forwardAxis: f,
    rightAxis: r,
  };
}

/** Нормализованная копия кадра (для запаса прочности при внешнем вводе). */
export function sanitizeInputFrame(frame = {}) {
  const mx = Number.isFinite(frame.moveX) ? frame.moveX : 0;
  const mz = Number.isFinite(frame.moveZ) ? frame.moveZ : 0;
  const mag = Math.hypot(mx, mz);
  return {
    ...EMPTY_INPUT,
    ...frame,
    moveX: mag > 1e-4 ? mx / mag : 0,
    moveZ: mag > 1e-4 ? mz / mag : 0,
    moveMag: Math.min(1, mag),
    moving: mag > 1e-4,
  };
}
