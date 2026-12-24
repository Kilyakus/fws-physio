export { DEFAULT_LIMIT, DEG, JOINT_LIMITS, limitFor, limitRad } from './joint-limits.js';

// Какие узлы скелета образуют какой сустав. prox — сегмент со стороны тела,
// dist — сегмент «наружу». По ним считаются и частицы (ragdoll), и проверки.
const both = (joint, prox, pivot, dist) => ([
  { joint, side: 'L', prox: `${prox}L`, pivot: `${pivot}L`, dist: `${dist}L` },
  { joint, side: 'R', prox: `${prox}R`, pivot: `${pivot}R`, dist: `${dist}R` }
]);

// Узлы частиц в этом скелете: hip → knee → ankle → foot (=носок) и
// shoulder → elbow → wrist → hand (=ладонь). Отдельного узла «палец» нет,
// поэтому «toe» и «hand» из таблицы применяются только к костям (у них свой
// предел сгиба), а на частицах их держат соседние суставы.
export const JOINTS = [
  // Ноги
  ...both('hip', 'root', 'hip', 'knee'),
  ...both('knee', 'hip', 'knee', 'ankle'),
  ...both('ankle', 'knee', 'ankle', 'foot'),
  // Руки
  ...both('shoulder', 'chest', 'shoulder', 'elbow'),
  ...both('elbow', 'shoulder', 'elbow', 'wrist'),
  ...both('wrist', 'elbow', 'wrist', 'hand'),
  // Корпус
  { joint: 'waist', side: 'M', prox: 'root', pivot: 'waist', dist: 'chest' },
  { joint: 'chest', side: 'M', prox: 'waist', pivot: 'chest', dist: 'neck' },
  { joint: 'neck', side: 'M', prox: 'chest', pivot: 'neck', dist: 'head' },
  { joint: 'root', side: 'M', prox: 'waist', pivot: 'root', dist: 'hipL' }
];
