// Поиск узлов сетки на реальной модели.
//
// Сетка скелета (21 узел) абстрактна: `head`, `neck`, `chest`, … Чтобы движок
// крутил НАСТОЯЩИЕ кости, а не виртуальные точки, нужно отобразить узлы сетки
// на кости загруженной модели. Здесь два правила, оба перенесены из Rephlexia
// Studio:
//
//   1. Если модель отдаёт humanoid-описание (VRM/glTF), узлы берутся по
//      стандартным именам humanBones — это точное соответствие.
//   2. Иначе узлы ищутся по именам костей: разбор имени на токены
//      (mixamorig:LeftForeArm → left fore arm), алиасы на каждый узел и
//      штраф за лишние слова. Так работают любые FBX-риги, включая
//      Auto-Rig Pro, Mixamo и biped.
//
// Возвращается готовая карта `{ [nodeId]: Object3D }`, которую принимает
// `SpringRig.attachSkeleton(THREE, boneMap, bodyRoot)`.
import {
  BUILTIN_CAPSULE_RIG,
  LOCAL_UNITS_PER_METER,
  SKELETON_HEIGHT_METERS,
  SKELETON_METER_POSITIONS,
} from './builtin-capsule-rig.js';
import STUDIO_RIG from './studio-rig.js';

/** Канонический порядок узлов сетки. */
export const SKELETON_NODE_IDS = Object.freeze(Object.keys(STUDIO_RIG.nodes));

/** Связи сетки: 20 сегментов, по ним считаются коллизии и рисуется скелет. */
export const SKELETON_BONES = STUDIO_RIG.bones;

/** Цвета групп узлов (как в редакторе Rephlexia). */
export const SKELETON_GROUP_COLORS = Object.freeze({
  'Голова': 0xd89cdd,
  'Корпус': 0xaaa0ff,
  'Левая рука': 0xefc778,
  'Правая рука': 0x7ed7be,
  'Левая нога': 0xefad96,
  'Правая нога': 0x86c6df,
  '__default__': 0xafa6ff,
});

/** Порядок групп — от головы к ногам, как в дереве скелета. */
export const SKELETON_GROUP_ORDER = Object.freeze([
  'Голова',
  'Корпус',
  'Левая рука',
  'Правая рука',
  'Левая нога',
  'Правая нога',
]);

/** Цвет группы узла. */
export function skeletonGroupColor(group) {
  return SKELETON_GROUP_COLORS[group] ?? SKELETON_GROUP_COLORS.__default__;
}

/**
 * Стандартные имена humanoid → узлы сетки (first match wins).
 *
 * Плечо сетки — корень ПЛЕЧА, а не ключица: у узла `shoulder` предел конуса
 * 165°, он рассчитан на плечевой сустав. Ключица отдельным узлом не нужна.
 */
export const VRM_HUMANOID_NODES = Object.freeze({
  root: ['hips'],
  waist: ['spine'],
  chest: ['upperChest', 'chest', 'spine'],
  neck: ['neck'],
  head: ['head'],
  shoulderL: ['leftUpperArm', 'leftShoulder'],
  elbowL: ['leftLowerArm'],
  wristL: ['leftHand'],
  handL: ['leftMiddleProximal', 'leftMiddleDistal', 'leftHand'],
  shoulderR: ['rightUpperArm', 'rightShoulder'],
  elbowR: ['rightLowerArm'],
  wristR: ['rightHand'],
  handR: ['rightMiddleProximal', 'rightMiddleDistal', 'rightHand'],
  hipL: ['leftUpperLeg'],
  kneeL: ['leftLowerLeg'],
  ankleL: ['leftFoot'],
  footL: ['leftToes'],
  hipR: ['rightUpperLeg'],
  kneeR: ['rightLowerLeg'],
  ankleR: ['rightFoot'],
  footR: ['rightToes'],
});

/**
 * Алиасы имён костей для FBX/импортированных ригов (в порядке приоритета).
 * Токен `l`/`r` (или left/right) в имени уже отделён при разборе.
 */
const BONE_ALIASES = Object.freeze({
  head: [['head'], ['skull']],
  neck: [['neck']],
  chest: [['upper', 'chest'], ['upperchest'], ['chest'], ['thorax'], ['spine', '3'], ['spine3'], ['spine', '2'], ['spine2']],
  waist: [['waist'], ['lower', 'back'], ['lowerback'], ['abdomen'], ['stomach'], ['spine', '1'], ['spine1'], ['spine']],
  root: [['hips'], ['pelvis'], ['root'], ['sacrum'], ['hip']],
  shoulder: [['upper', 'arm'], ['upperarm'], ['arm'], ['shoulder'], ['clavicle'], ['collar']],
  elbow: [['elbow'], ['fore', 'arm'], ['forearm'], ['lower', 'arm'], ['lowerarm'], ['ulna']],
  wrist: [['wrist'], ['carpal'], ['hand'], ['palm']],
  hand: [['palm'], ['hand'], ['mid', '1'], ['mid1'], ['middle'], ['finger'], ['index'], ['thumb']],
  hip: [['thigh'], ['upper', 'leg'], ['upperleg'], ['up', 'leg'], ['upleg'], ['femur'], ['leg']],
  knee: [['knee'], ['shin'], ['lower', 'leg'], ['lowerleg'], ['calf']],
  ankle: [['ankle'], ['heel'], ['foot']],
  foot: [['ball'], ['toe', '3'], ['toe3'], ['toe'], ['metatarsal'], ['foot']],
});

const PREFIX_TOKENS = new Set(['mixamorig', 'armature', 'skeleton', 'joint', 'bone', 'def', 'rig', 'bip', 'edo']);
const SIDE_TOKENS = new Set(['left', 'right', 'l', 'r']);

/** Разбор имени кости на токены + сторона. */
export function tokeniseBoneName(value) {
  const expanded = String(value || '')
    .replace(/mixamorig\s*[:|]/gi, ' ')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([0-9])([LR])(?=[A-Z])/g, '$1 $2 ')
    .replace(/([LR])(?=[A-Z])/g, '$1 ')
    .toLowerCase();
  const tokens = expanded.split(/[^a-z0-9]+/).filter(Boolean);
  const hasLeft = tokens.includes('left') || tokens.includes('l');
  const hasRight = tokens.includes('right') || tokens.includes('r');
  const side = hasLeft !== hasRight ? (hasLeft ? 'L' : 'R') : null;
  // В конце имени сторона тоже может стоять слитно: «thigh_L», «ShinR».
  const tail = /[_\-. ]?([lr])$/.exec(String(value || '').trim());
  const coreTokens = tokens.filter((token) => {
    if (SIDE_TOKENS.has(token) || PREFIX_TOKENS.has(token)) return false;
    if (/^bip\d*$/.test(token) || /^bone\d*$/.test(token) || /^joint\d*$/.test(token)) return false;
    return true;
  });
  return {
    tokens,
    side: side ?? (tail ? tail[1].toUpperCase() : null),
    coreTokens,
    core: coreTokens.join(''),
  };
}

function aliasMatch(info, alias) {
  const parts = (Array.isArray(alias) ? alias : String(alias).split(/\s+/).filter(Boolean)).map(String);
  if (!parts.length) return false;
  if (parts.every((part) => info.coreTokens.includes(part))) return true;
  return info.core.includes(parts.join(''));
}

function aliasRank(info, aliases) {
  let best = Infinity;
  aliases.forEach((alias, index) => {
    if (!aliasMatch(info, alias)) return;
    const parts = (Array.isArray(alias) ? alias : [alias]).map(String);
    const exactPenalty = info.core === parts.join('') ? 0 : 12;
    const extraPenalty = Math.min(30, Math.max(0, info.coreTokens.length - parts.length) * 2);
    best = Math.min(best, index * 100 + exactPenalty + extraPenalty);
  });
  return best;
}

/**
 * Пометить узел как кость.
 *
 * Нормализованный скелет three-vrm состоит из обычных `Object3D`; движок ищет
 * звено мягкой цепи по флагу `isBone`. Флаг не ломает позинг: `humanoid.update()`
 * по-прежнему переносит повороты на родные кости модели.
 */
export function markAsBone(node) {
  if (!node || node.isBone === true) return node;
  try {
    Object.defineProperty(node, 'isBone', { value: true, configurable: true });
  } catch {
    /* у замороженного объекта флаг уже не поставить — считаем его костью */
  }
  return node;
}

function isBoneLike(value) {
  return Boolean(value && (value.isBone || value.type === 'Bone' || value.isObject3D));
}

function listBones(root, limit = 4000) {
  const bones = [];
  root?.traverse?.((node) => {
    if (bones.length >= limit) return;
    if (node?.isBone || node?.type === 'Bone') bones.push(node);
  });
  if (bones.length) return bones;
  // Риг без флагов `isBone` (некоторые glTF/OBJ-импорты): берём всё, что похоже
  // на сустав по имени, и всё, у чего есть дети.
  root?.traverse?.((node) => {
    if (bones.length >= limit) return;
    if (node && node !== root && (node.isObject3D ?? node.type)) bones.push(node);
  });
  return bones;
}

/** Карта узлов по humanoid-описанию (VRM). `null`, если humanoid пуст. */
export function resolveBoneMapFromHumanoid(humanoid) {
  if (!humanoid?.getNormalizedBoneNode) return null;
  const names = Object.keys(humanoid.humanBones ?? {});
  if (!names.length) return null;
  // Помечаем ВЕСЬ скелет: иначе цепь IK обрывается на первой непомеченной
  // кости (плечо не попало в карту — локоть остаётся один).
  for (const name of names) markAsBone(humanoid.getNormalizedBoneNode(name));
  const map = {};
  for (const [id, candidates] of Object.entries(VRM_HUMANOID_NODES)) {
    for (const name of candidates) {
      const node = humanoid.getNormalizedBoneNode(name);
      if (node) {
        map[id] = markAsBone(node);
        break;
      }
    }
  }
  return Object.keys(map).length ? map : null;
}

/**
 * Карта узлов по именам костей (FBX и любые риги без humanoid-описания).
 *
 * @param {object} root корень модели
 * @param {{ minNodes?: number }} [options]
 * @returns {Record<string, object>|null}
 */
export function resolveBoneMapByNames(root, { minNodes = 8 } = {}) {
  const bones = listBones(root);
  if (!bones.length) return null;
  const records = bones.map((bone) => ({ bone, info: tokeniseBoneName(bone.name) }));
  const map = {};
  for (const id of SKELETON_NODE_IDS) {
    const base = id.replace(/[LR]$/, '');
    const side = /[LR]$/.test(id) ? id.slice(-1) : null;
    const aliases = BONE_ALIASES[base];
    if (!aliases) continue;
    let best = null;
    for (const record of records) {
      if (!isBoneLike(record.bone)) continue;
      if (side && record.info.side && record.info.side !== side) continue;
      if (!side && record.info.side) continue;
      const rank = aliasRank(record.info, aliases);
      if (rank === Infinity) continue;
      if (!best || rank < best.rank) best = { rank, bone: record.bone };
    }
    if (best) map[id] = markAsBone(best.bone);
  }
  return Object.keys(map).length >= minNodes ? map : null;
}

/**
 * Универсальный поиск: сначала humanoid, потом имена костей.
 *
 * @param {object} root корень модели или объект с полем `humanoid`
 * @param {{ humanoid?: object }} [options]
 */
export function resolveSkeletonBones(root, { humanoid = null } = {}) {
  const viaHumanoid = resolveBoneMapFromHumanoid(humanoid ?? root?.vrm?.humanoid ?? null);
  const fromNames = resolveBoneMapByNames(root);
  if (viaHumanoid && fromNames) {
    // humanoid точнее: он и главный источник, а имена добивают недостающие
    // узлы (например, `hand` или `foot`, которых в humanBones может не быть).
    return { ...fromNames, ...viaHumanoid, source: 'humanoid+names' };
  }
  if (viaHumanoid) return { ...viaHumanoid, source: 'humanoid' };
  if (fromNames) return { ...fromNames, source: 'names' };
  return null;
}

/**
 * Описание скелета для `new SpringRig(character, …)`: узлы сетки, связи и позы.
 *
 * @param {Record<string, object>} boneMap карта узлов (см. resolveSkeletonBones)
 * @param {{ unitsPerMeter?: number, name?: string, skeleton?: object }} [options]
 *   unitsPerMeter — сколько единиц сцены в метре (1 для метрической сцены).
 */
export function describeSkeleton(boneMap = {}, { unitsPerMeter = 1, name = 'Скелет', skeleton = BUILTIN_CAPSULE_RIG } = {}) {
  const scale = Number.isFinite(unitsPerMeter) && unitsPerMeter > 0 ? unitsPerMeter : 1;
  const ids = SKELETON_NODE_IDS.filter((id) => boneMap?.[id]);
  const nodes = {};
  for (const id of ids) {
    const grid = skeleton.nodes[id] ?? STUDIO_RIG.nodes[id];
    const meters = SKELETON_METER_POSITIONS[id] ?? { x: 0, y: 0, z: 0 };
    nodes[id] = {
      label: grid?.label ?? id,
      group: grid?.group ?? 'Корпус',
      // Позиция сетки — запасная: `attachSkeleton` сразу заменит её мировыми
      // координатами настоящих костей. Нужна, пока кость не привязана.
      x: meters.x * scale,
      y: meters.y * scale,
      z: meters.z * scale,
    };
  }
  const bones = SKELETON_BONES.filter(([a, b]) => nodes[a] && nodes[b] && boneMap[a] !== boneMap[b]);
  return { name, nodes, bones, poses: skeleton.poses ?? BUILTIN_CAPSULE_RIG.poses, unitsPerMeter: scale };
}

/**
 * Цели позы в единицах сцены.
 *
 * Позы сетки заданы в единицах редактора (Studio units, 136.84 на метр) и
 * отмасштабированы под сцену проекта: 1 м → `unitsPerMeter` единиц сцены.
 */
export function resolvePoseChanges(poseName, { unitsPerMeter = 1, skeleton = BUILTIN_CAPSULE_RIG } = {}) {
  const pose = skeleton.poses?.[poseName];
  if (!pose) return {};
  const scale = (Number.isFinite(unitsPerMeter) && unitsPerMeter > 0 ? unitsPerMeter : 1) / LOCAL_UNITS_PER_METER;
  const changes = {};
  for (const [id, point] of Object.entries(pose.changes ?? {})) {
    changes[id] = { x: point.x * scale, y: point.y * scale, z: point.z * scale };
  }
  return changes;
}

/** Метрическая высота сетки для масштабирования поз под модель. */
export { SKELETON_HEIGHT_METERS, BUILTIN_CAPSULE_RIG };
