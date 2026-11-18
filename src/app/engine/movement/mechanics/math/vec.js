/**
 * Векторная математика движка движения — без зависимостей.
 *
 * Работает с любыми объектами формы `{x, y, z}`: и с простыми литералами
 * (`createLocomotionState`), и с `THREE.Vector3` приложения. Движок никогда не
 * создаёт Three.js-объекты сам, поэтому остаётся пригодным вне рендера.
 */

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v) => clamp(v, 0, 1);
export const smoothstep = (k) => k * k * (3 - 2 * k);
export const easeOut = (k) => 1 - (1 - k) * (1 - k);
export const len2 = (v) => Math.hypot(v.x, v.z);
export const lenSq2 = (v) => v.x * v.x + v.z * v.z;
export const dot2 = (a, b) => a.x * b.x + a.z * b.z;
export const cross2 = (a, b) => a.x * b.z - a.z * b.x;

/** Единичный вектор (x, z) или null для нулевой длины. */
export function normalize2(x, z) {
  const l = Math.hypot(x, z);
  return l > 1e-6 ? { x: x / l, z: z / l } : null;
}

/** Масштабирует горизонтальную часть вектора. */
export function scale2(v, k) {
  v.x *= k;
  v.z *= k;
  return v;
}

/** Добавляет `(x, z) * k` к горизонтальной части. */
export function addScaled2(v, x, z, k) {
  v.x += x * k;
  v.z += z * k;
  return v;
}

/** Кратчайшая разница углов в радианах, в (-π, π]. */
export function angleDelta(from, to) {
  let d = to - from;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return d;
}

/** Ограничивает угол поворота за кадр. */
export function turnToward(current, target, maxRate, dt) {
  const d = angleDelta(current, target);
  const step = maxRate * dt;
  return Math.abs(d) <= step ? target : current + (d > 0 ? step : -step);
}
