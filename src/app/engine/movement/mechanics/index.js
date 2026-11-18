/**
 * Locomotion — публичная точка входа движка механики движения.
 *
 * Модуль не знает ни об игре, ни о Three.js, ни о DOM: он получает состояние
 * (`LocomotionState`), кадр ввода (`InputFrame`), тюнинг (данные) и мир
 * (solids / collide / clamp). Всё, что нужно приложению показать — приходит
 * через хуки.
 *
 * ```js
 * import { createLocomotion, createLocomotionState, buildInputFrame } from '…/viewport3d/src/locomotion/index.js';
 *
 * const state = createLocomotionState();
 * const loco = createLocomotion({ state, world, hooks: { onJump: () => {} } });
 * loco.step(dt, buildInputFrame({ keys, forward, right }), {});
 * ```
 *
 * Набор движения — библиотечный минимум: WASD (шаг), Shift (бег), присед, лёжа
 * и прыжок. Двойные прыжки, рывки, перекаты, висы, забег по стене и полёт на
 * ранце живут в отдельном плагине полной игры.
 */

export { MOVE, GAIT, FOOTING, LOCOMOTION_TUNING, resolveLocomotionConfig } from './config/index.js';
export { createLocomotionState, resetLocomotionState } from './state/locomotion-state.js';
export { buildInputFrame, sanitizeInputFrame, EMPTY_INPUT } from './input/locomotion-input.js';

export { createLocomotion } from './core/locomotion-engine.js';

export {
  composeSpeedMultiplier,
  updateGaitState,
  stepGroundMotion,
  dampImpulseVelocity,
  turnMomentumTo,
  commitMomentumTo,
  stripMomentumInto,
} from './core/ground-motion.js';

export {
  stepGravity,
  integrateVertical,
  airGravityMultiplier,
  resolveVerticalContact,
  clampDescentSpeed,
} from './core/air-motion.js';

export { attemptJump } from './core/jump-engine.js';
export {
  LANDING,
  applyLandingImpact,
  resolveLanding,
  groundStateAfterLanding,
  consumeJumpBuffer,
} from './core/landing.js';

export { MOVE_PLUGINS, LOCOMOTION_PLUGIN_CONTRIBUTION, resolveMoves } from './moves/catalog.js';

export { clamp, smoothstep, easeOut, len2, normalize2, angleDelta, turnToward } from './math/vec.js';

export const LOCOMOTION_VERSION = '1.1.0';
