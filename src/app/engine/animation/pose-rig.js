// MapPoseRig and humanoid slot mapping adapted from Morphia.
import * as THREE from "three";

export const CORE_BONES = [
  "hips",
  "spine",
  "chest",
  "upperChest",
  "neck",
  "head",
  "leftShoulder",
  "rightShoulder",
  "leftUpperArm",
  "rightUpperArm",
  "leftLowerArm",
  "rightLowerArm",
  "leftHand",
  "rightHand",
  "leftUpperLeg",
  "rightUpperLeg",
  "leftLowerLeg",
  "rightLowerLeg",
  "leftFoot",
  "rightFoot",
];

const _rootQ = new THREE.Quaternion();
const _parentQ = new THREE.Quaternion();
const _rel = new THREE.Quaternion();
const _target = new THREE.Quaternion();
const _euler = new THREE.Euler();

const DEG = THREE.MathUtils.degToRad;

/** Translate hips in root-local coordinates; no physical root motion. */
function applyHipOffset(rig, root, offset) {
  if (!offset?.every(Number.isFinite)) return;
  const node = rig.bones?.get('hips') ?? rig.vrm?.humanoid?.getNormalizedBoneNode('hips');
  const rest = rig.restPositions?.get('hips');
  if (!node?.parent || !rest) return;
  root.updateWorldMatrix(true,false); node.parent.updateWorldMatrix(true,false);
  const a=node.parent.worldToLocal(root.localToWorld(new THREE.Vector3()));
  const b=node.parent.worldToLocal(root.localToWorld(new THREE.Vector3(...offset)));
  node.position.copy(rest).add(b.sub(a)); node.updateWorldMatrix(false,true);
}

const normalizeBoneName = (name) =>
  String(name)
    .toLowerCase()
    .replace(/[\s._:-]+/g, "");

/** Имена костей скелета AnimeBase и родственных FBX-ригов (уже нормализованные). */
export const MODEL_BONE_ALIASES = {
  hips: ["hips", "pelvis", "bip01pelvis"],
  spine: ["spine", "spine1", "abdomen"],
  chest: ["upperchest", "lowerchest", "chest", "spine2"],
  neck: ["neck", "neck1"],
  head: ["head"],
  leftShoulder: ["leftshoulder", "shoulderl", "claviclel"],
  rightShoulder: ["rightshoulder", "shoulderr", "clavicler"],
  leftUpperArm: ["leftupperarm", "upperarml"],
  rightUpperArm: ["rightupperarm", "upperarmr"],
  leftLowerArm: ["leftlowerarm", "forearml", "lowerarml"],
  rightLowerArm: ["rightlowerarm", "forearmr", "lowerarmr"],
  leftHand: ["lefthand", "handl", "wristl"],
  rightHand: ["righthand", "handr", "wristr"],
  leftUpperLeg: ["leftupperleg", "thighl", "upperlegl"],
  rightUpperLeg: ["rightupperleg", "thighr", "upperlegr"],
  leftLowerLeg: ["leftlowerleg", "shinl", "calfl", "lowerlegl"],
  rightLowerLeg: ["rightlowerleg", "shinr", "calfr", "lowerlegr"],
  leftFoot: ["leftfoot", "footl", "anklel"],
  rightFoot: ["rightfoot", "footr", "ankler"],
  // Носки нужны гардеробу: по вектору «лодыжка → носок» плагин обуви
  // строит систему координат стопы и переносит кроссовки на любую модель.
  leftToes: ["lefttoes", "toesl", "toesleft", "toel"],
  rightToes: ["righttoes", "toesr", "toesright", "toer"],
};

/**
 * Найти кости модели по таблице алиасов.
 *
 * У FBX-скелета AnimeBase каждая кость продублирована одноимённым ребёнком
 * (Hips → Hips → spine …), а деформируют модель обе ветви. Поза ставится
 * **внешней** кости (минимальная глубина): внутренняя наследует её поворот,
 * поэтому смещения IK и поза не конфликтуют.
 */
export function resolveModelBones(root) {
  if (!root) return null;
  const depth = new Map();
  const collect = (node, level) => {
    depth.set(node, level);
    for (const child of node.children) collect(child, level + 1);
  };
  collect(root, 0);

  // Скелетные слоты — только кости. У AnimeBase меши названы так же, как
  // кости, которыми они управляются: кожа головы `Head` (SkinnedMesh) и
  // волосы лежат рядом с костью `Head` (Bone), а traverse обходит меш раньше
  // кости. Меш в слоте `head` даёт мировую позицию в начале координат модели,
  // и камера «Запуска» наводится в пол вместо головы.
  const boneByName = new Map();
  const anyByName = new Map();
  const remember = (map, key, node) => {
    const previous = map.get(key);
    if (!previous || (depth.get(node) ?? 0) < (depth.get(previous) ?? 0)) map.set(key, node);
  };
  root.traverse((node) => {
    if (!node.name) return;
    const key = normalizeBoneName(node.name);
    if (node.isBone) remember(boneByName, key, node);
    else remember(anyByName, key, node);
  });
  // Именованный не-костью узел — последний шанс для нестандартных ригов,
  // где суставы сделаны обычными Object3D.
  const pick = (key) => boneByName.get(key) ?? anyByName.get(key);

  const bones = {};
  for (const [slot, aliases] of Object.entries(MODEL_BONE_ALIASES)) {
    for (const alias of aliases) {
      const node = pick(alias);
      if (node) {
        bones[slot] = node;
        break;
      }
    }
  }
  // Без таза и рук ставить позу бессмысленно — считаем, что скелет не найден.
  if (!bones.hips || !bones.leftUpperArm || !bones.rightUpperArm) return null;
  return bones;
}

export class MapPoseRig {
  /**
   * @param {THREE.Object3D} root корень модели (система координат аватара)
   * @param {Record<string, THREE.Object3D>} bones семантика → кость
   */
  constructor(root, bones) {
    this.root = root;
    this.bones = new Map(Object.entries(bones));
    this.rest = new Map();
    this.restPositions = new Map();
    for (const [name, node] of this.bones) {
      this.rest.set(name, node.quaternion.clone());
      this.restPositions.set(name,node.position.clone());
    }
    this.root.updateMatrixWorld(true);
    this.signs = {
      left: this.#measureSign("leftUpperArm", "leftLowerArm"),
      right: this.#measureSign("rightUpperArm", "rightLowerArm"),
    };
  }

  /** +1, если рука в rest-позе направлена в +X, иначе −1. */
  #measureSign(upper, lower) {
    const a = this.bones.get(upper);
    const b = this.bones.get(lower);
    if (!a || !b) return upper.startsWith("left") ? 1 : -1;
    this.root.getWorldQuaternion(_rootQ);
    _rootQ.invert();
    const pa = a.getWorldPosition(new THREE.Vector3()).applyQuaternion(_rootQ);
    const pb = b.getWorldPosition(new THREE.Vector3()).applyQuaternion(_rootQ);
    return Math.sign(pb.sub(pa).x) || (upper.startsWith("left") ? 1 : -1);
  }

  reset() {
    for (const [name, quat] of this.rest) {
      const node = this.bones.get(name);
      if (!node) continue;
      node.quaternion.copy(quat);
      if (name === 'hips') node.position.copy(this.restPositions.get(name));
      node.updateMatrixWorld(true);
    }
  }

  setBone(name, [x = 0, y = 0, z = 0]) {
    const node = this.bones.get(name);
    const rest = this.rest.get(name);
    if (!node || !rest || !node.parent) return false;

    this.root.getWorldQuaternion(_rootQ).invert();
    node.parent.getWorldQuaternion(_parentQ);
    _rel.copy(_rootQ).multiply(_parentQ);

    _euler.set(DEG(x), DEG(y), DEG(z), "YXZ");
    _target.setFromEuler(_euler);

    node.quaternion
      .copy(_rel)
      .invert()
      .multiply(_target)
      .multiply(_rel)
      .multiply(rest);
    node.updateMatrixWorld(true);
    return true;
  }

  apply(pose) {
    this.reset();
    const bones = pose?.bones ?? {};
    for (const [name, angles] of Object.entries(bones)) {
      if (angles) this.setBone(name, angles);
    }
    applyHipOffset(this, this.root, pose?.offsets?.hips);
  }
}

/** Позный риг для не-VRM модели; null, если скелет не распознан. */
export function createModelPoseRig(root) {
  const bones = resolveModelBones(root);
  if (!bones) return null;
  return new MapPoseRig(root, bones);
}

