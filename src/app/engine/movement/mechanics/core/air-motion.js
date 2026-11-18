/**
 * Вертикаль: гравитация с множителями и предельная скорость падения.
 *
 * Обычный прыжок падает ТЯЖЕЛЕЕ, чем взлетал: в верхней точке нет зависания.
 * Полёт на тяге, планирование и забег по стене — механики игры, не библиотеки.
 */

/**
 * @param {object} state
 * @param {number} dt
 * @param {object} options
 * @param {object} options.config — resolveLocomotionConfig()
 * @param {number} [options.gravityMul] — 1 по умолчанию
 */
export function stepGravity(state, dt, options) {
  const cfg = options.config;
  const MOVE = cfg.move;
  const physics = cfg.physics || {};
  const gravity = Number.isFinite(physics.gravity) ? physics.gravity : 27;

  const gMul = Number.isFinite(options.gravityMul) ? options.gravityMul : 1;
  state.vy -= gravity * gMul * dt;
  const maxFall = Number.isFinite(physics.maxFall) ? physics.maxFall : MOVE.maxFall;
  if (state.vy < -maxFall) state.vy = -maxFall;
  return gMul;
}

/** Перемещение по вертикали за кадр. */
export function integrateVertical(state, dt) {
  state.position.y += state.vy * dt;
  return state.position.y;
}

/**
 * Множитель гравитации в воздухе: падение тяжелее подъёма.
 * Приложение может передать своё значение через `extra` (возвращается как есть).
 */
export function airGravityMultiplier(state, options = {}) {
  const MOVE = options.config.move;
  if (Number.isFinite(options.extra)) return options.extra;
  if (state.vy < 0) return MOVE.fallGravity;
  return 1;
}

/**
 * Приземление по вертикали: сравнение позиции с опорой.
 * @returns {{ landed: boolean, impact: number, support: number }}
 */
export function resolveVerticalContact(state, support, dt) {
  if (state.position.y <= support + 0.001) {
    const impact = Math.max(0, -state.vy);
    return { landed: true, impact, support };
  }
  return { landed: false, impact: 0, support };
}

/** Ограничение скорости снижения (утилита для адаптеров). */
export function clampDescentSpeed(state, limit) {
  if (state.vy < -limit) state.vy = -limit;
  return state.vy;
}
