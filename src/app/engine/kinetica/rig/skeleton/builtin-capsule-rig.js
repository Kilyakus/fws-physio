// Каноническая сетка скелета в МЕТРАХ — 21 узел.
//
// Это тот же скелет, что у встроенного манекена Rephlexia: позиции совпадают
// с пивотами суставов рэгдолла. Стороны: Left = +X, Right = −X.
//
// Файл — часть библиотеки spring-ik: любой проект получает сетку «из коробки»
// и может либо взять её как есть (сцена в метрах), либо пересчитать в свои
// единицы через LOCAL_UNITS_PER_METER / unitsPerMeter.
import STUDIO_RIG from './studio-rig.js';

// Сколько единиц сцены Rephlexia в одном метре и во сколько раз её группа
// персонажа отмасштабирована в редакторе.
export const SCENE_UNITS_PER_METER = 260;
export const FALLBACK_GROUP_SCALE = 1.9;
// Единицы редактора (Studio): 260 / 1.9 ≈ 136.84 единицы на метр.
export const LOCAL_UNITS_PER_METER = SCENE_UNITS_PER_METER / FALLBACK_GROUP_SCALE;

const u = (meters) => meters * LOCAL_UNITS_PER_METER;
const point = (x, y, z = 0) => ({ x: u(x), y: u(y), z: u(z) });

/**
 * Позиции узлов в МЕТРАХ относительно пола, Y — вверх.
 * Собственно сетка скелета: её масштабируют под сцену проекта.
 */
export const SKELETON_METER_POSITIONS = Object.freeze({
  head: Object.freeze({ x: 0, y: 1.62, z: 0 }),
  neck: Object.freeze({ x: 0, y: 1.49, z: 0 }),
  chest: Object.freeze({ x: 0, y: 1.27, z: 0 }),
  waist: Object.freeze({ x: 0, y: 1.05, z: 0 }),
  // Корень стоит в центре таза рэгдолла.
  root: Object.freeze({ x: 0, y: 0.96, z: 0 }),

  shoulderL: Object.freeze({ x: 0.225, y: 1.43, z: 0 }),
  elbowL: Object.freeze({ x: 0.225, y: 1.15, z: 0 }),
  wristL: Object.freeze({ x: 0.225, y: 0.87, z: 0 }),
  handL: Object.freeze({ x: 0.225, y: 0.79, z: 0 }),
  shoulderR: Object.freeze({ x: -0.225, y: 1.43, z: 0 }),
  elbowR: Object.freeze({ x: -0.225, y: 1.15, z: 0 }),
  wristR: Object.freeze({ x: -0.225, y: 0.87, z: 0 }),
  handR: Object.freeze({ x: -0.225, y: 0.79, z: 0 }),

  hipL: Object.freeze({ x: 0.115, y: 0.9, z: 0 }),
  kneeL: Object.freeze({ x: 0.115, y: 0.48, z: 0 }),
  ankleL: Object.freeze({ x: 0.12, y: 0.08, z: 0 }),
  footL: Object.freeze({ x: 0.19, y: 0.04, z: 0.155 }),
  hipR: Object.freeze({ x: -0.115, y: 0.9, z: 0 }),
  kneeR: Object.freeze({ x: -0.115, y: 0.48, z: 0 }),
  ankleR: Object.freeze({ x: -0.12, y: 0.08, z: 0 }),
  footR: Object.freeze({ x: -0.19, y: 0.04, z: 0.155 }),
});

/** Высота сетки в метрах: от подошвы (0.04) до макушки (1.62). */
export const SKELETON_HEIGHT_METERS = 1.62;

/** Узлы сетки в единицах редактора (Studio units) — как в Rephlexia. */
const nodes = Object.freeze(
  Object.fromEntries(
    Object.entries(STUDIO_RIG.nodes).map(([id, node]) => [id, Object.freeze({ ...node, ...point(
      SKELETON_METER_POSITIONS[id].x,
      SKELETON_METER_POSITIONS[id].y,
      SKELETON_METER_POSITIONS[id].z,
    ) })]),
  ),
);

/** Позы в единицах редактора: цели узлов, к которым тянет IK. */
const poses = Object.freeze({
  relaxed: Object.freeze({ label: 'Расслабленная', changes: Object.freeze({}) }),
  a_pose: Object.freeze({
    label: 'A-поза',
    changes: Object.freeze({
      shoulderL: point(0.225, 1.43), elbowL: point(0.37, 1.31), wristL: point(0.5, 1.13), handL: point(0.56, 1.08),
      shoulderR: point(-0.225, 1.43), elbowR: point(-0.37, 1.31), wristR: point(-0.5, 1.13), handR: point(-0.56, 1.08),
    }),
  }),
  tpose: Object.freeze({
    label: 'T-поза',
    changes: Object.freeze({
      shoulderL: point(0.225, 1.43), elbowL: point(0.43, 1.43), wristL: point(0.63, 1.43), handL: point(0.72, 1.43),
      shoulderR: point(-0.225, 1.43), elbowR: point(-0.43, 1.43), wristR: point(-0.63, 1.43), handR: point(-0.72, 1.43),
    }),
  }),
});

export const BUILTIN_CAPSULE_RIG = Object.freeze({
  nodes,
  bones: STUDIO_RIG.bones,
  poses,
});

export default BUILTIN_CAPSULE_RIG;
