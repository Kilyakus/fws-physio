/**
 * Прыжки: земляной, «койот-тайм», буфер прыжка и прыжок из-под ног.
 *
 * Движок решает ЧТО произошло и меняет состояние (скорости, счётчики, таймеры),
 * а приложение по возвращённому событию запускает свои эффекты, звук и анимацию.
 *
 * Библиотека движений знает только базовый прыжок: двойные прыжки, отскоки от
 * стен, уклонения из гарда и перемахи — это механики игры, отдельного плагина.
 */

/**
 * @typedef {object} JumpOptions
 * @property {object} config — тюнинг (resolveLocomotionConfig)
 * @property {number} now — время приложения (сек), общее для таймеров
 * @property {number} [jumpVel]
 * @property {boolean} [blocked] — герой занят
 */

/**
 * Исполняет попытку прыжка.
 * @returns {{action:string, kind?:string, impactSpeed?:number}}
 */
export function attemptJump(state, frame, options = {}) {
  const cfg = options.config;
  const MOVE = cfg.move;
  const physics = cfg.physics || {};
  const now = options.now ?? state.time ?? 0;
  const jumpVel = Number.isFinite(options.jumpVel) ? options.jumpVel : physics.jumpVel ?? 10.2;

  if (options.blocked) return { action: 'none' };
  if (state.landStagT > 0) return { action: 'none' }; // колени ещё подгибаются

  // COYOTE TIME — прыжок сразу после схода с уступа ещё считается земляным
  const coyote =
    !state.grounded &&
    state.vy <= 0.5 &&
    now - (state.lastGroundT ?? -9) < MOVE.coyote &&
    now - (state.lastJumpT ?? -9) > MOVE.coyote;
  const onGround = state.grounded || coyote;

  if (onGround) {
    state.vy = jumpVel;
    state.grounded = false;
    state.lastJumpT = now;
    return { action: 'jump', kind: 'ground', impactSpeed: state.vy };
  }

  // БУФЕР ПРЫЖКА — вот-вот приземлимся: нажмём и прыгнем уже на земле
  const groundY = state.groundY || 0;
  if (state.vy < 0 && state.position.y - groundY < Math.max(0.6, -state.vy * MOVE.jumpBuffer)) {
    state.jumpBufT = now;
    return { action: 'buffer' };
  }

  return { action: 'none' };
}
