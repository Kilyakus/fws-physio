/**
 * Приземление: классификация удара и «подгибающиеся колени».
 *
 * Движок считает физику (сила удара, длительность стаггера, глубина просадки),
 * приложение по возвращённому событию рисует пыль, тряску камеры и звук.
 */

import { clamp } from '../math/vec.js';

export const LANDING = Object.freeze({
  NONE: 'none',
  TOUCHDOWN: 'touchdown',
  HARD: 'hard',
});

/**
 * Жёсткое приземление: колени подгибаются, бег и прыжок на паузу.
 * @returns {{staggerSec:number, dipM:number}}
 */
export function applyLandingImpact(state, impact, options) {
  const cfg = options.config;
  const MOVE = cfg.move;
  if (impact < MOVE.staggerImpact) return { staggerSec: 0, dipM: 0 };
  const now = options.now ?? 0;
  const s = clamp((impact - MOVE.staggerImpact) / MOVE.staggerSpan, 0, 1);
  state.landStagT = MOVE.staggerMin + (MOVE.staggerMax - MOVE.staggerMin) * s;
  state.landStagAt = now;
  state.landDip = Math.max(state.landDip || 0, 0.22 + s * 0.3);
  state.moveVel.x *= 0.35;
  state.moveVel.z *= 0.35;
  state.vel.x *= 0.35;
  state.vel.z *= 0.35;
  if (typeof options.onStagger === 'function') options.onStagger({ impact, staggerSec: state.landStagT });
  return { staggerSec: state.landStagT, dipM: state.landDip };
}

/**
 * Классифицирует касание земли и обновляет состояние.
 *
 * @param {object} state
 * @param {number} impact — скорость удара (м/с, положительная)
 * @param {{config:object, wasGrounded:boolean, now:number,
 *          onLand?:Function, onHardLand?:Function, onStagger?:Function}} options
 * @returns {{kind:string, impact:number, staggerSec:number, dipM:number}}
 */
export function resolveLanding(state, impact, options) {
  const { wasGrounded } = options;
  let kind = LANDING.NONE;
  let staggerSec = 0;
  let dipM = 0;

  if (!wasGrounded && impact > 5) {
    kind = LANDING.TOUCHDOWN;
    const severity = clamp((impact - 5) / 18, 0, 1);
    if (impact > 13) {
      const hard = clamp((impact - 13) / 16, 0, 1);
      kind = LANDING.HARD;
      state.landDip = 0.16 + hard * 0.34;
      dipM = state.landDip;
      if (typeof options.onHardLand === 'function') options.onHardLand({ impact, severity, hard });
    }
    if (typeof options.onLand === 'function') options.onLand({ impact, severity, kind });
  }

  if (!wasGrounded && kind !== LANDING.NONE) {
    const res = applyLandingImpact(state, impact, options);
    staggerSec = res.staggerSec;
    dipM = Math.max(dipM, res.dipM);
  }
  return { kind, impact, staggerSec, dipM };
}

/** Общая рама касания: постановка на опору и сброс воздушных счётчиков. */
export function groundStateAfterLanding(state, support, options = {}) {
  state.position.y = support;
  state.vy = 0;
  state.grounded = true;
  state.lastGroundT = options.now ?? state.lastGroundT;
  return state;
}

/** Буфер прыжка: нажатие чуть раньше касания срабатывает на земле. */
export function consumeJumpBuffer(state, options = {}) {
  const MOVE = options.config?.move;
  const now = options.now ?? 0;
  if (!MOVE) return false;
  if (now - (state.jumpBufT ?? -9) < MOVE.jumpBuffer) {
    state.jumpBufT = -9;
    return true;
  }
  return false;
}
