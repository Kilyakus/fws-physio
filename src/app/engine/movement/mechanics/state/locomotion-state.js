/**
 * Контракт состояния движения (`LocomotionState`).
 *
 * Движок работает с ЛЮБЫМ объектом такой формы — другой проект может создать
 * состояние фабрикой `createLocomotionState()`. Движок читает и пишет только
 * эти поля:
 *
 *   position   `{x, y, z}` — ссылка на позицию тела (Vector3 тоже подходит)
 *   moveVel    `{x, y, z}` — «беговая» скорость (WASD)
 *   vel        `{x, y, z}` — импульсы (отдача, внешние толчки)
 *   vy         число       — вертикальная скорость
 *   grounded / groundY / lastGroundT / lastJumpT
 *   jumpBufT
 *   landStagT / landStagAt / landDip
 *   sprinting / walking / pivotT
 *
 * Всё остальное (бой, оружие, акробатика, анимация) движок не трогает — это
 * приложение. Оно же передаёт хуки на события (см. `core/locomotion-engine.js`).
 */

const VEC = () => ({ x: 0, y: 0, z: 0 });

/** Полный набор полей с безопасными значениями по умолчанию. */
export function createLocomotionState(overrides = {}) {
  const state = {
    position: overrides.position || VEC(),
    moveVel: overrides.moveVel || VEC(),
    vel: overrides.vel || VEC(),
    vy: 0,
    grounded: true,
    groundY: 0,
    lastGroundT: -9,
    lastJumpT: -9,
    jumpBufT: -9,
    sprinting: false,
    walking: false,
    sprintOn: true,
    pivotT: 0,
    landStagT: 0,
    landStagAt: -9,
    landDip: 0,
    time: 0,
  };
  return Object.assign(state, overrides);
}

/** Сброс в состояние «стою на земле» без потери ссылок на векторы. */
export function resetLocomotionState(state, groundY = 0) {
  state.vy = 0;
  state.grounded = true;
  state.groundY = groundY;
  state.sprinting = false;
  state.walking = false;
  state.pivotT = 0;
  state.landStagT = 0;
  state.landDip = 0;
  state.jumpBufT = -9;
  for (const v of [state.moveVel, state.vel]) {
    v.x = 0;
    v.y = 0;
    v.z = 0;
  }
  return state;
}
