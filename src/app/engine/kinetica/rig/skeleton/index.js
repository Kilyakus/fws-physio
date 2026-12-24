// Сетка скелета Spring IK — часть библиотеки, а не проекта-хоста.
//
// Что здесь лежит:
//   studio-rig.js            — 21 узел приложения (подписи, группы, массы, позы)
//   builtin-capsule-rig.js   — те же 21 узел в метрах (пивоты рэгдолла)
//   rig-nodes.js             — поиск костей модели, описание скелета для движка
//
// Благодаря этому библиотеке не нужен «скелет снаружи»: у неё есть свой, и
// любой проект получает его вместе с движком.
export { STUDIO_RIG, default as STUDIO_RIG_DEFAULT } from './studio-rig.js';
export {
  BUILTIN_CAPSULE_RIG,
  FALLBACK_GROUP_SCALE,
  LOCAL_UNITS_PER_METER,
  SCENE_UNITS_PER_METER,
  SKELETON_HEIGHT_METERS,
  SKELETON_METER_POSITIONS,
} from './builtin-capsule-rig.js';
export {
  SKELETON_BONES,
  SKELETON_GROUP_COLORS,
  SKELETON_GROUP_ORDER,
  SKELETON_NODE_IDS,
  VRM_HUMANOID_NODES,
  describeSkeleton,
  markAsBone,
  resolveBoneMapByNames,
  resolveBoneMapFromHumanoid,
  resolvePoseChanges,
  resolveSkeletonBones,
  skeletonGroupColor,
  tokeniseBoneName,
} from './rig-nodes.js';
