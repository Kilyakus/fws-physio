/**
 * Locomotion — движок механики движения.
 *
 * Один кадр движения в каноническом порядке:
 *   управление (земля / воздух) → импульсы → вертикаль →
 *   столкновения и приземление → границы арены.
 *
 * Порядок модульный: приложение может брать `step()` целиком (новый проект) или
 * отдельные шаги.
 */

import { resolveLocomotionConfig } from '../config/index.js';
import { clamp } from '../math/vec.js';
import { stepGravity, airGravityMultiplier, integrateVertical, resolveVerticalContact } from './air-motion.js';
import {
  composeSpeedMultiplier,
  stepGroundMotion,
  updateGaitState,
  dampImpulseVelocity,
} from './ground-motion.js';
import { attemptJump } from './jump-engine.js';
import { resolveLanding, groundStateAfterLanding, consumeJumpBuffer } from './landing.js';

const DRAG = Object.freeze({
  airborne: 1.2,
  grounded: 9,
});

/**
 * Создаёт связанный движок для конкретного состояния/мира.
 *
 * @param {object} options
 * @param {object} options.state — LocomotionState (см. state/locomotion-state.js)
 * @param {object} options.world — solids / arenaHalf / stepUp / collide / clamp
 * @param {object} [options.config] — переопределения тюнинга
 * @param {object} [options.hooks] — события: onJump, onLand, onStagger
 */
export function createLocomotion(options = {}) {
  const state = options.state;
  if (!state || !state.position) throw new Error('createLocomotion requires a state with `position`');
  const config = options.config ? resolveLocomotionConfig(options.config) : resolveLocomotionConfig();
  const world = options.world || { solids: [], arenaHalf: 0, arenaHalfZ: 0, stepUp: 0.5 };
  const hooks = options.hooks || {};
  let time = 0;

  const broadcast = (name, payload) => {
    const fn = hooks[name];
    if (typeof fn === 'function') fn(payload);
  };

  /** Один кадр движения. Возвращает отчёт для приложения (события, шаг). */
  function step(dt, frame, mods = {}) {
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.5);
    time += safeDt;
    state.time = time;
    if (state.landStagT > 0) state.landStagT = Math.max(0, state.landStagT - safeDt);
    const events = [];

    // 1. УПРАВЛЕНИЕ
    updateGaitState(state, frame, safeDt, {
      config,
      blocking: !!mods.blocking,
      attacking: !!mods.attacking,
      flinching: !!mods.flinching,
      pivotAllowed: mods.pivotAllowed !== false,
    });
    const res = stepGroundMotion(state, frame, safeDt, {
      config,
      speedMultiplier: composeSpeedMultiplier(mods.speed || {}),
      accelerating: mods.accelerating ?? 1,
      airControlMul: mods.airControlMul,
    });
    const moving = res.moving;

    // 2. ИМПУЛЬСЫ
    const drag = !state.grounded ? DRAG.airborne : DRAG.grounded;
    state.position.x += (state.moveVel.x + state.vel.x) * safeDt;
    state.position.z += (state.moveVel.z + state.vel.z) * safeDt;
    dampImpulseVelocity(state, safeDt, drag);

    // 3. ВЕРТИКАЛЬ
    const gMul = airGravityMultiplier(state, {
      config,
      riseGravity: mods.riseGravity,
      extra: mods.gravityMul,
    });
    stepGravity(state, safeDt, { config, gravityMul: gMul });
    integrateVertical(state, safeDt);

    // 4. СТОЛКНОВЕНИЯ И ПРИЗЕМЛЕНИЕ
    if (typeof world.collide === 'function') {
      const wasGrounded = state.grounded;
      const support = world.collide(state.position, config.physics.radius, state.vy <= 0.01);
      state.groundY = support;
      const contact = resolveVerticalContact(state, support, safeDt);
      if (contact.landed) {
        const landed = resolveLanding(state, contact.impact, {
          config,
          wasGrounded,
          now: time,
          onLand: (e) => broadcast('onLand', e),
          onHardLand: (e) => broadcast('onHardLand', e),
          onStagger: (e) => broadcast('onStagger', e),
        });
        groundStateAfterLanding(state, support, { config, now: time });
        events.push(`land:${landed.kind}`);
        if (!wasGrounded && consumeJumpBuffer(state, { config, now: time })) {
          const jump = attemptJump(state, frame, jumpOptions(mods));
          events.push(`buffer:${jump.action}`);
        }
      } else {
        state.grounded = false;
      }
    }
    if (typeof world.clamp === 'function') world.clamp(state.position);

    return { events, moving };
  }

  function jumpOptions(mods) {
    return {
      config,
      now: time,
      jumpVel: mods.jumpVel,
    };
  }

  return {
    state,
    config,
    world,
    hooks,
    step,
    jump(frame, mods = {}) {
      const result = attemptJump(state, frame, jumpOptions(mods));
      if (result.action !== 'none' && result.action !== 'buffer') broadcast('onJump', result);
      return result;
    },
    get time() {
      return time;
    },
  };
}
