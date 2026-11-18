/**
 * Тюнинг движка Locomotion одним входом.
 *
 * Данные разделены по смыслу, но импортируются из одной точки:
 *   • `locomotion-config.js` — `MOVE`: земля, воздух, прыжок, бег/шаг, упор;
 *   • `gait-config.js`      — `GAIT` / `FOOTING`: как ноги несут тело.
 *
 * Всё это — чистые данные: ни одного импорта из приложения. Боевая мобильность
 * (рывки, перекаты, ранцевый полёт) удалена: это механики игры, а не библиотеки.
 */

export { MOVE } from './locomotion-config.js';
export { GAIT, FOOTING } from './gait-config.js';

import { MOVE } from './locomotion-config.js';
import { GAIT, FOOTING } from './gait-config.js';

/** Полный срез тюнинга (удобно для инспекции и для переопределений в других проектах). */
export const LOCOMOTION_TUNING = Object.freeze({
  move: MOVE,
  gait: GAIT,
  footing: FOOTING,
});

/**
 * Разрешает тюнинг с переопределениями: `resolveLocomotionConfig({ move: { accel: 30 } })`
 * вернёт новый объект, не мутируя исходные данные движка.
 */
export function resolveLocomotionConfig(overrides = {}) {
  const clone = value => Array.isArray(value) ? value.map(clone) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k,v]) => [k,clone(v)])) : value;
  const merge = (base, patch) => {
    const result = clone(base);
    for (const [key,value] of Object.entries(patch ?? {})) {
      result[key] = value && typeof value === 'object' && !Array.isArray(value) && result[key] && typeof result[key] === 'object' && !Array.isArray(result[key]) ? merge(result[key], value) : clone(value);
    }
    return result;
  };
  return Object.freeze({
    move: merge(MOVE, overrides.move),
    gait: merge(GAIT, overrides.gait),
    footing: merge(FOOTING, overrides.footing),
    physics: Object.freeze({
      gravity: 27,
      maxFall: MOVE.maxFall,
      radius: 0.55,
      speed: 6.4,
      jumpVel: 10.2,
      ...(overrides.physics || {}),
    }),
  });
}
