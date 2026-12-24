// Правила физики Spring IK.
//
// Это перенесённые законы Rephlexia Studio — одна таблица анатомии на всю
// систему, профили тонуса, физические пресеты (гравитация/трение/жёсткость
// мышц/сила баланса), стойка стоп и состояния тела. Библиотека spring-ik
// пользуется ими по умолчанию, поэтому пределы костей и физика проекта не
// расходятся: и то и другое считается из этого файла.
//
// Данные вынесены в отдельные модули — их удобно сравнить с оригиналом.
export {
  DEFAULT_LIMIT,
  DEG,
  JOINT_LIMITS,
  limitFor,
  limitRad,
} from './joint-limits.js';

export { JOINTS } from './anatomy.js';
export { PRONE_POSTURE } from './postures.js';
export { PHYSICS_PRESETS } from './presets.js';
export {
  REPHLEXIA_PLAY_TENSION_PROFILES,
  resolveJointTension,
  resolvePlayTensionProfile,
  resolveTensionBlend,
} from './tension-profiles.js';
export {
  LATERAL_FOOT_LIMIT_MARGIN_M,
  MIN_FOOT_LATERAL_SEPARATION_M,
  STANDING_FOOT_HALF_WIDTH_M,
  STANDING_SHOULDER_HALF_WIDTH_M,
  STANCE_ASSIST_DEVIATION_GROWTH,
  STANCE_ASSIST_UNEVEN_GROUND_DELTA_M,
  STANCE_ASSIST_UNEVEN_GROUND_SCALE,
  TURN_FOOT_HALF_WIDTH_MAX_M,
  TURN_FOOT_WIDTH_SCALE,
  getFootStanceHalfWidth,
  getLateralFootLimit,
  getStanceAssistThresholds,
  getTurnFootHalfWidth,
} from './foot-stance.js';
export {
  KNEE_FORWARD_ORDER_MARGIN_M,
  KNEE_ORDER_MAX_SPEED,
  KNEE_ORDER_MIN_LATERAL_INTENT,
  KNEE_ORDER_MAX_FORWARD_RATIO,
  getLateralMoveIntent,
  getLeadingKneeSide,
  getKneeOrderIntent,
} from './knee-order.js';
export { REPHLEXIA_STATES, REPHLEXIA_STATE_VALUES } from './states.js';
export {
  DEFAULT_ARENA,
  DEFAULT_RIG_RULES,
  RIGID_FOOT_NODES,
  resolveArena,
} from './arena.js';

import { PHYSICS_PRESETS } from './presets.js';
import { SPRING_IK_TUNING_BOUNDS } from '../src/config/spring-ik-config.js';

/**
 * Перевести физический пресет Rephlexia в параметры пружин Spring IK.
 *
 * В Rephlexia телом управляет рэгдолл: у него есть гравитация, трение,
 * жёсткость мышц и сила баланса. Spring IK — не рэгдолл, он правит позу
 * пружинами, поэтому из пресета берутся те величины, у которых есть прямой
 * смысл:
 *
 *   • muscleStiffness → жёсткость возврата к позе (мышцы держат позу сильнее);
 *   • reflexSensitivity → демпфирование (чувствительные рефлексы гасят
 *     колебания быстрее);
 *   • balanceStrength → темп доводки позы relaxScale (сильный баланс
 *     возвращает тело резче).
 *
 * Гравитация и трение остаются данными пресета: их использует хост, если у
 * него есть собственный мир (пол, стены).
 *
 * @param {string|object} preset идентификатор пресета или сам объект
 * @param {{ stiffness: number, damping: number }} base базовые параметры пружины
 * @returns {{ stiffness: number, damping: number, relaxScale: number, name: string|null, gravityY: number, friction: number }}
 */
export function resolvePhysicsTuning(preset, base = { stiffness: 46, damping: 6.8 }) {
  const id = typeof preset === 'string' ? preset : preset?.id;
  const spec = typeof preset === 'object' && preset ? preset : PHYSICS_PRESETS[id];
  const stiffnessBase = Number.isFinite(base?.stiffness) ? base.stiffness : 46;
  const dampingBase = Number.isFinite(base?.damping) ? base.damping : 6.8;
  if (!spec) {
    return {
      stiffness: stiffnessBase,
      damping: dampingBase,
      relaxScale: 1,
      name: id ?? null,
      gravityY: -9.81,
      friction: 0.9,
    };
  }
  const muscle = Number.isFinite(spec.muscleStiffness) ? spec.muscleStiffness : 1;
  const reflex = Number.isFinite(spec.reflexSensitivity) ? spec.reflexSensitivity : 1;
  const balance = Number.isFinite(spec.balanceStrength) ? spec.balanceStrength : 2;
  const bounds = SPRING_IK_TUNING_BOUNDS;
  const clamp = (value, range) => Math.max(range.min, Math.min(range.max, value));
  return {
    stiffness: clamp(stiffnessBase * muscle, bounds.stiffness),
    damping: clamp(dampingBase * (0.75 + 0.25 * reflex) * Math.sqrt(muscle), bounds.damping),
    // Баланс 2.0 — «стандарт»: сильнее — доводка быстрее, слабее — мягче.
    relaxScale: Math.max(0.25, Math.min(4, balance / 2)),
    name: spec.id ?? id ?? null,
    gravityY: Number.isFinite(spec.gravityY) ? spec.gravityY : -9.81,
    friction: Number.isFinite(spec.friction) ? spec.friction : 0.9,
  };
}
