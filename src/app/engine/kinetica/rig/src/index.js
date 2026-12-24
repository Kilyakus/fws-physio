export { createRetargetIk } from './core/retarget-ik.js';
// Resonance's real-time, mirrored-rig-safe combat solver, integrated into the engine.
export { createCombatIk } from './core/combat-ik.js';
// Spring IK — самостоятельный движок пружинной IK для скелета персонажа.
//
//   import { SpringRig, SPRING_IK_TUNINGS } from './index.js';
//
// Всё, что нужно для работы, лежит ВНУТРИ библиотеки:
//
//   • движок (`src/core/spring-ik-engine.js`) — IK (CCD), пружинный возврат к позе, пределы
//     суставов, самоколлизия, вторичная инерция, арена;
//   • сетка скелета (`skeleton/`) — 21 узел, 20 связей, позы relaxed/tpose/
//     a_pose, поиск костей модели по humanoid-именам и по именам FBX;
//   • правила физики (`rules/`) — единая анатомия Rephlexia (пределы
//     суставов), профили тонуса, физические пресеты, стойка стоп, состояния.
//
// Three.js и DOM движок не импортирует: `THREE` и объекты сцены передаёт хост.
// Работает по принципу «настоящие кости, никаких виртуальных частиц»: крутятся
// родные кости модели, кожу деформирует штатный скиннинг.
//
// Быстрый старт:
//
//   const boneMap = resolveSkeletonBones(modelRoot, { humanoid });
//   const character = describeSkeleton(boneMap, { unitsPerMeter: 1 });
//   const rig = new SpringRig(character);           // пределы уже человеческие
//   rig.attachSkeleton(THREE, boneMap, modelRoot);
//   rig.setEnabled(true);
//   // каждый кадр:
//   rig.step(dt);

export { SpringRig } from './core/spring-ik-engine.js';

export {
  DEFAULT_SPRING_IK_CONFIG,
  SPRING_IK_TUNINGS,
  SPRING_IK_TUNING_BOUNDS,
  SPRING_IK_VERSION,
  clampTuning,
  resolveSpringIkConfig,
} from './config/spring-ik-config.js';

export {
  DEFAULT_JOINT_LIMITS,
  DEFAULT_LIMIT_SPEC,
  DEG,
  normalizeDefaultLimit,
  normalizeJointLimits,
} from './config/spring-ik-limits.js';

export {
  chainWeight,
  clamp,
  distance3,
  segmentSegmentDistance,
} from './math/spring-ik-math.js';

/* ------------------------------ сетка скелета ------------------------------ */
export {
  BUILTIN_CAPSULE_RIG,
  FALLBACK_GROUP_SCALE,
  LOCAL_UNITS_PER_METER,
  SCENE_UNITS_PER_METER,
  SKELETON_BONES,
  SKELETON_GROUP_COLORS,
  SKELETON_GROUP_ORDER,
  SKELETON_HEIGHT_METERS,
  SKELETON_METER_POSITIONS,
  SKELETON_NODE_IDS,
  STUDIO_RIG,
  VRM_HUMANOID_NODES,
  describeSkeleton,
  markAsBone,
  resolveBoneMapByNames,
  resolveBoneMapFromHumanoid,
  resolvePoseChanges,
  resolveSkeletonBones,
  skeletonGroupColor,
  tokeniseBoneName,
} from '../skeleton/index.js';

/* ------------------------------ правила физики ----------------------------- */
export {
  DEFAULT_ARENA,
  DEFAULT_LIMIT,
  DEFAULT_RIG_RULES,
  JOINTS,
  JOINT_LIMITS,
  PHYSICS_PRESETS,
  PRONE_POSTURE,
  REPHLEXIA_PLAY_TENSION_PROFILES,
  REPHLEXIA_STATES,
  REPHLEXIA_STATE_VALUES,
  RIGID_FOOT_NODES,
  LATERAL_FOOT_LIMIT_MARGIN_M,
  MIN_FOOT_LATERAL_SEPARATION_M,
  STANDING_FOOT_HALF_WIDTH_M,
  STANDING_SHOULDER_HALF_WIDTH_M,
  STANCE_ASSIST_DEVIATION_GROWTH,
  STANCE_ASSIST_UNEVEN_GROUND_DELTA_M,
  STANCE_ASSIST_UNEVEN_GROUND_SCALE,
  TURN_FOOT_HALF_WIDTH_MAX_M,
  TURN_FOOT_WIDTH_SCALE,
  KNEE_FORWARD_ORDER_MARGIN_M,
  KNEE_ORDER_MAX_SPEED,
  KNEE_ORDER_MIN_LATERAL_INTENT,
  KNEE_ORDER_MAX_FORWARD_RATIO,
  getLateralMoveIntent,
  getKneeOrderIntent,
  getLeadingKneeSide,
  getFootStanceHalfWidth,
  getLateralFootLimit,
  getStanceAssistThresholds,
  getTurnFootHalfWidth,
  limitFor,
  limitRad,
  resolveArena,
  resolveJointTension,
  resolvePhysicsTuning,
  resolvePlayTensionProfile,
  resolveTensionBlend,
} from '../rules/index.js';

import { SpringRig } from './core/spring-ik-engine.js';
import { SPRING_IK_TUNINGS } from './config/spring-ik-config.js';
import { JOINT_LIMITS } from '../rules/joint-limits.js';
import { RIGID_FOOT_NODES, resolveArena } from '../rules/arena.js';
import { describeSkeleton, resolveSkeletonBones } from '../skeleton/rig-nodes.js';

/**
 * Фабрика: то же, что `new SpringRig(character, options)`, но удобнее для
 * функционального стиля и внешних проектов.
 *
 * @param {object} character описание скелета
 * @param {object} [options] настройки движка (см. spring-ik-config.js)
 * @returns {SpringRig}
 */
export function createSpringIkRig(character, options = {}) {
  return new SpringRig(character, options);
}

/**
 * Собрать готовый риг под модель — «одна строка» для внешнего проекта.
 *
 * Делает всё, что нужно библиотеке от хоста:
 *   1. находит кости модели (humanoid-имена, затем имена FBX);
 *   2. описывает скелет по внутренней сетке (21 узел, 20 связей, позы);
 *   3. создаёт `SpringRig` с таблицей анатомии Rephlexia по умолчанию;
 *   4. привязывает кости, включает жёсткие стопы, задаёт арену в метрах.
 *
 * @param {object} options
 * @param {object} options.THREE библиотека Three.js (или совместимая)
 * @param {object} options.root корень модели
 * @param {object} [options.humanoid] VRM-humanoid (если модель его отдаёт)
 * @param {number} [options.unitsPerMeter] единиц сцены в метре (по умолчанию 1)
 * @param {object} [options.arena] правила арены в метрах (rules/arena.js)
 * @param {object} [options.config] переопределения конфигурации движка
 * @param {object} [options.tuning] пресет или { stiffness, damping }
 * @param {boolean} [options.enabled] включить сразу (по умолчанию выключен)
 * @returns {{ rig: SpringRig, boneMap: Record<string, object>, character: object }|null}
 */
export function createSpringIkForModel({
  THREE,
  root,
  humanoid = null,
  unitsPerMeter = 1,
  arena = null,
  config = {},
  tuning = SPRING_IK_TUNINGS.springy,
  enabled = false,
} = {}) {
  if (!THREE || !root) return null;
  const resolved = resolveSkeletonBones(root, { humanoid });
  if (!resolved) return null;
  // `source` — служебное поле поиска, не кость.
  const { source, ...boneMap } = resolved;
  const character = describeSkeleton(boneMap, { unitsPerMeter });
  if (!character.bones.length) return null;
  const arenaRules = arena ? resolveArena(arena, unitsPerMeter) : {};
  const rig = new SpringRig(character, {
    // Таблица анатомии — та же, по которой живёт физика Rephlexia.
    limits: JOINT_LIMITS,
    tuning: typeof tuning === 'string' ? SPRING_IK_TUNINGS[tuning] ?? SPRING_IK_TUNINGS.springy : tuning,
    config: {
      unitsPerMeter,
      ...arenaRules,
      ...config,
    },
  });
  rig.attachSkeleton(THREE, boneMap, root);
  // Стопа — единый жёсткий блок: у неё нет собственного поворота, иначе
  // обувь «живёт своей жизнью» и складывается пополам.
  for (const id of RIGID_FOOT_NODES) if (rig.bones[id]) rig.rigidJoints.add(rig.bones[id]);
  rig.setEnabled(Boolean(enabled));
  return { rig, boneMap, character, source: source ?? null };
}
