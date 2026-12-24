import {advanceSpring, contactDepth} from '../../../dynamics.js';
// Физика тряпичной куклы на РОДНЫХ костях FBX-модели.
//
// Никаких виртуальных координат и пересчёта позиций: крутятся настоящие кости
// скелета, поэтому кожу не растягивает — она деформируется штатным скиннингом.
//
// • IK (CCD) тянет схваченную точку к курсору поворотами костей-предков.
// • Ближние к захвату кости поворачиваются сильно, дальние — с сопротивлением.
// • Отпустили — пружина плавно возвращает повороты к позе покоя.
// • В Spring IK мировой тазовый якорь постоянен: перетаскивание меняет суставы,
//   а не переносит персонажа; вращение модели компенсируется внешним origin.

import {
  DEFAULT_JOINT_LIMITS,
  DEFAULT_LIMIT_SPEC,
  DEG,
  normalizeDefaultLimit,
  normalizeJointLimits,
} from '../config/spring-ik-limits.js';
import {
  DEFAULT_SPRING_IK_CONFIG,
  SPRING_IK_TUNINGS,
  clampTuning,
  resolveSpringIkConfig,
} from '../config/spring-ik-config.js';
import { chainWeight, clamp, segmentSegmentDistance } from '../math/spring-ik-math.js';

// Единичный кватернион для жёстких суставов (см. rigidJoints).
const IDENTITY_QUAT = { x: 0, y: 0, z: 0, w: 1 };

// Имя кости без служебных префиксов.
//
// Движок узнаёт роль кости по её имени, и проверки исторически были
// «с начала строки»: `^(hips|spine|chest|…)`. У FBX из Rephlexia кости так и
// называются — `Hips`, `UpperChest`, `LeftHand`. У VRM/glTF-моделей имя несёт
// префикс скелета: `Normalized_J_Bip_C_UpperChest`, `Normalized_J_Bip_L_Hand`,
// `mixamorig:LeftForeArm`. Без снятия префикса проверка «это корпус?» не
// срабатывала никогда, и цепь конечности уходила за плечо в позвоночник — IK
// принимался крутить таз вместо плеча, а позы-пресеты ставили руки не туда.
//
// Здесь снимаются группы префиксов (normalized/raw/def/bip/mixamorig) и
// одиночный маркер стороны или группы (`c`, `l`, `r`, `s`), после которого
// сразу идёт название части тела.
const BODY_PART_WORDS = '(hips|pelvis|hip|root|spine|waist|stomach|chest|neck|head|breast|shoulder|clavicle|collar|scapula|arm|hand|thumb|index|middle|ring|little|finger|thigh|shin|calf|leg|foot|toe|ball|knee|elbow|wrist|ankle)';

export function coreBoneName(name) {
  let value = String(name || '').toLowerCase().replace(/[^a-z]/g, '');
  let previous = '';
  while (value !== previous) {
    previous = value;
    value = value
      .replace(/^(normalized|raw|armature|skeleton|deform|def|bone|joint|rig|edit|bip|bip\d+|jbip|mixamorig|edo)/, '');
  }
  // Маркер стороны/группы: «cUpperChest», «lHand», «lLowerArm».
  const bodyStart = new RegExp(`^(upper|lower|mid|fore|hind|little|index|middle|ring|thumb)?${BODY_PART_WORDS}`);
  if (!bodyStart.test(value) && bodyStart.test(value.slice(1))) value = value.slice(1);
  return value;
}

// Роль кости по имени. Один предикат на всю библиотеку: раньше каждая функция
// заводила свою копию `norm`/`isTorso`, и проверки могли разъезжаться.
const boneRoleName = (bone) => coreBoneName(bone?.name);
// Корпус: до этих костей цепь конечности не доходит (иначе IK крутит позвоночник).
const TORSO_BONE_RE = /^(hips|pelvis|root|spine|waist|stomach|lowerchest|upperchest|chest|neck|head|breast)/;
const isTorsoBone = (bone) => TORSO_BONE_RE.test(boneRoleName(bone));

export class SpringRig {
  /**
   * @param {object} character описание скелета: { nodes, bones, ... }
   * @param {object} [options] настройки движка (см. spring-ik-config.js)
   * @param {object} [options.limits] таблица пределов суставов в градусах;
   *   по умолчанию — универсальная анатомия движка. Проект может передать
   *   свою (например, общую с физикой рэгдолла), чтобы кость и тела не спорили.
   */
  constructor(character, options = {}) {
    this.character = character;
    // Настройки можно передать плоско (stiffness, damping, …) или под ключом
    // config — второй вариант удобен, когда опции приходят из JSON.
    const overrides = {
      ...(options.config && typeof options.config === 'object' ? options.config : {}),
    };
    for (const key of Object.keys(DEFAULT_SPRING_IK_CONFIG)) {
      if (Object.prototype.hasOwnProperty.call(options, key)) overrides[key] = options[key];
    }
    // Пресеты поз настраиваются отдельно: их нет в DEFAULT_SPRING_IK_CONFIG,
    // поэтому плоские options.armDirections/armBends раньше просто терялись.
    for (const key of ['armDirections', 'armBends']) {
      if (Object.prototype.hasOwnProperty.call(options, key)) overrides[key] = options[key];
    }
    this.config = resolveSpringIkConfig(overrides);
    const config = this.config;
    this.THREE = null;
    this.bones = {};          // nodeId -> THREE.Bone (родные кости модели)
    this.bodyRoot = null;     // внешний объект модели
    this.bodyBase = null;     // позиция модели на момент загрузки / восстановления
    this.rootAnchorWorld = null; // мировая позиция кости «Таз / корень»
    this.pinBodyRoot = config.pinBodyRoot;  // Spring IK редактирует позу, не переносит персонажа

    this.nodes = {};
    for (const [id, source] of Object.entries(character.nodes)) {
      this.nodes[id] = {
        id,
        label: source.label,
        group: source.group,
        x: source.x || 0, y: source.y || 0, z: source.z || 0,
        vx: 0, vy: 0, vz: 0
      };
    }
    this.edges = character.bones.slice();

    // Настройки
    this.enabled = true;
    this.stiffness = config.stiffness;   // жёсткость возврата к позе
    this.damping = config.damping;       // демпфирование
    this.maxStep = config.maxStep;       // макс. поворот кости за шаг IK, радианы
    this.maxOffset = config.maxOffset;   // предел накопленного поворота кости
    // насколько сустав-шарнир может уходить в «неправильную» сторону
    this.hingeBackLimit = config.hingeBackLimit;
    this.collisionsEnabled = config.collisionsEnabled;
    this.limitsEnabled = config.limitsEnabled;
    // В тряпичной кукле пределы «жизни» (конус 0.4–1.9 рад) слишком тесные:
    // тело физически не может завалиться, пока таз может повернуться лишь на
    // 23°. Для падения конусы расширяются, а шарниры коленей/локтей остаются
    // анатомическими — переразгиба в падении тоже не бывает.
    this.freeLimits = config.freeLimits;
    this.relaxScale = config.relaxScale;   // темп доводки позы (см. _relax)
    // Анатомические пределы (радианы). flex — сгибание, back — переразгибание,
    // cone — общий предел для шаровых суставов.
    // Пределы суставов. По умолчанию — универсальная анатомия движка, но
    // проект может передать свою таблицу (options.limits), например общую с
    // физикой рэгдолла, чтобы кость и тела не спорили об амплитуде.
    // Сырая таблица (в градусах) нужна там, где предел считается от позы
    // покоя — например, для стопы с её собственной нейтралью.
    this.limitSpecs = options.limits || DEFAULT_JOINT_LIMITS;
    this.limits = normalizeJointLimits(this.limitSpecs);
    // Куда ставить руки в позах-пресетах и насколько гнуть локоть. Хост может
    // переопределить (options.armDirections / options.armBends) — у моделей с
    // другой анатомией «расслабленная» рука висит иначе.
    this.armDirections = {
      ...SpringRig.ARM_DIRECTIONS,
      ...(config.armDirections && typeof config.armDirections === 'object' ? config.armDirections : {}),
    };
    this.armBends = {
      ...SpringRig.ARM_BENDS,
      ...(config.armBends && typeof config.armBends === 'object' ? config.armBends : {}),
    };
    this.defaultLimit = normalizeDefaultLimit(options.defaultLimit || DEFAULT_LIMIT_SPEC);
    this.poseName = 'relaxed';

    // Вторичная инерция ограниченного набора authoring-костей (например,
    // грудь и ягодичные помощники). Это суставные пружины, не отдельные тела.
    this.secondaryPhysics = [];
    this.secondaryPhysicsByName = new Map();

    // Состояние
    this.rest = new Map();      // bone -> { quat, pos, worldPos }
    this.offset = new Map();    // bone -> THREE.Quaternion относительно позы
    this.vel = new Map();       // bone -> THREE.Vector3 (угловая скорость)
    this.poseOffset = new Map();// bone -> THREE.Quaternion цели позы
    this.hinge = new Map();     // bone -> THREE.Vector3 (локальная ось шарнира)
    this.colliders = [];        // сегменты тела для самоколлизии
    this.minPairDistance = config.minPairDistance; // допуск на касание
    // Арена: полуширина и запас до края — в единицах сцены. Значения по
    // умолчанию совпадают с Rephlexia (10 и 34 единицы), но метрическая сцена
    // задаёт свои (см. rules/arena.js), иначе запас в 34 «единицы» был бы
    // больше самой арены.
    this.unitsPerMeter = Number.isFinite(config.unitsPerMeter) && config.unitsPerMeter > 0
      ? config.unitsPerMeter
      : 1;
    this.arenaHalf = Number.isFinite(config.arenaHalf) ? config.arenaHalf : 0;
    this.arenaMarginTarget = Number.isFinite(config.arenaMarginTarget) ? config.arenaMarginTarget : 10;
    this.arenaMarginShift = Number.isFinite(config.arenaMarginShift) ? config.arenaMarginShift : 34;
    this.collisionBaseline = new Map(); // исходные касания в позе покоя

    this.dragNodeId = null;
    // Суставы, у которых нет собственного поворота: они жёстко наследуют
    // родителя. Так стопа не «живёт своей жизнью» и не ломает обувь.
    this.rigidJoints = new Set();
    // Суставы, у которых ограничен выкрут вокруг собственной оси (бедро не
    // должно «выворачиваться» наружу): bone -> предел в радианах.
    this.twistLimit = new Map();
    this.dragTarget = null;
    this.dragChain = null;
    this._limbLift = false;
    this._liftW = 0;
    this._liftHold = 0;
    this.bodyShift = [0, 0, 0];
    // Присед при ходьбе (отрицательное смещение таза вниз). Ставит его
    // мозг ходьбы, а движок плавно ведёт к цели, чтобы не было щелчков в
    // начале и конце шага.
    this.walkDip = 0;
    this.walkDipTarget = 0;
    this.bodyVel = [0, 0, 0];
    this.restWorld = {};
    this._tmp = null;
    this.sway = [0, 0, 0];
    // Нейтральные «состояния движения». Персонажной физики (регдолла,
    // равновесия, падения) в редакторе нет — флаги всегда «на полу, не в
    // воздухе», поэтому ветки, рассчитанные на падение, просто не срабатывают.
    this.motion = {
      mode: 'edit',
      airborne: false,
      liftIntent: false,
      hipHeight: 200,
      reach: 145,
      yaw: 0,
      dirty: false,
      legSegments: null,
      baseQuat: null,
      update() {},
      calibrate() {},
      commitStance() {},
      onRelease() {},
      getUp() {},
    };
    // Персонажной физики (регдолл, равновесие, вставание) в редакторе больше
    // нет: остались только манипуляции скелетом — IK, пружинный возврат,
    // пределы суставов и самоколлизия.
    this.idle = false;
    this.idleTime = 0;
    this._idleWeight = 0;
    this.onFall = null;
    this.onGetUp = null;

    // Пресет динамики можно задать сразу в опциях.
    if (options.tuning) {
      if (typeof options.tuning === 'string') this.applyTuning(options.tuning);
      else this.setTuning(options.tuning);
    }
  }

  // ---------- подключение настоящего скелета ----------
  attachSkeleton(THREE, boneMap, bodyRoot) {
    this.resetSecondaryPhysics();
    this.THREE = THREE;
    this.bones = boneMap;
    this.bodyRoot = bodyRoot || null;
    this.bodyBase = bodyRoot ? bodyRoot.position.clone() : null;
    this.rootAnchorWorld = null;
    this._tmp = {
      q: new THREE.Quaternion(),
      q2: new THREE.Quaternion(),
      v: new THREE.Vector3(),
      v2: new THREE.Vector3(),
      v3: new THREE.Vector3(),
      m: new THREE.Matrix4()
    };

    const allBones = new Set();
    for (const bone of Object.values(boneMap)) {
      let cur = bone;
      while (cur && cur.isBone) {
        allBones.add(cur);
        cur = cur.parent;
      }
    }
    this.rest.clear();
    this.offset.clear();
    this.vel.clear();
    this.poseOffset.clear();
    this.hinge.clear();
    for (const bone of allBones) {
      this.rest.set(bone, {
        quat: bone.quaternion.clone(),
        pos: bone.position.clone()
      });
      this.offset.set(bone, new THREE.Quaternion());
      this.vel.set(bone, new THREE.Vector3());
      this.poseOffset.set(bone, new THREE.Quaternion());
    }
    // Куда смотрели руки В ПОЗЕ ПРИВЯЗКИ (FBX). Нужно, чтобы 'auto'-режим
    // отличал «руки уже опущены» от T/A-позы: у настоящих персонажей поза
    // автора — та же, что показывает Rephlexia, и трогать её нельзя.
    this.restArmDir = {};
    for (const side of ['L', 'R']) {
      const up = this.bones[`shoulder${side}`];
      const wr = this.bones[`wrist${side}`] || this.bones[`hand${side}`];
      if (!up || !wr || !this.THREE) continue;
      const v = wr.getWorldPosition(new this.THREE.Vector3())
        .sub(up.getWorldPosition(new this.THREE.Vector3()));
      if (v.lengthSq() > 1e-8) this.restArmDir[side] = v.normalize().y;
    }
    this._buildHinges();
    this._buildTwistLimits();
    // Угол «голень — стопа» в позе покоя: у модели на каблуке он свой (≈120°),
    // и предел стопы считается от него, а не от человеческих 40…115°.
    this._buildRestAngles();
    this._buildColliders();
    this.refreshNodePositions();
    this.readRestWorld();
    this.calibrateCollisions();
    // Запоминаем мировую позицию таза сразу после загрузки модели.
    this.captureRootAnchorWorld();
    // Ориентация — строго из FBX: ловим её, пока модель ещё не наклонена.
    this.baseQuat = this.bodyRoot ? this.bodyRoot.quaternion.clone() : (this.THREE ? new this.THREE.Quaternion() : null);
    // «Спокойная» поза дышит сразу после запуска, без клика по кнопке позы.
    this.idle = this.poseName === 'relaxed';
  }

  // Снимаем мировую опору таза после загрузки или восстановления проекта.
  captureRootAnchorWorld() {
    const rootBone = this.bones?.root;
    if (!this.THREE || !rootBone) {
      this.rootAnchorWorld = null;
      return null;
    }
    this.bodyRoot?.parent?.updateWorldMatrix?.(true, false);
    this.bodyRoot?.updateMatrixWorld?.(true);
    this.rootAnchorWorld = rootBone.getWorldPosition(new this.THREE.Vector3());
    return this.rootAnchorWorld.clone();
  }

  // Удерживаем кость таза в сохранённой мировой точке, компенсируя вращение
  // внешней модели переносом её origin. Суставы при этом свободно вращаются.
  _applyPinnedBodyRoot() {
    if (!this.pinBodyRoot || !this.bodyRoot || !this.bodyBase) return;
    this.bodyRoot.parent?.updateWorldMatrix?.(true, false);
    this.bodyRoot.position.copy(this.bodyBase);
    this.bodyRoot.updateMatrixWorld(true);

    const rootBone = this.bones?.root;
    if (!rootBone || !this.rootAnchorWorld || !this.THREE) return;
    const parent = this.bodyRoot.parent;
    const currentWorld = rootBone.getWorldPosition(new this.THREE.Vector3());
    let correction;
    if (parent) {
      parent.updateWorldMatrix?.(true, false);
      const currentParent = parent.worldToLocal(currentWorld);
      const anchorParent = parent.worldToLocal(this.rootAnchorWorld.clone());
      correction = anchorParent.sub(currentParent);
    } else {
      correction = this.rootAnchorWorld.clone().sub(currentWorld);
    }
    this.bodyRoot.position.add(correction);
    this.bodyRoot.updateMatrixWorld(true);
  }

  _clearPinnedBodyMotion() {
    if (!this.pinBodyRoot) return;
    this.bodyShift?.fill(0);
    this.bodyVel?.fill(0);
    this.sway?.fill(0);
    this.walkDip = 0;
    this.walkDipTarget = 0;
    this._lastShift?.fill(0);
  }

  // Углы покоя для суставов-диапазонов (стопа). Считаются один раз, в позе
  // привязки: предел должен быть «столько-то градусов от своей нейтрали», а не
  // абсолютным числом — иначе у модели в обуви на каблуке (нейтраль 120°)
  // абсолютный предел 40…115° оказывается НИЖЕ самой позы покоя, и решатель
  // постоянно тянет носок к голени: в воздухе стопа «встаёт на цыпочки».
  _buildRestAngles() {
    const THREE = this.THREE;
    this.restAnkleAngle = {};
    if (!THREE) return;
    for (const side of ['L', 'R']) {
      const knee = this.bones[`knee${side}`];
      const ankle = this.bones[`ankle${side}`];
      const foot = this.bones[`foot${side}`];
      if (!knee || !ankle || !foot) continue;
      const u = knee.getWorldPosition(new THREE.Vector3())
        .sub(ankle.getWorldPosition(new THREE.Vector3()));
      const v = foot.getWorldPosition(new THREE.Vector3())
        .sub(ankle.getWorldPosition(new THREE.Vector3()));
      if (u.lengthSq() < 1e-8 || v.lengthSq() < 1e-8) continue;
      this.restAnkleAngle[side] = Math.acos(Math.max(-1, Math.min(1, u.normalize().dot(v.normalize()))));
    }
  }

  // Ближайшая кость-ПОТОМОК с реальной длиной.
  //
  // В FBX у каждой кости есть кость-обёртка с тем же именем и НУЛЕВОЙ длиной
  // (а у той — ещё одна). `children.find(c => c.isBone)` всегда возвращал
  // именно обёртку, а не настоящее сочленение: из-за этого ось колена/локтя
  // не находилась (`_buildHinges` не регистрировал ни одного шарнира), а
  // `_boneAxis` возвращал null — то есть предел выкрута бедра не работал
  // вообще, и в падении бёдра проворачивались вокруг своей оси на 180°.
  // Здесь идём не по первому ребёнку, а по ВСЕМ потомкам и берём ближайший,
  // у которого сегмент действительно имеет длину.
  _distalBone(bone) {
    const THREE = this.THREE;
    if (!THREE || !bone || !this.bones) return null;
    const from = bone.getWorldPosition(new THREE.Vector3());
    let best = null;
    let bestD = Infinity;
    for (const other of Object.values(this.bones)) {
      if (!other || other === bone) continue;
      let cur = other.parent;
      let isDescendant = false;
      for (let i = 0; i < 10 && cur; i += 1) {
        if (cur === bone) { isDescendant = true; break; }
        cur = cur.parent;
      }
      if (!isDescendant) continue;
      const d = from.distanceTo(other.getWorldPosition(new THREE.Vector3()));
      if (d > 1e-4 && d < bestD) { bestD = d; best = other; }
    }
    return best;
  }

  // Первая кость цепи с настоящей длиной сегмента. Кости-обёртки FBX стоят
  // ровно в точке родителя: их длина нулевая, и поворот такой кости ничего не
  // двигает — поэтому прицеливание/сгиб надо вешать на следующую за ней.
  _firstRealChainBone(chain) {
    const THREE = this.THREE;
    if (!THREE || !Array.isArray(chain)) return null;
    for (const bone of chain) {
      const parent = bone.parent;
      if (!parent) return bone;
      const a = bone.getWorldPosition(new THREE.Vector3());
      const b = parent.getWorldPosition(new THREE.Vector3());
      if (a.distanceTo(b) > 1e-3) return bone;
    }
    return chain[0] || null;
  }

  // Ближайшая кость-ПРЕДОК с реальной длиной (симметрично _distalBone).
  _proximalBone(bone) {
    const THREE = this.THREE;
    if (!THREE || !bone || !this.bones) return null;
    const to = bone.getWorldPosition(new THREE.Vector3());
    const mapped = new Set(Object.values(this.bones).filter(Boolean));
    // Идём ПО ИЕРАРХИИ и берём ближайшего mapped-предка. Раньше выбирался
    // пространственно ближайший предок, и у тонкорукой модели ближе к локтю
    // оказывался позвоночник (таз/пояс стоят на осевой линии, а плечо — в
    // стороне). Из-за этого шарнир локтя считался по диагонали «spine→локоть»,
    // и в Spring IK предплечья уводило внутрь, к тазу: поза выглядела
    // вывернутой. Обёртки нулевой длины (они стоят в той же точке) пропускаем.
    let hops = 0;
    for (let cur = bone.parent; cur && hops < 16; cur = cur.parent, hops += 1) {
      if (!mapped.has(cur)) continue;
      if (cur.getWorldPosition(new THREE.Vector3()).distanceTo(to) <= 1e-4) continue;
      return cur;
    }
    // Запасной путь — прежний поиск по расстоянию (иерархия не дала ответа).
    let best = null;
    let bestD = Infinity;
    for (const other of mapped) {
      if (other === bone) continue;
      let cur = bone.parent;
      let isAncestor = false;
      for (let i = 0; i < 16 && cur; i += 1) {
        if (cur === other) { isAncestor = true; break; }
        cur = cur.parent;
      }
      if (!isAncestor) continue;
      const d = to.distanceTo(other.getWorldPosition(new THREE.Vector3()));
      if (d > 1e-4 && d < bestD) { bestD = d; best = other; }
    }
    return best;
  }

  // Пределы скрутки — из той же таблицы анатомии (JOINT_LIMITS[*].twist).
  // Ось считается ОДИН раз, в позе привязки, и кэшируется в userData кости.
  _buildTwistLimits() {
    this.twistLimit.clear();
    for (const [id, bone] of Object.entries(this.bones || {})) {
      if (!bone) continue;
      const lim = this._limitsFor(bone);
      if (!lim || !Number.isFinite(lim.twist)) continue;
      // Кость, висящая на не-кости (таз на Armature), скруткой не ограничена:
      // её «родитель» — весь мир, и предел стал бы пределом поворота тела.
      if (!this._proximalBone(bone)) continue;
      const axis = this._boneAxis(bone);
      if (!axis) continue;
      this.twistLimit.set(bone, lim.twist);
    }
    void 0;
  }

  // Ось «шарнира» для локтя/колена: нормаль к плоскости кости в позе покоя,
  // чтобы сустав не выворачивался поперёк.
  _buildHinges() {
    const THREE = this.THREE;
    const v1 = new THREE.Vector3();
    const v2 = new THREE.Vector3();
    // «Вперёд» персонажа — по носку левой стопы. Нужен, когда сустав в позе
    // покоя прямой и нормаль плоскости кости нулевая.
    //
    // Запасной вариант — оси ТЕЛА, а не мировая ось: у повёрнутого персонажа
    // мировой +Z смотрел совсем в другую сторону, и анатомическая ось локтя
    // получалась поперёк тела (рука гнулась вбок). Раньше в запасное значение
    // попадал именно мировой (0,0,1), потому что у моделей, где узел лодыжки и
    // носок — одна и та же кость, вектор «носок − лодыжка» нулевой.
    const forward = new THREE.Vector3(0, 0, 1);
    const ankBone = this.bones.ankleL;
    const toeBone = this.bones.footL;
    if (ankBone && toeBone && ankBone !== toeBone) {
      const f = toeBone.getWorldPosition(v1).sub(ankBone.getWorldPosition(v2)).setY(0);
      if (f.lengthSq() > 1e-6) forward.copy(f.normalize());
    }
    if (ankBone === toeBone || forward.lengthSq() < 1e-6) {
      const up = new THREE.Vector3(0, 1, 0);
      const lat = new THREE.Vector3(1, 0, 0);
      const rootBone = this.bones.root;
      const neckBone = this.bones.neck || this.bones.chest;
      if (rootBone && neckBone) {
        const u2 = neckBone.getWorldPosition(v1).sub(rootBone.getWorldPosition(v2));
        if (u2.lengthSq() > 1e-6) up.copy(u2.normalize());
      }
      const leftShoulder = this.bones.shoulderL;
      const shR = this.bones.shoulderR;
      if (leftShoulder && shR) {
        const l2 = leftShoulder.getWorldPosition(v1).sub(shR.getWorldPosition(v2)).setY(0);
        if (l2.lengthSq() > 1e-6) lat.copy(l2.normalize());
      }
      const bodyForward = new THREE.Vector3().crossVectors(lat, up);
      if (bodyForward.lengthSq() > 1e-6) forward.copy(bodyForward.normalize());
    }
    // mode: 'back' — сгиб уводит конечность назад (колено), 'front' — вперёд (локоть).
    // В FBX вокруг настоящих костей есть кости-обёртки с тем же именем и
    // НУЛЕВОЙ длиной. Раньше из-за них `_buildHinges` вообще ничего не
    // регистрировал (ось колена/локтя не находилась), и эти суставы
    // выкручивались без ограничений — отсюда вывернутые колени и стопы.
    // Теперь шагаем по иерархии, пока не найдём сегмент реальной длины.
    // Шаг по иерархии не работал: настоящая дочерняя кость — СОСЕД обёртки
    // нулевой длины, а не её потомок, поэтому спуск уходил в обёртки и шарнир
    // не регистрировался вовсе (ось колена/локтя отсутствовала). Теперь оба
    // соседа ищутся по всем потомкам/предкам с реальной длиной сегмента.
    const realChild = (bone) => this._distalBone(bone);
    const realParent = (bone) => this._proximalBone(bone);
    void v1; void v2;
    const HINGES = { kneeL: 'back', kneeR: 'back', elbowL: 'front', elbowR: 'front' };
    for (const [nodeId, mode] of Object.entries(HINGES)) {
      const bone = this.bones[nodeId];
      if (!bone) continue;
      const parent = realParent(bone);
      if (!parent) continue;
      const child = realChild(bone);
      if (!child) continue;
      const u = bone.getWorldPosition(v1.clone()).sub(parent.getWorldPosition(v2.clone()));
      if (u.lengthSq() < 1e-8) continue;
      u.normalize();
      const v = child.getWorldPosition(new THREE.Vector3())
        .sub(bone.getWorldPosition(new THREE.Vector3()));
      if (v.lengthSq() < 1e-8) continue;
      v.normalize();
      // Естественная ось: нормаль плоскости сустава. Положительный поворот
      // вокруг неё СГИБАЕТ сустав (именно так заданы пределы flex/back).
      let axisWorld = new THREE.Vector3().crossVectors(u, v);
      // Слишком острый угол между звеньями — плоскость сустава не определена,
      // берём анатомическую ось. Порог по СИНУСУ угла: у почти прямого сустава
      // нормаль плоскости крошечная и шумная (у нашей модели она давала ось
      // вдоль ноги — колено и локоть «гнулись» вбок).
      if (axisWorld.length() < 0.35) {
        // Плоскость сустава не определена (звенья почти на одной линии), и её
        // нормаль шумная: у нашей модели такая «ось» шла вдоль ноги, и колено
        // с локтем гнулись вбок. Берём анатомическую ось — поперечная к
        // направлению кости и к «вперёд» персонажа.
        axisWorld = mode === 'back'
          ? new THREE.Vector3().crossVectors(forward, u)
          : new THREE.Vector3().crossVectors(u, forward);
        if (axisWorld.length() < 0.2) {
          // Кость смотрит ровно вперёд/назад — остаётся только поперечная ось
          // тела (вбок от корпуса).
          const lateral = new THREE.Vector3(1, 0, 0);
          const latL = this.bones.shoulderL;
          const latR = this.bones.shoulderR;
          if (latL && latR) {
            const across = latL.getWorldPosition(new THREE.Vector3())
              .sub(latR.getWorldPosition(new THREE.Vector3())).setY(0);
            if (across.lengthSq() > 1e-6) lateral.copy(across.normalize());
          }
          axisWorld.copy(lateral);
        }
      }
      if (axisWorld.lengthSq() < 1e-8) continue;
      axisWorld.normalize();
      const parentWorldQuat = parent.getWorldQuaternion(new THREE.Quaternion());
      const axisLocal = axisWorld.clone().applyQuaternion(parentWorldQuat.clone().invert()).normalize();
      this.hinge.set(bone, axisLocal);
    }
  }

  _buildColliders() {
    const radiusOf = (id) => {
      if (id === 'head') return 15;
      if (id === 'neck') return 7;
      if (id === 'chest') return 13;
      if (id === 'waist') return 12;
      if (id === 'root') return 13;
      if (/^shoulder/.test(id)) return 8;
      if (/^elbow/.test(id)) return 7;
      if (/^wrist/.test(id)) return 6;
      if (/^hand/.test(id)) return 6;
      if (/^hip/.test(id)) return 9;
      if (/^knee/.test(id)) return 7;
      if (/^ankle/.test(id)) return 6;
      return 6;
    };
    // Радиусы заданы для модели высотой ~380 ед.; для другого масштаба
    // пересчитываем пропорционально, иначе коллизия «срабатывает» всегда.
    const THREE = this.THREE;
    let span = 0;
    if (THREE) {
      const box = new THREE.Box3();
      for (const bone of Object.values(this.bones)) box.expandByPoint(bone.getWorldPosition(new THREE.Vector3()));
      const size = box.getSize(new THREE.Vector3());
      span = Math.max(size.x, size.y, size.z);
    }
    this.colliderScale = span > 1 ? span / 380 : 1;

    this.colliders = this.edges
      .filter(([a, b]) => this.bones[a] && this.bones[b])
      .map(([a, b]) => ({
        a, b,
        ra: radiusOf(a) * this.colliderScale,
        rb: radiusOf(b) * this.colliderScale
      }));
    // Пары, которые проверяем: не соседние по скелету.
    const adjacency = {};
    for (const id of Object.keys(this.nodes)) adjacency[id] = new Set([id]);
    for (const [a, b] of this.edges) { adjacency[a].add(b); adjacency[b].add(a); }
    // Проверяем все пары сегментов, КРОМЕ смежных (у них общий сустав —
    // они всегда «пересекаются»). Рука против корпуса проверяется.
    this.colliderPairs = [];
    for (let i = 0; i < this.colliders.length; i += 1) {
      for (let j = i + 1; j < this.colliders.length; j += 1) {
        const c1 = this.colliders[i];
        const c2 = this.colliders[j];
        const sharedJoint = c1.a === c2.a || c1.a === c2.b || c1.b === c2.a || c1.b === c2.b;
        if (sharedJoint) continue;
        // Ключица и голова/шея анатомически соседствуют: поднятая рука всегда
        // «пересекает» голову на пару единиц. Это не проникновение, а нормальная
        // поза — раньше эта пара гасила поворот плеча КАЖДЫЙ кадр, и подъём за
        // кисть выглядел как тряска (плечо схлопывалось и восстанавливалось).
        // Сама рука (upper_arm) от головы по-прежнему защищена.
        const sc = new Set([c1.a, c1.b]);
        const hd = new Set([c2.a, c2.b]);
        const nearHead = (s1, s2) => (s1.has('head') || s1.has('neck'))
          && (s2.has('shoulderL') || s2.has('shoulderR'));
        if (nearHead(sc, hd) || nearHead(hd, sc)) continue;
        this.colliderPairs.push([i, j]);
      }
    }
    void adjacency;
  }

  // Мировые точки сегмента — из фактических позиций костей.
  _segWorld(id, out) {
    const bone = this.bones[id];
    if (!bone) return null;
    return bone.getWorldPosition(out);
  }

  // Проверка самоколлизии: возвращает {depth, a, b} худшего пересечения или null.
  checkCollision(allowed = null) {
    if (!this.collisionsEnabled || !this.THREE) return null;
    const THREE = this.THREE;
    const pts = this._colPts || (this._colPts = new Map());
    for (const c of this.colliders) {
      for (const id of [c.a, c.b]) {
        const bone = this.bones[id];
        if (!bone) continue;
        const p = pts.get(id) || new THREE.Vector3();
        bone.getWorldPosition(p);
        pts.set(id, p);
      }
    }
    let worst = null;
    for (const [i, j] of this.colliderPairs) {
      const c1 = this.colliders[i];
      const c2 = this.colliders[j];
      const p1 = pts.get(c1.a), p2 = pts.get(c1.b);
      const p3 = pts.get(c2.a), p4 = pts.get(c2.b);
      if (!p1 || !p2 || !p3 || !p4) continue;
      const d = this._segSegDistance(p1, p2, p3, p4);
      const r = Math.max(c1.ra, c1.rb) + Math.max(c2.ra, c2.rb);
      // В позе покоя части тела могут соприкасаться (бёдра, руки у корпуса) —
      // это исходный допуск, а не проникновение.
      const key = `${i}:${j}`;
      if (this.neutralPairs.has(key)) continue;
      const base = this.collisionBaseline.get(key) ?? 0;
      const depth = contactDepth(r, d, base);
      if (depth > this.minPairDistance && (!worst || depth > worst.depth)) {
        worst = { depth, a: c1.a, b: c2.a, pair: `${c1.a}-${c1.b} / ${c2.a}-${c2.b}` };
      }
    }
    return worst;
  }

  // Запоминаем исходные «наложения» сегментов в текущей позе — они допустимы.
  calibrateCollisions(fromPositions = null) {
    if (!this.THREE) return;
    const THREE = this.THREE;
    const pts = new Map();
    for (const c of this.colliders) {
      for (const id of [c.a, c.b]) {
        if (pts.has(id)) continue;
        const bone = this.bones[id];
        if (!bone) continue;
        if (fromPositions && fromPositions[id]) {
          pts.set(id, new THREE.Vector3(fromPositions[id].x, fromPositions[id].y, fromPositions[id].z));
        } else {
          pts.set(id, bone.getWorldPosition(new THREE.Vector3()));
        }
      }
    }
    this.collisionBaseline = new Map();
    this.neutralPairs = new Set();
    for (const [i, j] of this.colliderPairs) {
      const c1 = this.colliders[i];
      const c2 = this.colliders[j];
      const p1 = pts.get(c1.a), p2 = pts.get(c1.b);
      const p3 = pts.get(c2.a), p4 = pts.get(c2.b);
      if (!p1 || !p2 || !p3 || !p4) continue;
      const d = this._segSegDistance(p1.clone(), p2.clone(), p3.clone(), p4.clone());
      const r = Math.max(c1.ra, c1.rb) + Math.max(c2.ra, c2.rb);
      const overlap = r - d;
      this.collisionBaseline.set(`${i}:${j}`, Math.max(0, overlap));
      // Пары, которые уже сильно наложены в позе покоя (бёдра рядом, руки у
      // корпуса), физически не развести — для них коллизию не проверяем.
      if (overlap > 3) this.neutralPairs.add(`${i}:${j}`);
    }
  }

  _segSegDistance(p1, q1, p2, q2) {
    // Математика — в spring-ik-math.js: чистые {x,y,z}, без аллокаций.
    return segmentSegmentDistance(p1, q1, p2, q2);
  }

  readRestWorld() {
    const THREE = this.THREE;
    this.restWorld = {};
    for (const [nodeId, bone] of Object.entries(this.bones)) {
      const p = bone.getWorldPosition(new THREE.Vector3());
      this.restWorld[nodeId] = { x: p.x, y: p.y, z: p.z };
    }
  }

  // ---------- координаты узлов = фактические позиции костей ----------
  refreshNodePositions() {
    if (!this.THREE) return;
    const THREE = this.THREE;
    const prev = this._prevWorld || (this._prevWorld = {});
    for (const [nodeId, bone] of Object.entries(this.bones)) {
      const node = this.nodes[nodeId];
      if (!node) continue;
      const p = bone.getWorldPosition(new THREE.Vector3());
      const p0 = prev[nodeId];
      if (p0) {
        node.vx = (p.x - p0[0]) * 60;
        node.vy = (p.y - p0[1]) * 60;
        node.vz = (p.z - p0[2]) * 60;
      }
      prev[nodeId] = [p.x, p.y, p.z];
      node.x = p.x; node.y = p.y; node.z = p.z;
    }
  }

  getNode(id) { return this.nodes[id] || null; }
  listNodes() { return Object.values(this.nodes); }
  getRest(id) { return this.restWorld[id] || null; }
  // Ограничить выкрут сустава вокруг собственной оси (радианы).
  setTwistLimit(bone, radians) {
    if (!bone || !this.twistLimit) return;
    this.twistLimit.set(bone, Math.max(0, radians));
  }

  offsetOf(id) {
    const node = this.nodes[id];
    const rest = this.restWorld[id];
    if (!node || !rest) return 0;
    return Math.hypot(node.x - rest.x, node.y - rest.y, node.z - rest.z);
  }

  setTuning(settings = {}) {
    const stiffness = clampTuning('stiffness', settings.stiffness);
    const damping = clampTuning('damping', settings.damping);
    if (stiffness !== null) this.stiffness = stiffness;
    if (damping !== null) this.damping = damping;
    return this.getTuning();
  }

  /** Применить именованный пресет динамики: 'soft' | 'springy' | 'calm'. */
  applyTuning(name) {
    const preset = SPRING_IK_TUNINGS[name];
    if (!preset) return this.getTuning();
    this.setTuning(preset);
    this.tuningName = name;
    return this.getTuning();
  }

  /** Текущие настройки пружины — удобно для слайдеров и сохранения. */
  getTuning() {
    return { stiffness: this.stiffness, damping: this.damping, name: this.tuningName || null };
  }
  setEnabled(value) { this.enabled = Boolean(value); }

  /**
   * Отцепить движок от скелета: ссылки на кости и кэши освобождаются, чтобы
   * модель можно было выгрузить. После вызова нужен новый attachSkeleton().
   */
  dispose() {
    this.clearDrag(false);
    this.bones = {};
    this.rest = new Map();
    this.offset = new Map();
    this.vel = new Map();
    this.poseOffset = new Map();
    this.hinge = new Map();
    this.colliders = [];
    this.collisionBaseline = new Map();
    this.twistLimit = new Map();
    this.restWorld = {};
    this.restAnkleAngle = null;
    this.secondaryPhysics = [];
    this.secondaryPhysicsByName = new Map();
    this.bodyRoot = null;
    this.THREE = null;
  }

  setIdle(enabled) { this.idle = Boolean(enabled); }

  /**
   * Применить один кадр клипа прямо к родным костям в режиме Spring IK.
   * Входные углы — axis-angle-векторы в общей семантике mocap/Rephlexia;
   * метод не перезаписывает цель позы и состояние пружины, поэтому просмотр
   * клипа можно закрыть без фиксации его последнего кадра.
   */
  applyAnimationPose(joints = {}, weight = 1) {
    const THREE = this.THREE;
    if (!THREE || !this.rest || !this.rest.size) return 0;

    const amount = Number.isFinite(weight) ? Math.max(0, Math.min(1, weight)) : 1;
    const targets = new Map();
    for (const [nodeId, angles] of Object.entries(joints || {})) {
      const bone = this.bones[nodeId];
      if (!bone || !angles || !this.rest.has(bone) || this.rigidJoints?.has(bone)) continue;
      const x = Number.isFinite(angles.x) ? angles.x : 0;
      const y = Number.isFinite(angles.y) ? angles.y : 0;
      const z = Number.isFinite(angles.z) ? angles.z : 0;
      const hingeAxis = this.hinge.get(bone);
      let targetOffset;

      if (hingeAxis) {
        // Rephlexia задаёт сгиб колена положительным X, а локтя отрицательным X.
        // Spring IK выводит собственную ось шарнира из реальной геометрии FBX,
        // поэтому переводим сгиб на неё, а не крутим сустав вокруг произвольного X.
        const sign = /^elbow/.test(nodeId) ? -1 : 1;
        const lim = this._limitsFor(bone);
        const angle = Math.max(-(lim?.back ?? this.hingeBackLimit), Math.min(lim?.flex ?? Math.PI, x * sign));
        targetOffset = new THREE.Quaternion().setFromAxisAngle(hingeAxis, angle);
      } else {
        // Клипы хранят вращения как rotation-vector, не как три независимых Euler.
        const vector = new THREE.Vector3(x, y, z);
        const angle = vector.length();
        if (angle > Math.PI) vector.setLength(Math.PI);
        targetOffset = this._vectorToQuat(vector);
      }
      targets.set(bone, targetOffset);
    }

    if (!targets.size) return 0;

    // На каждый кадр начинаем от выбранной позы, а не от предыдущего кадра клипа:
    // это исключает накопление вращения и позволяет плавно смешивать позы.
    for (const [bone, rest] of this.rest) {
      const base = this.poseOffset.get(bone) || new THREE.Quaternion();
      const animationTarget = targets.get(bone);
      const offset = animationTarget ? base.clone().slerp(animationTarget, amount) : base;
      const use = this.rigidJoints?.has(bone) ? IDENTITY_QUAT : offset;
      bone.quaternion.copy(use).multiply(rest.quat);
      bone.updateMatrix();
    }

    if (this.bodyRoot) this.bodyRoot.updateMatrixWorld(true);
    const anyBone = Object.values(this.bones)[0];
    if (anyBone?.parent) anyBone.parent.updateMatrixWorld(true);
    // В режиме Spring IK закрепляется только «Таз / корень»; остальные суставы
    // свободно проходят по кадру анимации.
    if (this.pinBodyRoot) this._applyPinnedBodyRoot();
    if (this.bodyRoot) this.bodyRoot.updateMatrixWorld(true);
    this.refreshNodePositions();
    return targets.size;
  }

  getUp() {
    // В редакторе «упасть» нечему: поза возвращается к целевой.
    this._resetAllOffsets();
    this.idle = this.poseName === 'relaxed';
  }

  // ---------- позы: цель пружины ----------
  // Позы задаются геометрически от настоящих костей: считаем длину руки и
  // ставим кисть в нужном направлении от плеча. Никаких координат из старой
  // 2D-модели — они не совпадают с пространством FBX.
  // Направление кисти от плеча (x — вбок, y — вверх, z — вперёд).
  // Куда смотрит рука в каждой позе: [вбок от корпуса, вниз, вперёд].
  // Это НЕ мировой вектор: бок и «вперёд» берутся из осей тела на текущем
  // кадре (см. _bodyAxes), вниз — по мировой вертикали (рука висит под
  // действием веса). Так персонажа можно повернуть вокруг вертикали, и руки
  // останутся при нём, а не уедут в мировые оси.
  //
  // relaxed = 6.9° отведения от вертикали. Было 0.40/-0.92 = 23.5°, и это
  // ровно та дельта, на которую в Spring IK уезжало плечо: у моделей без
  // отдельной кости ключицы точка плеча сидит на UpperArm, поэтому каждый
  // лишний градус отведения доворачивает дельту вместе с рукой и «съедает»
  // silhouette плечевого пояса относительно груди. Rephlexia держит руку в
  // покое на 6.4–6.8° — отсюда и расхождение, которое видно на скриншотах.
  static ARM_DIRECTIONS = {
    relaxed: [0.12, -0.99, 0.07],
    a_pose: [0.76, -0.65, 0.03],
    tpose: [0.99, 0.10, 0.03]
  };

  // Сгиб локтя для каждой позы, РАДИАНЫ. Расслабленная рука не вытянута в
  // струну: в позе Rephlexia локоть согнут на ~13°.
  static ARM_BENDS = {
    relaxed: 0.26,
    a_pose: 0.06,
    tpose: 0.06
  };

  setPose(poseName, changes = {}) {
    const THREE = this.THREE;
    this.poseName = poseName || 'custom';
    if (!THREE) return;
    this._resetAllOffsets();
    this.bodyShift = [0, 0, 0];
    this.bodyVel = [0, 0, 0];
    this.sway = [0, 0, 0];
    this.walkDip = 0;
    this.walkDipTarget = 0;
    if (this.bodyRoot && this.bodyBase) this.bodyRoot.position.copy(this.bodyBase);
    this.bodyRoot?.updateMatrixWorld(true);

    // Направление руки собирается из осей ТЕЛА: и бок, и «вперёд», и вниз
    // берутся из текущей ориентации корпуса (у стоящего персонажа «вниз» и
    // есть мировая вертикаль). Раньше это был жёстко мировой вектор
    // (0.40/-0.92/0.03): рука отводилась на 23.5°, а у модели, повёрнутой
    // вокруг вертикали, ещё и смотрела в мировые оси.
    const dir = this._armDirection(poseName);
    if (dir && this._shouldAimArms(poseName)) {
      // ВАЖНО: у _aimLimb подпись (endNodeId, direction, elbowBend, blend).
      // Здесь раньше третьим аргументом шло 0.35/0.06, то есть в слот СГИБА,
      // а blend оставался undefined — задуманное плавное смешивание не
      // выполнялось ни разу, и поза рук ставилась «в упор» сразу.
      const axes = this._bodyAxes();
      const bend = this._armBend(poseName);
      for (const side of ['L', 'R']) {
        const sign = side === 'L' ? 1 : -1;
        const v = new THREE.Vector3()
          .addScaledVector(axes.lat, dir[0] * sign)
          .addScaledVector(axes.up, dir[1])
          .addScaledVector(axes.front, dir[2]);
        this._aimLimb(`hand${side}`, [v.x, v.y, v.z], bend);
      }
    }

    for (const [nodeId, change] of Object.entries(changes || {})) {
      if (/^(hand|wrist|shoulder|elbow)[LR]$/.test(nodeId)) continue;
      const rest = this.restWorld[nodeId];
      if (!rest) continue;
      const target = new THREE.Vector3(
        rest.x + ((change.x || 0) - (this.character.nodes[nodeId]?.x || 0)),
        rest.y + ((change.y || 0) - (this.character.nodes[nodeId]?.y || 0)),
        rest.z + ((change.z || 0) - (this.character.nodes[nodeId]?.z || 0))
      );
      this._solveIK(nodeId, target, { iters: 20, strength: 1, chain: this._limbChain(nodeId) });
    }

    // Результат фиксируем как новую позу покоя.
    this.poseOffset = new Map();
    for (const [bone, off] of this.offset) this.poseOffset.set(bone, off.clone());
    this._applyPinnedBodyRoot();
    const any = Object.values(this.bones)[0];
    any?.parent?.updateMatrixWorld(true);
    this.refreshNodePositions();
    this.readRestWorld();
    this.calibrateCollisions();
    // Ориентация — строго из FBX: ловим её, пока модель ещё не наклонена.
    this.baseQuat = this.bodyRoot ? this.bodyRoot.quaternion.clone() : (this.THREE ? new this.THREE.Quaternion() : null);
    // «Спокойная» поза дышит сразу после запуска, без клика по кнопке позы.
    this.idle = this.poseName === 'relaxed';
    this.idle = poseName === 'relaxed';
  }

  // Оси тела на текущем кадре: lat — вбок (к левому плечу), up — вверх
  // (таз→шея), front — вперёд (lat × up). Берутся по суставам, а не из мировых
  // осей: позы и шарниры должны ехать вместе с повёрнутым персонажем.
  _bodyAxes() {
    const THREE = this.THREE;
    const axes = {
      lat: new THREE.Vector3(1, 0, 0),
      up: new THREE.Vector3(0, 1, 0),
      front: new THREE.Vector3(0, 0, 1),
    };
    const leftShoulder = this.bones.shoulderL;
    const shR = this.bones.shoulderR;
    if (leftShoulder && shR) {
      const v = leftShoulder.getWorldPosition(new THREE.Vector3())
        .sub(shR.getWorldPosition(new THREE.Vector3())).setY(0);
      if (v.lengthSq() > 1e-6) axes.lat.copy(v.normalize());
    }
    const root = this.bones.root;
    const neck = this.bones.neck || this.bones.chest;
    if (root && neck) {
      const v = neck.getWorldPosition(new THREE.Vector3())
        .sub(root.getWorldPosition(new THREE.Vector3()));
      if (v.lengthSq() > 1e-6) axes.up.copy(v.normalize());
    }
    const front = new THREE.Vector3().crossVectors(axes.lat, axes.up);
    if (front.lengthSq() > 1e-6) axes.front.copy(front.normalize());
    return axes;
  }

  // Прицеливать ли руки в этой позе.
  // 'auto' не трогает руки, если в позе привязки они уже опущены: у готовых
  // персонажей это авторская поза (её же показывает Rephlexia), и любое
  // принудительное прицеливание только доворачивает дельту. T/A-позу
  // прицеливаем — иначе руки останутся в горизонте.
  _shouldAimArms(poseName) {
    if (poseName !== 'relaxed') return true;
    const mode = this.config?.relaxedArmAim || 'auto';
    if (mode === 'never') return false;
    if (mode === 'always') return true;
    // Явно заданное хостом направление — это приказ прицеливать.
    if (this.config?.armDirections && Object.prototype.hasOwnProperty.call(this.config.armDirections, 'relaxed')) return true;
    const dirs = Object.values(this.restArmDir || {});
    if (!dirs.length) return true;          // направление неизвестно — прицеливаем
    return !dirs.every((y) => y <= -0.75);  // руки уже висят?
  }

  // Направление руки для позы-пресета: [вбок, вниз, вперёд] в осях тела.
  _armDirection(poseName) {
    const dir = this.armDirections?.[poseName];
    if (!Array.isArray(dir)) return null;
    return dir.map((n) => (Number.isFinite(n) ? n : 0));
  }

  // Сгиб локтя для позы-пресета, радианы.
  _armBend(poseName) {
    const bend = this.armBends?.[poseName];
    return Number.isFinite(bend) ? bend : 0;
  }

  // Прямое прицеливание конечности: выпрямляем её и разворачиваем так,
  // чтобы она смотрела в заданном направлении. Надёжнее IK для поз.
  _aimLimb(endNodeId, direction, elbowBend = 0, blend = 1) {
    const THREE = this.THREE;
    const endBone = this.bones[endNodeId];
    if (!endBone) return;
    const chain = this._limbChain(endNodeId);
    if (!chain.length) return;

    // Целимся «с нуля»: конечность сначала выпрямляется в позу покоя. Если
    // применить это на полную сразу, рука на один кадр проваливается в
    // A/T-позу и только потом встаёт в нужную. Поэтому при blend < 1
    // результат смешивается с текущей позой — переход плавный.
    const saved = blend < 0.999 ? chain.map((bone) => [bone, this.offset.get(bone)?.clone()]) : null;

    // 1. выпрямить конечность (сбросить повороты всех костей цепи)
    for (const bone of chain) {
      const off = this.offset.get(bone);
      if (off) { off.identity(); this.rest.get(bone) && bone.quaternion.copy(this.rest.get(bone).quat); }
      bone.updateMatrix();
    }
    const root = chain[chain.length - 1];
    root.updateWorldMatrix(true, true);

    // 2. текущее направление цепи и желаемое
    const from = root.getWorldPosition(new THREE.Vector3());
    const to = endBone.getWorldPosition(new THREE.Vector3());
    const current = to.clone().sub(from).normalize();
    const desired = new THREE.Vector3(direction[0], direction[1], direction[2]).normalize();

    // 3. повернуть верхнюю кость цепи, чтобы направление совпало
    const axis = current.clone().cross(desired);
    if (axis.lengthSq() > 1e-8) {
      axis.normalize();
      const angle = Math.acos(Math.max(-1, Math.min(1, current.dot(desired))));
      this._rotateBoneWorld(root, axis, angle);
      root.updateWorldMatrix(true, true);
    }

    // 4. лёгкий сгиб локтя/колена для естественности.
    // Ось сгиба — поперечная ось тела, а не нормаль плоскости руки: после
    // выравнивания цепи «рука × цель» вырождается в ноль, и сгиб молча не
    // выполнялся вовсе. Направление подбираем так, чтобы кисть уходила
    // ВПЕРЁД, иначе локоть выгибается назад.
    if (elbowBend > 0.01) {
      // Сгибать надо РЕАЛЬНЫЙ сустав и вокруг ЕГО оси.
      // 1) chain[0] — это родитель кисти; у этой модели кисть отображена на
      //    Mid1_L, так что chain[0] = Hand_L, и «сгиб» крутил кисть, а не
      //    локоть (на вид рука оставалась прямой).
      // 2) Крутить вокруг поперечной оси тела тоже нельзя: предел локтя —
      //    шарнир, он проецирует поворот на свою ось и гасит всё, что мимо,
      //    поэтому сгиб молча исчезал.
      // Берём кость, у которой зарегистрирован шарнир (её же нашли в
      // _buildHinges), и вращаем вокруг оси этого шарнира.
      const axes = this._bodyAxes();
      const mid = chain.find((bone) => this.hinge.has(bone)) || this._firstRealChainBone(chain);
      if (mid) {
        const localAxis = this.hinge.get(mid);
        if (localAxis && mid.parent) {
          // У шарнира ось уже задана так, что положительный поворот СГИБАЕТ
          // сустав (_buildHinges строит её по направлению носка персонажа),
          // поэтому здесь знак не перепроверяем: проверка «вперёд» по осям
          // плеч давала обратный знак у моделей, развёрнутых в −Z, и сгиб
          // упирался в предел переразгиба (8°).
          const parentWorldQuat = mid.parent.getWorldQuaternion(new THREE.Quaternion());
          const bendAxis = localAxis.clone().applyQuaternion(parentWorldQuat).normalize();
          this._rotateBoneWorld(mid, bendAxis, elbowBend);
        } else {
          // Шарнир не зарегистрирован — крутим вокруг поперечной оси тела,
          // знак подбираем по тому, куда уходит кисть.
          const midPos = mid.getWorldPosition(new THREE.Vector3());
          const handVec = endBone.getWorldPosition(new THREE.Vector3()).sub(midPos);
          const probe = handVec.clone().applyAxisAngle(axes.lat, elbowBend);
          const forwardGain = probe.clone().sub(handVec).dot(axes.front);
          this._rotateBoneWorld(mid, axes.lat, forwardGain < 0 ? -elbowBend : elbowBend);
        }
      }
    }
    if (saved) {
      for (const [bone, cur] of saved) {
        const target = this.offset.get(bone);
        if (!cur || !target) continue;
        this.offset.set(bone, cur.clone().slerp(target, Math.max(0, Math.min(1, blend))));
      }
      this._applyOffsets();
    }
    const any = Object.values(this.bones)[0];
    any?.parent?.updateMatrixWorld(true);
  }

  reset() {
    this.clearDrag();
    this.bodyShift = [0, 0, 0];
    this.bodyVel = [0, 0, 0];
    this.sway = [0, 0, 0];
    this.walkDip = 0;
    this.walkDipTarget = 0;
    // Сами отклонения костей возвращаем к цели текущей позы (poseOffset), а не
    // к сырому FBX: тяга точкой пишет в this.offset, и без этого «Вернуть позу»
    // ничего не возвращала — кисть оставалась в стороне от курсора на 140 ед.,
    // а обнуление к identity давало уже ДРУГУЮ позу (руки из T-позы).
    this._resetToPose();
    if (this.bodyRoot && this.bodyBase) this.bodyRoot.position.copy(this.bodyBase);
    this._applyOffsets();
    this._applyPinnedBodyRoot();
    this.refreshNodePositions();
    this.readRestWorld();
  }

  // Вернуть все кости к цели текущей позы и погасить их скорости.
  _resetToPose() {
    for (const [bone, off] of this.offset) {
      const base = this.poseOffset && this.poseOffset.get(bone);
      if (base) off.copy(base); else off.identity();
      this.vel.get(bone)?.set(0, 0, 0);
    }
    this._applyOffsets();
  }

  _resetAllOffsets() {
    for (const [bone] of this.offset) {
      this.offset.get(bone).identity();
      this.vel.get(bone).set(0, 0, 0);
    }
    this._applyOffsets();
  }

  /**
   * Арена в единицах сцены: полуширина и запас до края. 0 — без границ.
   * Правила в метрах переводит rules/arena.js (`resolveArena`).
   */
  setArena({ half, marginTarget, marginShift } = {}) {
    if (Number.isFinite(half)) this.arenaHalf = Math.max(0, half);
    if (Number.isFinite(marginTarget)) this.arenaMarginTarget = Math.max(0, marginTarget);
    if (Number.isFinite(marginShift)) this.arenaMarginShift = Math.max(0, marginShift);
    return { arenaHalf: this.arenaHalf, arenaMarginTarget: this.arenaMarginTarget, arenaMarginShift: this.arenaMarginShift };
  }

  /**
   * Опорная поза: rest для каждой кости — «та поза, которую держит хост»
   * (idle-анимация, поза редактора, авторская поза модели).
   *
   * Движок считает IK-смещения ОТ неё: `bone.quaternion = offset · rest.quat`.
   * Если хост будет каждый кадр подставлять в `rest` текущие повороты костей
   * (а они уже включают смещение), поворот начнёт накапливаться — руки
   * «раскручиваются». Поэтому опора всегда приходит отдельной картой.
   *
   * @param {Map<object, object>} basePose карта «кость → кватернион»
   * @returns {number} сколько костей обновлено
   */
  setBasePose(basePose) {
    if (!this.THREE || !basePose) return 0;
    let applied = 0;
    for (const [bone, rest] of this.rest) {
      const base = basePose.get?.(bone);
      if (!base) continue;
      rest.quat.copy(base);
      applied += 1;
    }
    if (applied) this._applyOffsets();
    return applied;
  }

  /**
   * Снимок опорной позы — то, что лежит в `rest` (без IK-смещений).
   * @returns {Map<object, object>} карта «кость → кватернион» (копии)
   */
  snapshotBasePose() {
    const THREE = this.THREE;
    const map = new Map();
    if (!THREE) return map;
    for (const [bone, rest] of this.rest) map.set(bone, rest.quat.clone());
    return map;
  }

  /**
   * Запечь текущие повороты костей как новую опорную позу.
   *
   * Нужно, когда позу поставил сам движок (`setPose`) или хост: поворот уже
   * достигнут, и дальше он должен быть базой, а не «смещением поверх базы».
   * Без запекания одна и та же поза применится дважды, и тело уедет.
   */
  bakeOffsets() {
    if (!this.THREE) return this;
    for (const [bone, rest] of this.rest) {
      rest.quat.copy(bone.quaternion);
      rest.pos.copy(bone.position);
      this.offset.get(bone)?.identity();
      this.poseOffset.get(bone)?.identity();
      this.vel.get(bone)?.set(0, 0, 0);
    }
    this._settled = true;
    this._applyOffsets();
    this.refreshNodePositions();
    this.readRestWorld();
    this.calibrateCollisions();
    return this;
  }

  /**
   * Снять цель позы: пружина вернёт конечности к опорной позе.
   * Так работает отпускание сустава — персонаж возвращается в исходное
   * положение, а не остаётся в случайной позе.
   */
  clearPoseTarget() {
    if (!this.THREE) return this;
    for (const [bone] of this.poseOffset) {
      const target = this.poseOffset.get(bone);
      if (target) target.identity();
    }
    return this;
  }

  /**
   * Оставить текущую позу новой целью пружины.
   *
   * Вызывается, когда хост отпускает сустав: в Rephlexia поза остаётся там,
   * куда её поставили, и в Morphia должно быть так же. Без этого пружина
   * тянула смещения к прежней цели, и на отпускании конечность откатывалась
   * назад — со стороны это выглядело, будто сустав «не тянется».
   */
  commitPose() {
    if (!this.THREE || !this.poseOffset) return this;
    for (const [bone, off] of this.offset) {
      const target = this.poseOffset.get(bone);
      if (!target) continue;
      target.copy(this._limitOffset(bone, off.clone()));
      this.vel.get(bone)?.set(0, 0, 0);
    }
    this._settled = true;
    this.refreshNodePositions();
    return this;
  }

  snapNode(id) {
    const bone = this.bones[id];
    if (!bone) return;
    this.offset.get(bone)?.identity();
    this.vel.get(bone)?.set(0, 0, 0);
    if (this.dragNodeId === id) this.clearDrag();
    this._applyOffsets();
    this.refreshNodePositions();
  }

  // ---------- перетаскивание ----------
  // Хватание «с весом», как в VR: рука тянет точку через пружину с
  // демпфированием, поэтому тело слегка отстаёт от курсора, а не липнет к нему.
  // Для тяжёлых точек (таз, талия, грудь) пружина мягче — чувствуется масса.
  _smoothDragTarget(dt, target) {
    const THREE = this.THREE;
    if (!THREE || !target) return target;
    if (!this._dragSmooth) this._dragSmooth = target.clone();
    if (!this._dragVel) this._dragVel = new THREE.Vector3();
    const id = this.dragNodeId || '';
    const heavy = ['root', 'waist', 'chest'].includes(id);
    // Поднимают — пружина жёстче: тело должно идти за рукой, а не отставать
    // на полкорпуса («примагничено к полу»).
    // Жёстче — только для корпуса: именно за него поднимают целиком. Руки и
    // ноги тянутся сами, им мягкая пружина нужна для столкновений.
    const highBody = ['root', 'waist', 'chest', 'neck', 'head', 'shoulderL', 'shoulderR'].includes(id);
    const lifting = highBody && !!(this.motion && (this.motion.airborne || this.motion.liftIntent));
    const k = lifting ? 95 : (heavy ? 34 : 60);
    const c = 2 * Math.sqrt(k) * 0.95;
    advanceSpring(this._dragSmooth, this._dragVel, target, k, c, dt);
    // Скорость и ускорение захвата — по ним балансировщик раскачивает
    // висящего персонажа: медленно ведут — он почти статичен, резко — болтается.
    // Обе величины СГЛАЖЕНЫ: численная производная по кадрам — почти ступенька.
    // Когда курсор останавливается, «сырое» ускорение за один кадр прыгало на
    // тысячи единиц, и маятник швыряло в противоположную сторону — персонажа
    // дёргало именно в момент остановки мыши.
    if (!this.dragVel) this.dragVel = new THREE.Vector3();
    if (!this._dragPrevVel) this._dragPrevVel = new THREE.Vector3();
    if (!this.dragAccel) this.dragAccel = new THREE.Vector3();
    if (dt > 1e-5) {
      const kV = 1 - Math.exp(-dt / 0.10);   // τ ≈ 0.10 c: скорость догоняет реальную
      this.dragVel.lerp(this._dragVel, kV);
      const rawAcc = this._dragVel.clone().sub(this._dragPrevVel).multiplyScalar(1 / dt);
      const kA = 1 - Math.exp(-dt / 0.18);   // τ ≈ 0.18 c: ускорение ещё мягче
      this.dragAccel.lerp(rawAcc, kA);
      // Ограничение по модулю: даже рывок не должен «выстреливать» маятник.
      const hip = (this.motion && this.motion.hipHeight) || 200;
      const maxAcc = hip * 12;
      if (this.dragAccel.length() > maxAcc) this.dragAccel.setLength(maxAcc);
    }
    this._dragPrevVel.copy(this._dragVel);
    return this._dragSmooth;
  }

  setDrag(nodeId, worldPoint) {
    // Reject malformed host input before it can poison every bone with NaN.
    if (!this.THREE || !worldPoint || !Number.isFinite(worldPoint.x) || !Number.isFinite(worldPoint.y) || !Number.isFinite(worldPoint.z)) return false;
    const bone = this.bones[nodeId];
    if (!bone) return false;
    this.dragNodeId = nodeId;
    // Верхний захват тянет корпус «мягко»: спина гнётся дугой, тело догоняет
    // руку с задержкой (см. _chainWeight / _bodyFollow).
    this.dragSoft = this._softGrip(nodeId);
    // Пружина стартует из фактической точки захвата, а не из первой цели
    // pointermove: иначе первый кадр мог мгновенно перескочить к курсору.
    this._dragSmooth = new this.THREE.Vector3(worldPoint.x, worldPoint.y, worldPoint.z);
    this._dragVel = new this.THREE.Vector3();
    this.dragVel?.set(0, 0, 0);
    this._dragPrevVel?.set(0, 0, 0);
    this.dragAccel?.set(0, 0, 0);
    this._limbLift = false;
    this._liftW = 0;
    this._liftHold = 0;
    this.dragTarget = { x: worldPoint.x, y: worldPoint.y, z: worldPoint.z };
    // Цепочка предков: сама схваченная кость не крутится (её точка не сдвинется).
    // В FBX бывают кости-обёртки с тем же именем (footL -> footL -> footL),
    // их нужно пропускать, иначе физика крутит пустышку и сустав не гнётся.
    const chain = [];
    const seenNames = new Set([bone.name]);
    if (this.dragSoft) {
      // Верхний захват: гнём сам корпус (позвоночник до таза).
      chain.push(...this._torsoChain(nodeId));
    } else {
      let cur = bone.parent;
      while (cur && cur.isBone) {
        if (isTorsoBone(cur)) break;
        if (seenNames.has(cur.name)) { cur = cur.parent; continue; }
        seenNames.add(cur.name);
        chain.push(cur);
        cur = cur.parent;
      }
    }
    // Ключица не участвует в тяге конечности (см. _trimArmRoots). Для
    // «мягкого» захвата корпуса цепь — позвоночник, её не трогаем.
    if (!this.dragSoft) this._trimArmRoots(chain);
    this.dragChain = chain;
    const ids = new Set();
    for (const b of chain) {
      const id = Object.keys(this.bones).find((k) => this.bones[k] === b);
      if (id) ids.add(id);
    }
    ids.add(nodeId);
    // Кости, которые сейчас реально двигаются под захватом.
    this._dragBones = ids;
    return true;
  }

  setDragTarget(worldPoint) {
    if (!this.dragNodeId || !worldPoint || !Number.isFinite(worldPoint.x) || !Number.isFinite(worldPoint.y) || !Number.isFinite(worldPoint.z)) return false;
    // Курсор не может утащить точку за невидимые стены по краю сетки: цель
    // захвата гасится на границе, и тело упирается, а не вылетает наружу.
    const kept = this._keepLegOnSide(worldPoint);
    let x = kept.x;
    let z = kept.z;
    const half = this.arenaHalf;
    if (Number.isFinite(half) && half > 0) {
      const lim = Math.max(0, half - this.arenaMarginTarget);
      x = Math.max(-lim, Math.min(lim, x));
      z = Math.max(-lim, Math.min(lim, z));
    }
    this.dragTarget = { x, y: worldPoint.y, z };
  }

  /**
   * Нога не переходит на другую сторону тела.
   *
   * Самоколлизия капсул ловит проникновение, но не этот случай: тянешь колено
   * или стопу через центр — IK ведёт конечность напрямую, и одна нога спокойно
   * проходит сквозь другую. Здесь цель захвата просто не пускается за среднюю
   * линию таза: у левой ноги своя сторона, у правой своя.
   */
  _keepLegOnSide(point) {
    const id = this.dragNodeId;
    if (!id || !this.collisionsEnabled) return point;
    const match = /^(hip|knee|ankle|foot)([LR])$/.exec(id);
    if (!match) return point;
    const left = this.bones?.hipL;
    const right = this.bones?.hipR;
    const THREE = this.THREE;
    if (!left || !right || !THREE) return point;
    const pL = left.getWorldPosition(new THREE.Vector3());
    const pR = right.getWorldPosition(new THREE.Vector3());
    const axis = pR.clone().sub(pL);
    axis.y = 0;
    const width = axis.length();
    if (!Number.isFinite(width) || width < 1e-4) return point;
    axis.normalize();
    const mid = pL.add(pR).multiplyScalar(0.5);
    // Допуск — восьмая часть ширины таза на сторону: нога может подойти к
    // центру, но не зайти за него.
    const clearance = width * 0.125;
    const side = match[2] === 'L' ? -1 : 1;
    const along = (point.x - mid.x) * axis.x + (point.z - mid.z) * axis.z;
    const ownSide = along * side;
    if (ownSide >= clearance) return point;
    const shift = (clearance - ownSide) * side;
    return { x: point.x + axis.x * shift, y: point.y, z: point.z + axis.z * shift };
  }

  // Граница арены = край сетки пола. Стены невидимы; корпус, таз и точки
  // упираются в них так же, как в пол: правка переносит и позицию, и прошлую,
  // поэтому скорость не растёт и тело не «отпружинивает» от стены.
  _clampArenaShift() {
    const half = this.arenaHalf;
    if (!Number.isFinite(half) || half <= 0) return;
    const lim = Math.max(0, half - this.arenaMarginShift);
    const base = this.bodyBase || { x: 0, z: 0 };
    for (const axis of [0, 2]) {
      const key = axis === 0 ? 'x' : 'z';
      const world = (base[key] || 0) + this.bodyShift[axis];
      if (world > lim) this.bodyShift[axis] -= world - lim;
      else if (world < -lim) this.bodyShift[axis] += -lim - world;
    }
  }

  // Снять текущую позу скелета в «смещения» пружины.
  // Нужно в момент, когда физика отдаёт кости обратно анимации: регдолл
  // крутил кости напрямую, а `offset` остался старым. Если просто обнулить
  // смещения, тело щёлкает в стойку — это и был «телепорт» при отпускании.
  // Здесь поза снимается как есть, и дальше её плавно разгибает пружина.
  capturePoseOffsets() {
    const THREE = this.THREE;
    if (!THREE || !this.offset) return;
    for (const [bone] of this.offset) {
      const rest = this.rest.get(bone);
      const off = this.offset.get(bone);
      if (!rest || !off) continue;
      // bone.quaternion = extra · use · rest  →  use = extra⁻¹ · q · rest⁻¹
      const q = bone.quaternion.clone();
      q.multiply(rest.quat.clone().invert());
      off.copy(this._limitOffset(bone, q));
      this.vel.get(bone)?.set(0, 0, 0);
    }
  }

  // Переносим «новое место» в базовую позицию: персонаж остаётся там, куда
  // его переставили, и не едет обратно к стартовой точке.
  commitBody(opts = {}) {
    if (!this.bodyBase || !this.bodyRoot) return;
    // В Spring IK таз закреплён постоянно, в том числе при отпускании.
    if (this.pinBodyRoot) {
      this._clearPinnedBodyMotion();
      this._applyPinnedBodyRoot();
      return;
    }
    if (this.motion?.mode === 'limp' && !opts.force) return;
    const dx = this.bodyShift[0];
    const dz = this.bodyShift[2];
    if (!Number.isFinite(dx) || !Number.isFinite(dz)) return;
    if (!opts.force && Math.abs(dx) < 0.75 && Math.abs(dz) < 0.75) return;
    const half = this.arenaHalf;
    if (Number.isFinite(half) && half > 0) {
      const lim = Math.max(0, half - this.arenaMarginShift);
      this.bodyBase.x = Math.max(-lim, Math.min(lim, this.bodyBase.x + dx));
      this.bodyBase.z = Math.max(-lim, Math.min(lim, this.bodyBase.z + dz));
    } else {
      this.bodyBase.x += dx;
      this.bodyBase.z += dz;
    }
    this.bodyShift[0] = 0;
    this.bodyShift[2] = 0;
    if (this.bodyVel) { this.bodyVel[0] = 0; this.bodyVel[2] = 0; }
    // Мировые цели позы переезжают вместе с персонажем.
    for (const p of Object.values(this.restWorld || {})) {
      if (!p) continue;
      p.x += dx; p.z += dz;
    }
    for (const node of Object.values(this.nodes || {})) {
      node.restX += dx; node.restZ += dz;
    }
    if (opts.stance !== false) this.motion?.commitStance();
  }

  clearDrag(commit = true) {
    this.dragNodeId = null;
    this.dragSoft = false;
    this.dragTarget = null;
    this.dragChain = null;
    this._dragBones = null;
    this._dragSmooth = null;
    this._dragVel = null;
    this._limbLift = false;
    this._liftW = 0;
    this._liftHold = 0;
    // Отпустили в воздухе — спускаемся без остаточной вертикальной скорости:
    // иначе тело с разгоном проскакивает пол и «падает» вместо приземления.
    if (this.motion && this.motion.airborne && this.bodyVel) this.bodyVel[1] = 0;
    // Отпустили точку — завершаем перенос только в игровом режиме;
    // Spring IK сохраняет корневую опору независимо от отпускания.
    if (commit) this.commitBody();
    // Отпускание — тоже не телепорт: тело не должно «щёлкать» из позы, в
    // которой его держали, в обычную за пару кадров. Балансировщик на время
    // замедляет доводку позы (см. relaxScale).
    this.motion?.onRelease?.();
  }

  // Вес кости в цепочке: у захвата жёстко, дальше с сопротивлением.
  _chainWeight(index, total) {
    void total;
    return chainWeight(index, { soft: Boolean(this.dragSoft) });
  }

  // Цепь только из костей конечности: IK не должен гнуть позвоночник.
  // В FBX бывают кости-обёртки с теми же именами — их пропускаем.
  // Цепочка торса: от схваченной точки вниз до таза. Нужна, чтобы при
  // захвате за грудь/шею/голову/плечо корпус ГНУЛСЯ по позвоночнику, а не
  // ехал монолитом. Раньше такая цепочка была пустой (обход прерывался на
  // первой же кости торса), поэтому спина не участвовала вообще.
  _torsoChain(nodeId) {
    const bone = this.bones[nodeId];
    if (!bone) return [];
    const chain = [];
    const seen = new Set([bone.name]);
    let cur = bone.parent;
    let guard = 0;
    while (cur && cur.isBone && guard < 8) {
      guard += 1;
      if (this._isSkeletonRoot(cur)) break;
      if (!seen.has(cur.name)) {
        seen.add(cur.name);
        chain.push(cur);
      }
      cur = cur.parent;
    }
    return chain;
  }

  // Ключица: короткая кость между торсом и плечом.
  // Определяем по ДЛИНЕ сегмента, а не по имени: у Mixamo «Shoulder» — это
  // ключица (13 против 65 у плеча), а у ригов без ключицы так же называют
  // саму плечевую кость (34 против 38) — её выбрасывать нельзя.
  _isClavicle(bone) {
    if (!this.THREE || !bone) return false;
    const name = boneRoleName(bone).replace(/^(left|right|l|r)/, '');
    if (!/^(clavicle|collar|scapula|shoulder)/.test(name)) return false;
    if (/^(clavicle|collar|scapula)/.test(name)) return true;
    const child = this._distalBone(bone);
    if (!child) return false;
    const grand = this._distalBone(child);
    if (!grand) return false;
    const a = bone.getWorldPosition(new this.THREE.Vector3());
    const b = child.getWorldPosition(new this.THREE.Vector3());
    const c = grand.getWorldPosition(new this.THREE.Vector3());
    const seg = a.distanceTo(b);
    const next = b.distanceTo(c);
    return next > 1e-6 && seg < next * 0.55;
  }

  // Убрать ключицу из цепи конечности.
  // У персонажей с ключицей (Mixamo: LeftShoulder) цепь руки выглядела как
  // [предплечье, плечо, ключица], и решатель крутил внешнюю кость — ключицу.
  // Плечевой сустав уезжал вниз к позвоночнику, дельта складывалась: ровно та
  // картина «плечи уехали», что и на скриншотах. Порог по длине не годится —
  // у части ригов ключица почти равна плечу, поэтому решаем по имени (префикс
  // стороны отбрасываем: LeftShoulder → shoulder). В цепи всегда остаётся
  // минимум два сустава: если риг назвал плечо «Shoulder», оно не выпадет.
  _trimArmRoots(chain) {
    while (chain.length > 2 && this._isClavicle(chain[chain.length - 1])) chain.pop();
    return chain;
  }


  _limbChain(nodeId) {
    const bone = this.bones[nodeId];
    if (!bone) return [];
    const chain = [];
    const seen = new Set([boneRoleName(bone)]);
    // Плечевой сустав известен из карты узлов (shoulderL/shoulderR — это
    // верхняя часть плеча). Всё, что выше него (ключица/лопатка), в цепь IK не
    // входит: иначе позы крутят лопатку, и плечевой сустав уезжает к шее.
    // Признак по имени/длине ненадёжен — у этой модели ключица по длине почти
    // равна плечу и по имени `shoulderL` неотличима от него.
    const stopAt = new Set([this.bones.shoulderL, this.bones.shoulderR].filter(Boolean));
    let cur = bone.parent;
    while (cur && cur.isBone) {
      if (isTorsoBone(cur)) break;
      const n = boneRoleName(cur);
      if (!seen.has(n)) {
        seen.add(n);
        chain.push(cur);
      }
      if (stopAt.has(cur)) break;
      cur = cur.parent;
    }
    // Ключица — НЕ звено IK. У персонажей с ключицей (Mixamo: LeftShoulder)
    // цепь руки выглядела как [предплечье, плечо, ключица], и решатель крутил
    // внешнюю кость — ключицу. Плечевой сустав уезжал вниз к позвоночнику,
    // дельта складывалась: ровно та картина «плечи уехали», что и на скриншоте.
    // Ключица короткая (15–25% плеча) — по этому признаку и отличаем её от
    // плечевой кости, даже если модель назвала её «Shoulder».
    return this._trimArmRoots(chain);
  }

  // Корень скелета не крутим: иначе тянем всё тело за одну конечность.
  // Корпус в этом случае подаётся переносом (см. _bodyFollow).
  _isSkeletonRoot(bone) {
    const parent = bone.parent;
    return !parent || !parent.isBone;
  }

  // Колено и локоть должны смотреть в «свою» сторону: колени — вперёд,
  // локти — назад. Без этого IK выгибает сустав куда попало, и ноги
  // перекрещиваются «иксом». Поворот идёт вокруг оси «бедро→стопа», поэтому
  // стопа (и кисть) остаются на месте — двигается только сустав.
  fixLimbPoles(dt = 1 / 60, sides = ['L', 'R']) {
    const THREE = this.THREE;
    if (!THREE || !this.bodyRoot) return;
    const lat = new THREE.Vector3();
    const up = new THREE.Vector3();
    const leftShoulder = this.bones.shoulderL;
    const shR = this.bones.shoulderR;
    if (leftShoulder && shR) {
      lat.copy(leftShoulder.getWorldPosition(new THREE.Vector3()))
        .sub(shR.getWorldPosition(new THREE.Vector3()))
        .setY(0);
      if (lat.lengthSq() > 1e-6) lat.normalize(); else lat.set(1, 0, 0);
    } else {
      lat.set(1, 0, 0);
    }
    // «Вверх» тела — от таза к шее; у лежащего персонажа он повёрнут вместе с телом.
    const root = this.bones.root;
    const neck = this.bones.neck || this.bones.chest;
    if (root && neck) {
      up.copy(neck.getWorldPosition(new THREE.Vector3()))
        .sub(root.getWorldPosition(new THREE.Vector3()));
      if (up.lengthSq() > 1e-6) up.normalize(); else up.set(0, 1, 0);
    } else {
      up.set(0, 1, 0);
    }
    // «Вперёд» — из осей тела: вбок (плечи) × вверх (таз→шея). Стопы для этого
    // не годятся: у некоторых скелетов носок смотрит в сторону.
    const front = new THREE.Vector3().crossVectors(lat, up);
    if (front.lengthSq() < 1e-6) front.set(0, 0, 1);
    front.normalize();
    const k = Math.min(1, dt * 14);
    for (const side of sides) {
      // Только ноги: руки и так ставятся прицеливанием позы, а лишняя
      // коррекция локтя мешала пружине возвращать руку в позу.
      this._alignJoint(`hip${side}`, `knee${side}`, `ankle${side}`, front, k * 0.85);
    }
  }

  _alignJoint(rootId, midId, endId, poleWorld, k) {
    const THREE = this.THREE;
    const rootBone = this.bones[rootId];
    const midBone = this.bones[midId];
    const endBone = this.bones[endId];
    if (!rootBone || !midBone || !endBone) return;
    const a = rootBone.getWorldPosition(new THREE.Vector3());
    const m = midBone.getWorldPosition(new THREE.Vector3());
    const e = endBone.getWorldPosition(new THREE.Vector3());
    const axis = e.clone().sub(a);
    if (axis.lengthSq() < 1e-6) return;
    axis.normalize();
    const perp = (v) => {
      const out = v.clone().sub(axis.clone().multiplyScalar(v.dot(axis)));
      return out.lengthSq() > 1e-6 ? out.normalize() : null;
    };
    const cur = perp(m.clone().sub(a));
    const want = perp(poleWorld.clone());
    if (!cur || !want) return;
    const cross = new THREE.Vector3().crossVectors(cur, want);
    const angle = Math.atan2(cross.dot(axis), cur.dot(want));
    if (Math.abs(angle) < 0.02) return;
    const ankleBefore = e.clone();
    const toeBone = endBone.children.find((c) => c.isBone);
    const toeBefore = toeBone ? toeBone.getWorldPosition(new THREE.Vector3()) : null;
    // 1. Разворачиваем бедро вокруг оси «бедро→стопа»: колено идёт вперёд.
    this._rotateBoneWorld(rootBone, axis, angle * k);
    // 2. Возвращаем стопу туда, где она стояла: пол держит, нога не «шагает»
    //    от одного лишь выпрямления колена.
    this._solveIK(endId, ankleBefore, {
      iters: 3,
      strength: 1,
      chain: [midBone, rootBone],
      ignoreCollision: true
    });
    // 3. Стопа остаётся «плоско» — компенсируем её собственный поворот.
    if (toeBone && toeBefore) {
      const toeNow = toeBone.getWorldPosition(new THREE.Vector3());
      const ankleNow = endBone.getWorldPosition(new THREE.Vector3());
      const v0 = toeBefore.clone().sub(ankleBefore);
      const v1 = toeNow.clone().sub(ankleNow);
      if (v0.lengthSq() > 1e-8 && v1.lengthSq() > 1e-8) {
        const q = new THREE.Quaternion().setFromUnitVectors(v1.normalize(), v0.normalize());
        const ang = 2 * Math.acos(Math.min(1, Math.abs(q.w)));
        if (ang > 1e-3) {
          const ax = new THREE.Vector3(q.x, q.y, q.z);
          if (ax.lengthSq() > 1e-8) this._rotateBoneWorld(toeBone, ax.normalize(), ang * Math.sign(q.w || 1) * k);
        }
      }
    }
  }

  _solveIK(nodeId, targetVec, opts = {}) {
    const THREE = this.THREE;
    const iters = opts.iters || 6;
    const strength = opts.strength ?? 1;
    const bone = this.bones[nodeId];
    if (!bone) return;
    const chain = opts.chain || this._limbChain(nodeId) || this.dragChain;
    if (!chain || !chain.length) return;

    for (let iter = 0; iter < iters; iter += 1) {
      chain.forEach((ancestor, index) => {
        if (this._isSkeletonRoot(ancestor)) return;
        const weight = this._chainWeight(index, chain.length);
        if (weight < 0.03) return;
        const bonePos = ancestor.getWorldPosition(new THREE.Vector3());
        const effPos = bone.getWorldPosition(new THREE.Vector3());
        const toEff = effPos.clone().sub(bonePos);
        const toTar = targetVec.clone().sub(bonePos);
        if (toEff.lengthSq() < 1e-8 || toTar.lengthSq() < 1e-8) return;
        toEff.normalize(); toTar.normalize();
        const angle = Math.acos(Math.max(-1, Math.min(1, toEff.dot(toTar))));
        if (angle < 1e-4) return;
        const axis = toEff.clone().cross(toTar);
        if (axis.lengthSq() < 1e-8) return;
        axis.normalize();

        const stepAngle = Math.min(angle, this.maxStep) * weight * strength;
        if (opts.ignoreCollision) {
          this._rotateBoneWorld(ancestor, axis, stepAngle);
        } else {
          this._rotateWithCollisionGuard(ancestor, axis, stepAngle, bone);
        }
      });
    }
  }

  // Поворот с проверкой самоколлизии: если шаг протыкает тело — уменьшаем
  // угол, а если и это не помогает, шаг отменяем (рука упирается в корпус).
  _rotateWithCollisionGuard(bone, axis, angle, effector) {
    const before = bone.quaternion.clone();
    const guard = this.collisionsEnabled;
    // Если тело уже в контакте (поза сама по себе плотная), не запрещаем все
    // шаги — сравниваем «было/стало», иначе IK полностью блокируется.
    const beforeDepth = guard ? (this.checkCollision()?.depth ?? 0) : 0;
    let applied = angle;
    for (const factor of [1, 0.5, 0.25]) {
      bone.quaternion.copy(before);
      this._rotateBoneWorld(bone, axis, angle * factor);
      bone.updateWorldMatrix(true, true);
      effector?.updateWorldMatrix(true, true);
      // Принимаем шаг, если он не углубляет уже существующее проникновение.
      const now = guard ? this.checkCollision() : null;
      if (!guard || !now || now.depth <= beforeDepth + 0.05) { applied = angle * factor; return applied; }
    }
    bone.quaternion.copy(before);
    bone.updateWorldMatrix(true, true);
    effector?.updateWorldMatrix(true, true);
    void applied;
    return 0;
  }

  // Повернуть кость в мировом пространстве вокруг её точки, сохранив
  // накопленный «offset» для пружинного возврата.
  _rotateBoneWorld(bone, axis, angle, opts = {}) {
    const THREE = this.THREE;
    const parent = bone.parent;
    const parentWorldQ = parent && parent.isBone || (parent && parent.getWorldQuaternion)
      ? parent.getWorldQuaternion(new THREE.Quaternion())
      : new THREE.Quaternion();
    const deltaWorld = new THREE.Quaternion().setFromAxisAngle(axis, angle);
    const deltaLocal = parentWorldQ.clone().invert().multiply(deltaWorld).multiply(parentWorldQ);

    // localQ = deltaLocal * localQ
    const currentLocal = bone.quaternion.clone();
    bone.quaternion.copy(deltaLocal).multiply(currentLocal);

    // храним offset относительно позы покоя (в родительской системе)
    const rest = this.rest.get(bone);
    const offset = bone.quaternion.clone().multiply(rest.quat.clone().invert());
    // ограничение угла и шарнир (можно отключить для точного IK)
    const swingLimited = opts.ignoreLimits ? offset.normalize() : this._limitOffset(bone, offset);
    // Скрутку ограничиваем ВСЕГДА, даже когда пределы отключены для точного IK
    // (регдолл ведёт кости прямо по частицам с ignoreLimits). Вращение вокруг
    // СОБСТВЕННОЙ оси кости не сдвигает её дочернюю кость — она лежит на этой
    // оси, — поэтому доводка по частицам от такой правки не страдает, а бедро
    // перестаёт проворачиваться вокруг себя на 180°, выворачивая колено и стопу.
    const limited = this._limitTwist(bone, swingLimited);
    this.offset.set(bone, limited);
    bone.quaternion.copy(limited).multiply(rest.quat);
    bone.updateMatrix();
  }

  // Ось кости в системе родителя (по ней кость «выкручивается» вокруг себя).
  _boneAxis(bone) {
    const THREE = this.THREE;
    if (!THREE || !bone) return null;
    if (bone.userData && bone.userData.twistAxis) return bone.userData.twistAxis;
    // Берём НАСТОЯЩУЮ дочернюю кость (не обёртку нулевой длины) и считаем
    // направление «эта кость → следующая» в системе её родителя: именно в
    // этой системе живёт offset (bone.quaternion относительно позы покоя).
    const child = this._distalBone ? this._distalBone(bone) : null;
    if (!child) return null;
    const from = bone.getWorldPosition(new THREE.Vector3());
    const to = child.getWorldPosition(new THREE.Vector3());
    const dir = to.sub(from);
    if (dir.lengthSq() < 1e-8) return null;
    dir.normalize();
    const parent = bone.parent;
    const parentQ = parent && parent.getWorldQuaternion
      ? parent.getWorldQuaternion(new THREE.Quaternion())
      : new THREE.Quaternion();
    dir.applyQuaternion(parentQ.invert()).normalize();
    bone.userData.twistAxis = dir;
    return dir;
  }

  // Выкрут вокруг собственной оси ограничен: бедро не может развернуть ногу
  // «наружу» дальше предела, поэтому ноги не выглядят вывернутыми.
  //
  // Здесь был баг, из-за которого ограничитель не работал НИКОГДА: в конце
  // функция собирала поворот обратно как `clampedTwist * (clampedTwist⁻¹ * q)`,
  // то есть ровно исходный q. Скрутка возвращалась нетронутой — отсюда и
  // «бёдра выворачиваются на 180°» в падении. Правильное разложение:
  //   q = swing * twist,  twist — поворот вокруг оси кости,
  // после чего twist заменяется на ограниченный, а swing остаётся как был.
  _limitTwist(bone, offset) {
    const THREE = this.THREE;
    const lim = this.twistLimit && this.twistLimit.get(bone);
    if (!lim || !THREE || !offset) return offset;
    const axis = this._boneAxis(bone);
    if (!axis) return offset;
    // q и −q — один и тот же поворот: берём запись с w ≥ 0, иначе угол
    // скрутки считается от «перевёрнутого» кватерниона и знак скачет.
    const q = offset.clone().normalize();
    if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
    const d = q.x * axis.x + q.y * axis.y + q.z * axis.z;   // sin(θ/2) скрутки
    if (Math.abs(d) < 1e-6) return offset;                  // чистый мах, скрутки нет
    const twist = new THREE.Quaternion(axis.x * d, axis.y * d, axis.z * d, q.w).normalize();
    const angle = 2 * Math.atan2(d, q.w);
    if (Math.abs(angle) <= lim) return offset;
    const clampedTwist = new THREE.Quaternion().setFromAxisAngle(axis, Math.sign(angle) * lim);
    const swing = q.multiply(twist.invert());               // q = swing * twist
    return swing.multiply(clampedTwist).normalize();
  }

  // Предел для конкретной кости по её роли в скелете.
  // Тип сустава — по тому же объекту пределов (нужен для свободных конусов).
  _limitKind(lim) {
    for (const [key, val] of Object.entries(this.limits)) if (val === lim) return key;
    return 'other';
  }

  _limitsFor(bone) {
    const n = boneRoleName(bone);
    if (/elbow|forearm|lowerarm/.test(n)) return this.limits.elbow;
    if (/knee|shin|calf|leg/.test(n) && !/thigh|upleg|upperleg/.test(n)) return this.limits.knee;
    if (/wrist|hand/.test(n)) return this.limits.wrist;
    if (/foot|ankle|toe/.test(n)) return this.limits.ankle;
    // Ключица — ДО плеча. Раньше порядок был обратный, и ключица получала
    // конус плеча (165°): она свободно проворачивалась почти на 140° и утаскивала
    // весь плечевой пояс вниз-к спине. Анатомический предел ключицы — 35°.
    if (/clavicle|collar|scapula/.test(n)) return this.limits.clavicle;
    // «Shoulder» — это ключица ТОЛЬКО если она короткая (Mixamo, 3ds Max).
    // У ригов без ключицы эта же кость — плечо, и урезать её до 35° нельзя:
    // рука перестаёт доставать до корпуса.
    if (/shoulder|upperarm/.test(n)) {
      return this._isClavicle(bone) ? this.limits.clavicle : this.limits.shoulder;
    }
    // Плечевая кость под другими именами (LeftArm, Arm_L): конус плеча, а не
    // общий предел 45° — иначе рука не поднимается выше 45° от позы покоя.
    if (/arm/.test(n) && !/forearm|lowerarm/.test(n)) return this.limits.shoulder;
    // Таз проверяем ДО бедра: в «Hips» есть подстрока «hip», и раньше таз
    // получал пределы бедра (конус 125° вместо 45°) — корпус в падении
    // наклонялся больше, чем может спина.
    if (/pelvis|hips|root|spine0/.test(n)) return this.limits.root;
    if (/thigh|upleg|upperleg|hip/.test(n)) return this.limits.hip;
    if (/neck/.test(n)) return this.limits.neck;
    if (/upperchest|lowerchest|chest|spine[23]/.test(n)) return this.limits.chest;
    if (/spine|waist|stomach/.test(n)) return this.limits.waist;
    if (/head/.test(n)) return this.limits.head;
    if (/breast|clavicle|collar/.test(n)) return this.limits.clavicle;
    // Базовый ограничитель: любая кость, которой нет в списке (пальцы, мелкие
    // кости стопы и кисти), всё равно не может выкрутиться больше 45°.
    return this.defaultLimit;
  }

  _limitOffset(bone, offset) {
    const THREE = this.THREE;
    let q = offset.clone().normalize();
    const lim = this.limitsEnabled ? this._limitsFor(bone) : null;
    // Свободный режим (падение): шарнирные пределы сохраняем, конусы — нет.
    const free = this.freeLimits && lim && !Number.isFinite(lim.flex);

    // шарнир: оставляем только вращение вокруг оси
    const axis = this.hinge.get(bone);
    if (axis) {
      const rv = this._quatToVector(q);
      let d = rv.dot(axis);
      if (lim && Number.isFinite(lim.flex)) {
        d = Math.max(-(lim.back ?? this.hingeBackLimit), Math.min(lim.flex, d));
      } else if (d < 0) {
        d = Math.max(d, -this.hingeBackLimit);
      }
      q = this._vectorToQuat(axis.clone().multiplyScalar(d));
      return q;
    }

    // шаровой сустав: ограничение конусом (конус или общий предел)
    // В падении конусы расширены, но остаются анатомическими: тело может
    // лечь, а бедро не выкручивается на 160°.
    // В падении пределы ТЕ ЖЕ, что и в стойке. Раньше здесь конусы
    // расширялись до 120–175°, и именно поэтому в полёте стопа складывалась
    // пополам, а рука выкручивалась в невозможную сторону.
    let cone = lim?.cone ?? this.defaultLimit.cone;
    if (free) cone = Math.min(cone, lim?.cone ?? this.defaultLimit.cone);
    const rv2 = this._quatToVector(q);
    const ang = rv2.length();
    if (ang > cone) q = this._vectorToQuat(rv2.multiplyScalar(cone / ang));
    return q;
  }

  _quatToVector(q) {
    const THREE = this.THREE;
    const qq = q.clone().normalize();
    if (qq.w < 0) { qq.x *= -1; qq.y *= -1; qq.z *= -1; qq.w *= -1; }
    const angle = 2 * Math.acos(Math.min(1, qq.w));
    const s = Math.sqrt(Math.max(0, 1 - qq.w * qq.w));
    if (s < 1e-6) return new THREE.Vector3(0, 0, 0);
    return new THREE.Vector3(qq.x / s, qq.y / s, qq.z / s).multiplyScalar(angle);
  }

  // Цель ноги не подводим ближе к бедру, чем позволяет сгиб колена: у стопы
  // есть анатомический минимум расстояния до таза (примерно 0.34 длины ноги).
  // Без этого IK получал вырожденную задачу — цель почти в самом бедре. Тогда
  // «полюс» колена терял смысл, решение перескакивало между «колено вперёд» и
  // «колено назад», и стопа трещала на десятки единиц за кадр: та самая
  // тряска, когда тянут за щиколотку вверх. Заодно конечность перестаёт
  // выгибаться в невозможную позу.
  _clampLimbTarget(nodeId, target) {
    const THREE = this.THREE;
    const m = /^(ankle|foot|knee)([LR])$/.exec(nodeId || '');
    if (!THREE || !m || !target) return target;
    const side = m[2];
    const seg = this.motion && this.motion.legSegments && this.motion.legSegments[side];
    const hip = this.bones[`hip${side}`];
    if (!seg || !hip) return target;
    const hipPos = hip.getWorldPosition(new THREE.Vector3());
    const d = target.clone().sub(hipPos);
    const len = d.length();
    if (len < 1e-4) return target;
    const dir = d.clone().divideScalar(len);
    // 2. Длина: стопа не входит внутрь бедра (колено не складывается в ноль) и
    // не уходит дальше вытянутой ноги.
    const total = seg.thigh + seg.shin;
    const want = Math.max(total * 0.34, Math.min(total * 0.99, len));
    const clamped = hipPos.clone().addScaledVector(dir, want);
    // Если ничего не меняли — возвращаем исходную точку (лишние копии не нужны).
    if (clamped.distanceTo(target) < 1e-3) return target;
    return clamped;
  }

  _vectorToQuat(v) {
    const THREE = this.THREE;
    const angle = v.length();
    if (angle < 1e-8) return new THREE.Quaternion();
    const axis = v.clone().normalize();
    return new THREE.Quaternion().setFromAxisAngle(axis, angle);
  }

  configureSecondaryPhysics(THREE, nativeBones = [], definitions = [], sceneUnitsPerMeter = null) {
    // Масштаб вторичной инерции: аргумент хоста, иначе настройка движка.
    // Раньше здесь был литерал 260 — «единицы Rephlexia», зашитые в библиотеку.
    const scalePerMeter = Number.isFinite(sceneUnitsPerMeter) && sceneUnitsPerMeter > 0
      ? sceneUnitsPerMeter
      : (Number(this.config?.secondary?.sceneUnitsPerMeter) || Number(this.config?.unitsPerMeter) || 1);
    this.resetSecondaryPhysics();
    if (!THREE?.Quaternion || !Array.isArray(nativeBones) || !Array.isArray(definitions)) return 0;
    this.THREE = THREE;
    const byName = new Map();
    const normalizeBoneName = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const byNormalizedName = new Map();
    for (const bone of nativeBones) {
      if (bone?.isBone && bone.name) {
        if (!byName.has(bone.name)) byName.set(bone.name, bone);
        const normalized = normalizeBoneName(bone.name);
        if (normalized && !byNormalizedName.has(normalized)) byNormalizedName.set(normalized, bone);
      }
    }
    for (const definition of definitions) {
      const boneNames = Array.isArray(definition?.bones) ? definition.bones : [];
      for (const name of boneNames) {
        const bone = byName.get(name) || byNormalizedName.get(normalizeBoneName(name));
        if (!bone || this.secondaryPhysicsByName.has(name)) continue;
        let parent = bone.parent;
        while (parent && !parent.isBone) parent = parent.parent;
        if (!parent) continue;
        parent.updateWorldMatrix(true, false);
        const sourceName = definition.sourceBone;
        const motionSource = sourceName
          ? (byName.get(sourceName) || byNormalizedName.get(normalizeBoneName(sourceName)) || parent)
          : parent;
        motionSource.updateWorldMatrix(true, false);
        const motionSourceWorldQuat = motionSource.getWorldQuaternion(new THREE.Quaternion());
        const state = {
          bone,
          parent,
          motionSource,
          name,
          baseQuat: bone.quaternion.clone(),
          lastAppliedQuat: null,
          lastOffsetQuat: new THREE.Quaternion(),
          motionSourceWorldQuat: motionSourceWorldQuat.clone(),
          motionSourceWorldPosition: motionSource.getWorldPosition(new THREE.Vector3()),
          motionSourceWorldVelocity: new THREE.Vector3(),
          angle: new THREE.Vector3(),
          velocity: new THREE.Vector3(),
          target: new THREE.Vector3(),
          linearAcceleration: new THREE.Vector3(),
          sceneUnitsPerMeter: Math.max(1, Number(scalePerMeter) || 1),
          linearResponse: Math.max(0, Number(definition.linearResponse) || 0.08),
          stiffness: Math.max(1, Number(definition.stiffness) || 28),
          damping: Math.max(0, Number(definition.damping) || 8),
          response: Math.max(0, Number(definition.response) || 0.08),
          minAngularSpeed: Math.max(0, Number(definition.minAngularSpeed) || 0.2),
          minLinearAcceleration: Math.max(0, Number(definition.minLinearAcceleration) || 0.3),
          minTargetAngle: Math.max(0, Number(definition.minTargetAngle) || 0.012),
          sleepAngle: Math.max(0, Number(definition.sleepAngle) || 0.006),
          sleepAnglePercent: definition.sleepAtLowActivity
            ? this.config.secondary.minActivityRatio
            : Math.max(0, Math.min(1, Number(definition.sleepAnglePercent) || 0)),
          sleepSpeed: Math.max(0, Number(definition.sleepSpeed) || 0.025),
          maxAngle: Math.max(0.01, Number(definition.maxAngle) || 0.35),
        };
        this.secondaryPhysics.push(state);
        this.secondaryPhysicsByName.set(name, state);
      }
    }
    return this.secondaryPhysics.length;
  }

  resetSecondaryPhysics() {
    for (const state of this.secondaryPhysics || []) {
      state.bone.quaternion.copy(state.baseQuat);
      state.bone.updateMatrix();
      state.bone.updateWorldMatrix?.(true, true);
    }
    this.secondaryPhysics = [];
    this.secondaryPhysicsByName?.clear?.();
  }

  updateSecondaryPhysics(dtSeconds) {
    const THREE = this.THREE;
    const dt = Math.max(0, Math.min(0.04, Number(dtSeconds) || 0));
    if (!THREE || dt <= 0 || !this.secondaryPhysics?.length) return 0;
    // Breast helpers share upper_chest and butt helpers share Hips. Cache each
    // source transform once per fixed step rather than traversing the same rig repeatedly.
    const motionSnapshots = new Map();
    for (const state of this.secondaryPhysics) {
      // Preserve any authored animation/base-pose rotation written by another
      // layer, then layer the spring offset on top of it instead of freezing FBX bind.
      if (state.lastAppliedQuat && state.bone.quaternion.angleTo(state.lastAppliedQuat) > 1e-4) {
        state.baseQuat.copy(state.bone.quaternion);
      }
      state.parent.updateWorldMatrix(true, false);
      const targetParentWorldQuat = state.parent.getWorldQuaternion(new THREE.Quaternion());
      let motionSnapshot = motionSnapshots.get(state.motionSource);
      if (!motionSnapshot) {
        state.motionSource.updateWorldMatrix(true, false);
        motionSnapshot = {
          quaternion: state.motionSource.getWorldQuaternion(new THREE.Quaternion()),
          position: state.motionSource.getWorldPosition(new THREE.Vector3()),
        };
        motionSnapshots.set(state.motionSource, motionSnapshot);
      }
      const currentMotionQuat = motionSnapshot.quaternion;
      const delta = currentMotionQuat.clone().multiply(state.motionSourceWorldQuat.clone().invert()).normalize();
      if (delta.w < 0) delta.set(-delta.x, -delta.y, -delta.z, -delta.w);
      const halfSine = Math.hypot(delta.x, delta.y, delta.z);
      const angularVelocity = new THREE.Vector3();
      if (halfSine > 1e-8) {
        const angle = 2 * Math.atan2(halfSine, Math.max(-1, Math.min(1, delta.w)));
        angularVelocity.set(delta.x, delta.y, delta.z).multiplyScalar(angle / (halfSine * dt));
        // Measure the solver-driven source bone, then express its inertial lag
        // in the secondary bone parent's local coordinates.
        angularVelocity.applyQuaternion(targetParentWorldQuat.clone().invert());
        const maxAngularSpeed = 18;
        if (angularVelocity.length() > maxAngularSpeed) angularVelocity.setLength(maxAngularSpeed);
      }
      if (angularVelocity.length() < state.minAngularSpeed) angularVelocity.set(0, 0, 0);
      const motionSourceWorldPosition = motionSnapshot.position;
      const motionSourceWorldVelocity = motionSourceWorldPosition.clone()
        .sub(state.motionSourceWorldPosition).divideScalar(dt);
      state.linearAcceleration.copy(motionSourceWorldVelocity).sub(state.motionSourceWorldVelocity)
        .divideScalar(dt * state.sceneUnitsPerMeter)
        .applyQuaternion(targetParentWorldQuat.clone().invert());
      if (state.linearAcceleration.length() > 30) state.linearAcceleration.setLength(30);
      if (state.linearAcceleration.length() < state.minLinearAcceleration) state.linearAcceleration.set(0, 0, 0);
      state.target.copy(angularVelocity).multiplyScalar(-state.response)
        .addScaledVector(state.linearAcceleration, -state.linearResponse);
      if (state.target.length() < state.minTargetAngle) state.target.set(0, 0, 0);
      if (state.target.length() > state.maxAngle) state.target.setLength(state.maxAngle);
      const sleepAngleThreshold = Math.max(state.sleepAngle, state.maxAngle * state.sleepAnglePercent);
      if (state.target.lengthSq() === 0
        && state.angle.length() < sleepAngleThreshold
        && state.velocity.length() < state.sleepSpeed) {
        state.angle.set(0, 0, 0);
        state.velocity.set(0, 0, 0);
        state.bone.quaternion.copy(state.baseQuat);
        state.lastAppliedQuat = state.bone.quaternion.clone();
        state.bone.updateMatrix();
        state.bone.updateWorldMatrix(true, true);
        state.motionSourceWorldQuat.copy(currentMotionQuat);
        state.motionSourceWorldPosition.copy(motionSourceWorldPosition);
        state.motionSourceWorldVelocity.copy(motionSourceWorldVelocity);
        continue;
      }
      const acceleration = state.target.clone().sub(state.angle).multiplyScalar(state.stiffness)
        .addScaledVector(state.velocity, -state.damping);
      state.velocity.addScaledVector(acceleration, dt);
      state.angle.addScaledVector(state.velocity, dt);
      if (state.angle.length() > state.maxAngle) {
        state.angle.setLength(state.maxAngle);
        state.velocity.multiplyScalar(0.25);
      }
      if (state.angle.lengthSq() < 1e-8 && state.velocity.lengthSq() < 1e-7) {
        state.angle.set(0, 0, 0);
        state.velocity.set(0, 0, 0);
      }
      state.lastOffsetQuat.copy(this._vectorToQuat(state.angle));
      state.bone.quaternion.copy(state.baseQuat).multiply(state.lastOffsetQuat);
      state.lastAppliedQuat = state.bone.quaternion.clone();
      state.bone.updateMatrix();
      state.bone.updateWorldMatrix(true, true);
      state.motionSourceWorldQuat.copy(currentMotionQuat);
      state.motionSourceWorldPosition.copy(motionSourceWorldPosition);
      state.motionSourceWorldVelocity.copy(motionSourceWorldVelocity);
    }
    // Only changed bone branches were updated above. Avoid a bodyRoot-wide
    // matrix traversal here; that rescans every FBX mesh/bone on every fixed step.
    return this.secondaryPhysics.length;
  }

  // ---------- шаг физики ----------
  step(dtSeconds) {
    if (!this.THREE || !Number.isFinite(dtSeconds) || dtSeconds <= 0) return;
    const dt = Math.min(0.04, dtSeconds);
    if (dt === 0) return;
    const THREE = this.THREE;
    // В Spring IK тело не получает скрытого follow/sway/lift-смещения.
    this._clearPinnedBodyMotion();

    if (this.dragNodeId && this.dragTarget && this.enabled) {
      const raw = new THREE.Vector3(this.dragTarget.x, this.dragTarget.y, this.dragTarget.z);
      // Пружина руки: тело отстаёт от резкого рывка, как в VR.
      const smoothed = this._smoothDragTarget(dt, raw);
      // Конечность не складывается в ноль: цель не подводим ближе к корню
      // конечности, чем позволяют суставы (см. _clampLimbTarget).
      const target = this._clampLimbTarget(this.dragNodeId, smoothed);
      // 1. тянем точку поворотами костей-предков (для верхнего захвата —
      //    по позвоночнику: спина изгибается дугой)
      // За кисть/запястье/локоть висящего персонажа: рука и корпус не должны
      // ОБА гнаться за одной и той же ошибкой. Если IK выкручивает плечо на
      // полную, а корпус в том же кадре подтягивается к цели, точка проскакивает
      // курсор, ошибка меняет знак — и рука трясётся. Поэтому при подъёме за
      // конечность IK работает мягко, а остаток забирает корпус.
      const limbLift = !this.pinBodyRoot && this._liftW > 0.5
        && ['handL', 'handR', 'wristL', 'wristR', 'elbowL', 'elbowR'].includes(this.dragNodeId);
      this._solveIK(this.dragNodeId, target, this.dragChain && this.dragChain.length
        ? { chain: this.dragChain, strength: limbLift ? 0.35 : 1 }
        : (limbLift ? { strength: 0.35 } : undefined));
      // 2. если всё же осталось проникновение — мягко откатываем повороты
      this._resolvePenetration(dt);

      // Игровая физика может следовать за захватом. В Spring IK пользователь
      // правит только суставы: ни конечность, ни торс не сдвигают таз.
      if (!this.pinBodyRoot) {
      // 3. остаток, до которого не дотянулись, сдвигает всё тело
      const bone = this.bones[this.dragNodeId];
      const pos = bone.getWorldPosition(new THREE.Vector3());
      const remain = target.clone().sub(pos);
      // В воздухе тело висит НА захвате: тут мягкое следование недопустимо,
      // иначе персонаж болтается на двести единиц ниже курсора. Податливость
      // (мягкое следование) остаётся для обычной тяги на ногах.
      // Поднимают вверх — значит тело должно идти за рукой, а не отставать.
      // Намерение видно и до того, как стопы оторвались от пола: остаток по
      // высоте больше трети роста таза.
      const hip = (this.motion && this.motion.hipHeight) || 200;
      // За руку/кисть поднимают вверх — тело висит НА этой руке, значит должно
      // идти за ней (иначе персонаж «держит» себя сам, растянув руку).
      const HIGH = ['root', 'waist', 'chest', 'neck', 'head', 'shoulderL', 'shoulderR'];
      // За конечность (руку ИЛИ ногу) тянут выше, чем она может дотянуться —
      // значит поднимают всё тело: оно обязано пойти за точкой, иначе рука
      // просто растянется, а персонаж останется стоять.
      const limbGrab = ['handL', 'handR', 'wristL', 'wristR', 'elbowL', 'elbowR',
        'ankleL', 'ankleR', 'footL', 'footR', 'kneeL', 'kneeR'].includes(this.dragNodeId);
      const reach = (this.motion && this.motion.reach) || 145;
      // «Не дотягивается» имеет смысл только для РУК: тело поднимают за руку,
      // и оно обязано пойти за ней. Ногу за лодыжку не подвешивают — за стопу
      // персонажа не поднимают, и корпус за ногой ехать не должен. Раньше
      // нога попадала в тот же признак: стоило подтянуть лодыжку на 200,
      // включался подъём, и персонаж «улетал» в подвес.
      const armLimb = ['handL', 'handR', 'wristL', 'wristR', 'elbowL', 'elbowR'].includes(this.dragNodeId);
      const overreach = armLimb && remain.length() > reach * 0.5 && remain.y > reach * 0.28;
      const rootBone = this.bones.root;
      // За конечность «поднимают» — с ГИСТЕРЕЗИСОМ по расстоянию курсор-таз.
      // Одного порога мало: пока тело висит на руке, оно само подтягивается к
      // курсору и расстояние падает ниже порога. Признак гас, тело отпускало
      // вниз, расстояние снова росло — и так по кругу. Это была остаточная
      // дрожь при подъёме за кисть (таз прыгал на ±11 единиц за кадр).
      // Включаемся на 0.9 роста таза, выключаемся только ниже 0.55.
      const liftDist = (this.dragTarget && rootBone)
        ? this.dragTarget.y - rootBone.getWorldPosition(new THREE.Vector3()).y
        : 0;
      if (!this._limbLift) {
        if (limbGrab && (liftDist > hip * 0.9 || overreach)) this._limbLift = true;
      } else if (!limbGrab || (liftDist < hip * 0.55 && !overreach)) {
        this._limbLift = false;
      }
      const handAbove = !!this._limbLift;
      // «Поднимают за корпус» и «поднимают за руку вверх» — это висящее тело,
      // оно идёт за захватом. Подъём ноги/стопы так не считается: за стопу
      // персонажа не подвешивают, и корпус за ней ехать не должен.
      const wantLift = !!this.motion && (
        (HIGH.includes(this.dragNodeId)
          && (this.motion.airborne || this.motion.liftIntent || remain.y > hip * 0.35))
        || handAbove);
      // ГИСТЕРЕЗИС. Раньше признак «поднимают» считался заново каждый кадр:
      // тело подпрыгивало к курсору, остаток менял знак, признак гас — и корпус
      // в тот же кадр тянуло назад к нулю. Это давало дрожь в сотни единиц.
      // Теперь состояние держится ещё 0.45 с после последнего «поднимают», а
      // смена режима ещё и сглаживается весом liftW.
      if (wantLift) this._liftHold = 0.45;
      else if (this._liftHold > 0) this._liftHold = Math.max(0, this._liftHold - dt);
      const liftTarget = this._liftHold > 0 ? 1 : 0;
      if (this._liftW === undefined) this._liftW = 0;
      this._liftW += (liftTarget - this._liftW) * Math.min(1, dt * 8);
      if (this._liftW < 1e-3) this._liftW = 0;
      if (this._liftW > 0.999) this._liftW = 1;
      const lifting = this._liftW > 0.5;
      let follow = lifting ? 0.96 : this._bodyFollow(this.dragNodeId);
      // Конечность уже вытянута до предела — дальше тянуть некуда, и остаток
      // ошибки должна забирать вся фигура: иначе персонажа «тянут за руку»,
      // рука растягивается, а тело стоит на месте (шагов не будет никогда).
      // Тащат за руку/ногу по полу: корпус НЕ тянем к курсору, иначе тело
      // съезжает за рукой и стопы просто скользят по полу. Ведёт шагами
      // brain.updatePullWalk (там же и анимация хода), а захват остаётся
      // тянущейся рукой. Подъём вверх — другое дело, там follow большой.
      const hx = (this.dragTarget ? this.dragTarget.x : 0) - rootBone.getWorldPosition(new THREE.Vector3()).x;
      const hz = (this.dragTarget ? this.dragTarget.z : 0) - rootBone.getWorldPosition(new THREE.Vector3()).z;
      const led = limbGrab && !lifting && this.motion && !this.motion.airborne
        && Math.hypot(hx, hz) > hip * 0.5;
      if (led) follow = 0.04;
      else if (limbGrab && !lifting) follow = Math.min(follow, 0.3);
      // За ногу корпус ВВЕРХ не идёт: человека не поднимают за стопу. Тянут
      // ногу вверх — поднимается нога, а тело остаётся на опорной. Иначе
      // лодыжка на 200 единиц утаскивала таз за собой, тот отрывал опорную
      // стопу от пола, и включался подвес — со стороны «персонаж улетел».
      const legGrab = /^(foot|ankle|knee)[LR]$/.test(this.dragNodeId || '');
      if (follow > 0.001 && remain.length() > 0.5) {
        // Корпус сходится к «доле остатка», а не копится бесконечно.
        const goal = remain.multiplyScalar(follow);
        if (legGrab && !lifting) goal.y = 0;
        // Темп подтягивания корпуса: за корпус — быстрее, за конечность —
        // медленнее (там ещё работает IK, суммарный коэффициент должен быть
        // меньше единицы, иначе получается качели).
        const k = lifting
          ? (handAbove ? 0.28 : 0.5)
          : this._followRate(this.dragNodeId);
        // Корпус и верхний захват двигаем НА долю остатка, а не «подтягиваем
        // к доле остатка»: иначе равновесие наступает на половине пути и тело
        // навсегда застревает между курсором и своей позицией (персонаж висел
        // на двести единиц ниже руки). Конечности наоборот: рука/нога должны
        // тянуться сами, корпус за ними почти не идёт.
        // Когда конечность уже вытянута, корпус идёт за тягой НАКОПЛЕНИЕМ:
        // сходиться к «доле остатка» бессмысленно — рука тогда навсегда
        // отстаёт от курсора, и персонаж не идёт, а стоит растянутым.
        if (lifting || this.dragSoft) {
          this.bodyShift[0] += goal.x * k;
          this.bodyShift[1] += goal.y * k;
          this.bodyShift[2] += goal.z * k;
        } else {
          this.bodyShift[0] += (goal.x - this.bodyShift[0]) * k;
          this.bodyShift[1] += (goal.y - this.bodyShift[1]) * k;
          this.bodyShift[2] += (goal.z - this.bodyShift[2]) * k;
        }
        // Страховка от выбросов: за кадр корпус не переезжает больше, чем
        // физически может. Без этого любой скачок признака превращался в
        // «телепорт» на пару сотен единиц — это и читалось как тряска.
        const maxStep = (this._liftW > 0.5 ? 2600 : 700) * dt;
        for (let i = 0; i < 3; i += 1) {
          const before = this.bodyShift[i];
          const step = before - (this._lastShift ? this._lastShift[i] : before);
          if (Math.abs(step) > maxStep) {
            this.bodyShift[i] = (this._lastShift ? this._lastShift[i] : before) + Math.sign(step) * maxStep;
          }
        }
        this._clampArenaShift();
      }
      }
    } else if (this.enabled && this.motion?.mode !== 'limp') {
      // пружинный возврат к позе (лежачий персонаж не встаёт сам)
      this._relax(dt);
    }


    // сдвиг корпуса тоже возвращается пружиной
    if (!this.pinBodyRoot && (!this.dragNodeId || !this.enabled) && this.motion?.mode !== 'limp') {
      for (let i = 0; i < 3; i += 1) {
        const accel = -this.bodyShift[i] * this.stiffness * 0.9 - this.bodyVel[i] * this.damping;
        this.bodyVel[i] += accel * dt;
        this.bodyShift[i] += this.bodyVel[i] * dt;
        if (Math.abs(this.bodyShift[i]) < 0.05 && Math.abs(this.bodyVel[i]) < 0.05) {
          this.bodyShift[i] = 0; this.bodyVel[i] = 0;
        }
      }
    }

    if (!this._lastShift) this._lastShift = [0, 0, 0];
    this._lastShift[0] = this.bodyShift[0];
    this._lastShift[1] = this.bodyShift[1];
    this._lastShift[2] = this.bodyShift[2];

    this._applyOffsets();
    this._applyIdle(dt);
    if (!this.pinBodyRoot) this.walkDip += (this.walkDipTarget - this.walkDip) * Math.min(1, dt * 10);
    if (!this.pinBodyRoot && this.bodyRoot && this.bodyBase) {
      this.bodyRoot.position.set(
        this.bodyBase.x + this.bodyShift[0] + this.sway[0],
        this.bodyBase.y + this.bodyShift[1] + this.sway[1] + this.walkDip,
        this.bodyBase.z + this.bodyShift[2] + this.sway[2]
      );
    }
    if (this.bodyRoot) this.bodyRoot.updateMatrixWorld(true);
    this.refreshNodePositions();

    // «Чувство пола»: опора, равновесие, тряпичная кукла. Считаем уже по
    // обновлённым позициям и тут же применяем результат.
    if (this.motion) {
      this.motion.update(dt);
      if (this.motion.dirty) {
        this.motion.dirty = false;
        this._applyOffsets();
        if (!this.pinBodyRoot && this.bodyRoot && this.bodyBase) {
          this.bodyRoot.position.set(
            this.bodyBase.x + this.bodyShift[0] + this.sway[0],
            this.bodyBase.y + this.bodyShift[1] + this.sway[1] + this.walkDip,
            this.bodyBase.z + this.bodyShift[2] + this.sway[2]
          );
          this.bodyRoot.updateMatrixWorld(true);
        }
        this.refreshNodePositions();
      }
    }

    // После всех обновлений фиксируем именно мировую точку таза. Это не
    // отменяет вращение модели: её origin компенсирует поворот, а кости остаются свободны.
    if (this.pinBodyRoot) {
      this._clearPinnedBodyMotion();
      this._applyPinnedBodyRoot();
      this.refreshNodePositions();
    }

    // Доводка костей крутит их по одной и обновляет только свою матрицу, так
    // что у дочерних мировые матрицы остаются от прошлого кадра. Снаружи это
    // читается как «скелет растянулся» (расстояние плечо—кисть «плывёт»).
    if (this.bodyRoot && this.bodyRoot.updateMatrixWorld) this.bodyRoot.updateMatrixWorld(true);

    // Последний рубеж анатомии на КОСТЯХ. Регдолл держит пределы на частицах,
    // но когда тело стоит/висит на IK, кость стопы можно повернуть как угодно —
    // отсюда и брались «вывернутые стопы» в стойке и в подвесе. Здесь стопа
    // доводится до человеческого угла к голени (40…115°) прямо в мире.
    this._limitAnkles();
  }

  // Стопа не складывается пополам: угол «голень — стопа» в пределах таблицы.
  // Поворачиваем саму кость лодыжки (вместе со стопой) вокруг лодыжки.
  _limitAnkles() {
    const THREE = this.THREE;
    // Берём таблицу напрямую: в `this.limits` хранятся только конусы и сгибы.
    const lim = this.limitSpecs && this.limitSpecs.ankle;
    if (!THREE || !lim || !Number.isFinite(lim.min) || !Number.isFinite(lim.max)) return;
    if (this.limitsEnabled === false) return;
    for (const side of ['L', 'R']) {
      // Нейтраль — своя, из позы покоя (см. _buildRestAngles), допуски —
      // человеческие: 20° тыльного сгибания и 50° подошвенного.
      const restAng = this.restAnkleAngle && this.restAnkleAngle[side];
      const min = Number.isFinite(restAng) && lim.relative
        ? restAng - (lim.relative.dorsi || 0) * DEG
        : lim.min * DEG;
      const max = Number.isFinite(restAng) && lim.relative
        ? restAng + (lim.relative.plantar || 0) * DEG
        : lim.max * DEG;
      const knee = this.bones[`knee${side}`];
      const ankle = this.bones[`ankle${side}`];
      const foot = this.bones[`foot${side}`];
      if (!knee || !ankle || !foot) continue;
      const A = knee.getWorldPosition(new THREE.Vector3());
      const B = ankle.getWorldPosition(new THREE.Vector3());
      const C = foot.getWorldPosition(new THREE.Vector3());
      const u = A.clone().sub(B);
      const v = C.clone().sub(B);
      if (u.lengthSq() < 1e-6 || v.lengthSq() < 1e-6) continue;
      u.normalize();
      v.normalize();
      const ang = Math.acos(Math.max(-1, Math.min(1, u.dot(v))));
      if (ang >= min && ang <= max) continue;
      const target = Math.max(min, Math.min(max, ang));
      let axis = new THREE.Vector3().crossVectors(v, u);
      if (axis.lengthSq() < 1e-8) {
        // Сегменты на одной прямой — крутим вокруг «вбок» тела.
        const lat = this.bones.shoulderL && this.bones.shoulderR
          ? this.bones.shoulderL.getWorldPosition(new THREE.Vector3())
            .sub(this.bones.shoulderR.getWorldPosition(new THREE.Vector3()))
          : new THREE.Vector3(1, 0, 0);
        axis.copy(lat).cross(u);
        if (axis.lengthSq() < 1e-8) axis.set(1, 0, 0);
      }
      axis.normalize();
      // Плавно: не больше ~8° за кадр. Мгновенный «щелчок» на 60° — это уже
      // не предел, а телепорт стопы (та самая «судорога»).
      const delta = Math.max(-0.14, Math.min(0.14, ang - target));
      this._rotateBoneWorld(ankle, axis, delta, { ignoreLimits: true });
      ankle.updateWorldMatrix(true, true);
    }
    // Боковой завал стопы. Сгиб — ещё не вся анатомия: стопа может быть
    // «раскручена» вбок (подвёрнутая лодыжка) при формально верном угле к
    // голени. Держим завал ≤ lateral (45°), иначе в стойке и после захвата за
    // голову/колено остаётся вывернутая стопа.
    const limp = lim.lateral;
    if (!Number.isFinite(limp)) return;
    const maxLat = Math.sin(limp * DEG);
    const up = this.bones.chest && this.bones.root
      ? this.bones.chest.getWorldPosition(new THREE.Vector3())
        .sub(this.bones.root.getWorldPosition(new THREE.Vector3()))
      : new THREE.Vector3(0, 1, 0);
    if (up.lengthSq() < 1e-8) return;
    up.normalize();
    let lat = this.bones.shoulderL && this.bones.shoulderR
      ? this.bones.shoulderL.getWorldPosition(new THREE.Vector3())
        .sub(this.bones.shoulderR.getWorldPosition(new THREE.Vector3()))
      : new THREE.Vector3(1, 0, 0);
    lat.addScaledVector(up, -lat.dot(up));
    if (lat.lengthSq() < 1e-8) return;
    lat.normalize();
    const fwd = new THREE.Vector3().crossVectors(up, lat).normalize();
    for (const side of ['L', 'R']) {
      const knee = this.bones[`knee${side}`];
      const ankle = this.bones[`ankle${side}`];
      const foot = this.bones[`foot${side}`];
      if (!knee || !ankle || !foot) continue;
      const A = knee.getWorldPosition(new THREE.Vector3());
      const B = ankle.getWorldPosition(new THREE.Vector3());
      const C = foot.getWorldPosition(new THREE.Vector3());
      const u = A.clone().sub(B);
      const v = C.clone().sub(B);
      if (u.lengthSq() < 1e-6 || v.lengthSq() < 1e-6) continue;
      u.normalize(); v.normalize();
      const latAxis = new THREE.Vector3().crossVectors(fwd, u);
      if (latAxis.lengthSq() < 1e-8) continue;
      latAxis.normalize();
      const s = v.dot(latAxis);
      if (Math.abs(s) <= maxLat) continue;
      const want = Math.sign(s) * maxLat;
      const v2 = v.clone().addScaledVector(latAxis, want - s).normalize();
      const rotAxis = new THREE.Vector3().crossVectors(v, v2);
      if (rotAxis.lengthSq() < 1e-10) continue;
      rotAxis.normalize();
      const angle = Math.acos(Math.max(-1, Math.min(1, v.dot(v2))));
      // Завал правим смелее, чем сгиб: это не «щелчок» рабочего сустава, а
      // выкрученная лодыжка, которую надо вернуть в человеческое положение.
      const delta = Math.min(0.45, angle);
      this._rotateBoneWorld(ankle, rotAxis, delta, { ignoreLimits: true });
      ankle.updateWorldMatrix(true, true);
    }
  }

  // Убираем остаточное проникновение: откатываем повороты «лишних» костей
  // к позе покоя, пока коллизия не исчезнет (несколько итераций).
  _resolvePenetration(dt = 1 / 60) {
    if (!this.collisionsEnabled) return;
    // МЯГКОЕ вытеснение. Раньше на каждом проходе поворот кости умножался на
    // 0.78 (до шести проходов за кадр) — то есть поза за один кадр падала до
    // четверти и тут же восстанавливалась IK. Именно это и было видно как
    // сильная тряска, когда персонажа держат за руку: точка непрерывно
    // «схлопывалась и раздувалась». Теперь вытеснение — как мягкое
    // ограничение: небольшая доля за кадр, зависящая от dt.
    const allowed = this._dragBones || new Set();
    // Сила вытеснения зависит от ГЛУБИНЫ проникновения: касание (пара единиц)
    // почти не трогает позу — иначе сустав дрожит на границе; глубокое
    // проникновение выталкивается быстро.
    // «Мёртвая зона» касания. Сегменты заданы толстыми капсулами, поэтому в
    // любой плотной позе (рука поднята к голове, локоть прижат к корпусу) пара
    // «конечность-корпус» перекрывается на 1-3 единицы тела высотой 400 —
    // это касание, а не проникновение. Раньше даже такая мелочь гасила
    // поворот сустава на четверть за проход, и подъём за локоть/плечо дрожал.
    // Теперь сила вытеснения считается от ГЛУБИНЫ СВЕРХ ДОПУСКА, а допуск
    // пропорционален масштабу модели.
    const graze = 3.2 * (this.colliderScale || 1);
    const keepFor = (depth) => {
      const excess = Math.max(0, (depth || 0) - graze);
      const push = Math.min(0.6, excess / 7);
      return 1 - push * Math.min(1, dt * 30);
    };
    let keep = Math.max(0.9, Math.min(0.995, Math.exp(-dt * 4.5)));
    // Кость, которой управляет IK (звено цепи захвата), гасим в разы мягче.
    // Раньше вытеснение срезало ей до двух третей поворота за кадр, IK в
    // следующем кадре возвращал его — и получалась дрожь на десятки единиц
    // (та самая «тряска», когда тянут за щиколотку вверх). Проникновение при
    // этом не растёт: IK-поворот и так проверяется на столкновение.
    let gentle = keep;
    const setKeep = (v) => {
      keep = v;
      gentle = Math.max(0.94, 1 - (1 - v) * 0.22);
    };
    const dampChain = () => {
      const chainBone = (this.dragChain || []).find((b) => {
        const o = this.offset.get(b);
        return o && this._quatToVector(o).length() > 0.05;
      });
      if (!chainBone) return false;
      const o = this.offset.get(chainBone);
      const legDrag = /^(ankle|foot|knee)[LR]$/.test(this.dragNodeId || '');
      o.copy(this._vectorToQuat(this._quatToVector(o).multiplyScalar(legDrag ? gentle : keep)));
      chainBone.quaternion.copy(o).multiply(this.rest.get(chainBone).quat);
      chainBone.updateWorldMatrix(true, true);
      return true;
    };
    for (let pass = 0; pass < 3; pass += 1) {
      const hit = this.checkCollision();
      if (!hit) return;
      setKeep(keepFor(hit.depth));
      // Касание в пределах допуска не трогает позу вообще.
      if (keep > 0.999) return;
      // Гасим поворот только у костей, которые реально тянет пользователь:
      // раньше чужая пара (например, рука-корпус при тяге за ногу) «сдувала»
      // позу рук, и они обвисали.
      const involved = [hit.a, hit.b].filter((id) => allowed.has(id));
      if (!involved.length && !(this.dragChain || []).length) return;
      // Ослабляем ту кость захвата, которая реально уводит конечность в тело:
      // сама схваченная точка своей позицией не управляет.
      let target = null;
      let best = 0.02;
      for (const id of allowed) {
        if (id === this.dragNodeId) continue;
        const bone = this.bones[id];
        const o = bone && this.offset.get(bone);
        if (!o) continue;
        const len = this._quatToVector(o).length();
        if (len > best) { best = len; target = bone; }
      }
      const off = target ? this.offset.get(target) : null;
      const rv = off ? this._quatToVector(off) : null;
      if (!rv || rv.length() < 0.02) {
        if (!dampChain()) return;
        continue;
      }
      const legDrag = /^(ankle|foot|knee)[LR]$/.test(this.dragNodeId || '');
      const driven = legDrag && !!(this.dragChain && this.dragChain.includes(target));
      off.copy(this._vectorToQuat(rv.multiplyScalar(driven ? gentle : keep)));
      target.quaternion.copy(off).multiply(this.rest.get(target).quat);
      target.updateWorldMatrix(true, true);
      this.bones[this.dragNodeId]?.updateWorldMatrix(true, true);
    }
  }

  // Сколько «всего тела» едет за точкой: за таз — всё, за кисть — почти нет.
  _bodyFollow(nodeId) {
    // Таз и живот — «ведущие»: за них персонажа действительно переносят, и
    // корпус идёт за рукой почти целиком.
    if (nodeId === 'root') return 0.9;
    if (nodeId === 'waist') return 0.74;
    // Всё, что выше живота (грудь, шея, голова, плечи), ведёт себя податливо:
    // корпус догоняет руку мягко и с задержкой, а основную работу делает
    // изгиб спины. Раньше здесь стояло 0.9 — персонаж разворачивался монолитом
    // «от плеч до таза», будто его держат за штангу.
    if (nodeId === 'chest') return 0.22;
    if (nodeId === 'neck') return 0.18;
    if (nodeId === 'head') return 0.16;
    if (['shoulderL', 'shoulderR'].includes(nodeId)) return 0.12;
    // Бёдра — часть таза, но нога всё же не тащит весь персонаж.
    if (['hipL', 'hipR'].includes(nodeId)) return 0.35;
    // За кисть/стопу тянут ВЕСЬМО тело: если персонажа тащат за руку, он не
    // может «растянуть» её и остаться на месте — его ведут, и он вынужден
    // переставлять ноги. Поэтому кисть и стопа тянут корпус почти как таз, но
    // с задержкой (см. _followRate) — тяга доходит через руку, а не рывком.
    if (['handL', 'handR', 'wristL', 'wristR'].includes(nodeId)) return 0.52;
    if (['footL', 'footR', 'ankleL', 'ankleR'].includes(nodeId)) return 0.42;
    // Колено и локоть — середина конечности: рука/нога тянется, но и тело
    // заметно ведут.
    if (['kneeL', 'kneeR', 'elbowL', 'elbowR'].includes(nodeId)) return 0.3;
    return 0.12;
  }

  // Насколько быстро корпус догоняет захват. Для верхней части — медленнее:
  // тело «доезжает» за рукой, а не приклеено к ней.
  _followRate(nodeId) {
    if (this._softGrip(nodeId)) return 0.085;
    // За конец конечности тянут «через рычаг»: корпус догоняет с задержкой,
    // чтобы тело не прыгало за курсором кадр в кадр.
    if (['handL', 'handR', 'wristL', 'wristR', 'footL', 'footR'].includes(nodeId)) return 0.16;
    return 0.25;
  }

  // Верхний захват: корпус должен гнуться, а не ехать монолитом.
  _softGrip(nodeId) {
    return ['chest', 'neck', 'head', 'shoulderL', 'shoulderR'].includes(nodeId);
  }

  // Idle-анимация: лёгкое дыхание, покачивание корпуса и рук.
  // При захвате и отпускании её вес плавно уходит/возвращается.
  _applyIdle(dt) {
    const wantsIdle = this.idle && !this.dragNodeId && this.motion?.mode !== 'limp';
    const targetWeight = wantsIdle ? 1 : 0;
    const blend = 1 - Math.exp(-Math.max(0, dt) / 0.16);
    this._idleWeight += (targetWeight - this._idleWeight) * blend;
    if (Math.abs(targetWeight - this._idleWeight) < 1e-3) this._idleWeight = targetWeight;
    const weight = this._idleWeight;
    if (weight <= 1e-4) return;
    this.idleTime += dt;
    const t = this.idleTime;
    const breath = (Math.sin(t * 1.1) * 0.9 + Math.sin(t * 2.3) * 0.25) * weight;
    const sway = (Math.sin(t * 0.62) * 0.55 + Math.sin(t * 1.7) * 0.12) * weight;
    const bones = ['chest', 'waist', 'neck', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'hipL', 'hipR'];
    const amount = {
      chest: [breath * 0.012, 0, 0],
      waist: [breath * 0.004, 0, sway * 0.010],
      neck: [-breath * 0.006, sway * 0.012, 0],
      shoulderL: [0, 0, -breath * 0.018],
      shoulderR: [0, 0, breath * 0.018],
      elbowL: [breath * 0.020, 0, 0],
      elbowR: [breath * 0.020, 0, 0],
      hipL: [0, 0, sway * 0.008],
      hipR: [0, 0, -sway * 0.008]
    };
    for (const id of bones) {
      const bone = this.bones[id];
      if (!bone) continue;
      const rest = this.rest.get(bone);
      if (!rest) continue;
      const a = amount[id];
      if (!a) continue;
      const THREE = this.THREE;
      const wobble = new THREE.Quaternion().setFromEuler(new THREE.Euler(a[0], a[1], a[2]));
      // Дыхание — ДОБАВКА поверх текущей позы, а не замена смещения.
      // Раньше здесь смещение переписывалось позой покоя, и в первый же кадр
      // после отпускания захвата рука «щёлкала» к телу (поза мгновенно
      // заменялась на спокойную — это и был телепорт при отпускании).
      bone.quaternion.multiply(wobble);
      // Кости FBX не обновляют локальную матрицу сами.
      bone.updateMatrix();
    }
    // В Spring IK дыхание меняет только суставы: корень остаётся на мировой опоре.
    if (!this.pinBodyRoot && this.bodyRoot && this.bodyBase) {
      this.bodyRoot.position.y = this.bodyBase.y + (this.bodyShift[1] || 0) + this.walkDip + Math.sin(t * 1.1) * 0.35 * weight;
    }
  }

  _relax(dt) {
    const THREE = this.THREE;
    // Жёсткость/демпфирование из UI переводим в масштаб угловой пружины, но
    // ограничиваем сверху: иначе конечность «бьёт током» — возвращается в позу
    // за пару кадров. Верхняя граница даёт плавный возврат ~0.5 с.
    // relaxScale — общий множитель темпа: во время «вставания» после
    // регдолла тело разгибается медленнее, а не выстреливает в стойку.
    const scale = this.relaxScale === undefined ? 1 : this.relaxScale;
    const k = Math.min(this.stiffness * 14, 120) * scale;
    const c = Math.min(this.damping * 3.2, 2 * Math.sqrt(k) * 1.5);
    let settled = true;
    for (const [bone, off] of this.offset) {
      const target = this.poseOffset.get(bone) || new THREE.Quaternion();
      const cur = this._quatToVector(off);
      const goal = this._quatToVector(target);
      const vel = this.vel.get(bone);
      if (cur.distanceTo(goal) < 1e-3 && vel.length() < 1e-2) {
        off.copy(target);
        vel.set(0, 0, 0);
        continue;
      }
      settled = false;
      const accel = goal.clone().sub(cur).multiplyScalar(k).add(vel.clone().multiplyScalar(-c));
      vel.add(accel.multiplyScalar(dt));
      const vmax = 30 * Math.max(0.25, scale);
      if (vel.length() > vmax) vel.setLength(vmax);
      cur.add(vel.clone().multiplyScalar(dt));
      off.copy(this._limitOffset(bone, this._vectorToQuat(cur)));
    }
    this._settled = settled;
  }

  _applyOffsets() {
    const rigid = this.rigidJoints;
    for (const [bone, off] of this.offset) {
      const rest = this.rest.get(bone);
      if (!rest) continue;
      // Жёсткий сустав игнорирует накопленный offset — только поза родителя.
      const use = rigid && rigid.has(bone) ? IDENTITY_QUAT : off;
      bone.quaternion.copy(use).multiply(rest.quat);
      bone.updateMatrix();
    }
    if (this.bodyRoot) this.bodyRoot.updateMatrixWorld(true);
    const anyBone = Object.values(this.bones)[0];
    if (anyBone && anyBone.parent) anyBone.parent.updateMatrixWorld(true);
  }

  // ---------- снимки ----------
  snapshot() {
    const offsets = {};
    const boneQuats = {};
    for (const [nodeId, bone] of Object.entries(this.bones)) {
      // Для сохранения берём ЦЕЛЕВУЮ позу, а не текущее состояние пружины:
      // иначе в снимок попадает недоехавшая поза и после загрузки сустав
      // продолжает «доезжать» в случайную сторону.
      const off = this.poseOffset.get(bone) || this.offset.get(bone);
      if (!off) continue;
      offsets[nodeId] = { x: off.x, y: off.y, z: off.z, w: off.w };
    }
    // Все кости скелета (включая промежуточные, без «точек»): так поза
    // восстанавливается один в один, без перекоса корпуса.
    for (const [bone, off] of this.offset) {
      const target = this.poseOffset.get(bone) || off;
      if (!bone.name) continue;
      boneQuats[bone.name] = [target.x, target.y, target.z, target.w];
    }
    return {
      poseName: this.poseName,
      enabled: this.enabled,
      stiffness: this.stiffness,
      damping: this.damping,
      bodyShift: [...this.bodyShift],
      // «Новое место» персонажа: если его сдвинули, проект сохраняет позицию.
      bodyBase: this.bodyBase ? [this.bodyBase.x, this.bodyBase.y, this.bodyBase.z] : null,
      // И разворот: персонаж стоит так, как его оставили, а не «в исходную сторону».
      yaw: this.motion ? (this.motion.yaw || 0) : 0,
      offsets,
      boneQuats
    };
  }

  restore(snapshot = {}) {
    if (!this.THREE) return;
    const THREE = this.THREE;
    this.poseName = snapshot.poseName || 'relaxed';
    this.enabled = snapshot.enabled !== false;
    this.setTuning({ stiffness: snapshot.stiffness, damping: snapshot.damping });
    this.clearDrag();

    // Сначала убираем всё, что осталось от падения/наклона: после загрузки
    // персонаж стоит ровно, а не «догружается» в позе тряпичной куклы.
    const onGetUp = this.onGetUp;
    this.onGetUp = null; // при загрузке проекта не показываем «снова на ногах»
    this.motion?.getUp();
    this.onGetUp = onGetUp;
    if (this.bodyRoot) {
      this.bodyRoot.quaternion.copy(this.motion?.baseQuat || new THREE.Quaternion());
      const yawQ = this.motion?.yawQuat ? this.motion.yawQuat() : null;
      if (yawQ) this.bodyRoot.quaternion.premultiply(yawQ);
      if (this.bodyBase) this.bodyRoot.position.copy(this.bodyBase);
      this.bodyRoot.updateMatrixWorld(true);
    }
    this.bodyShift = [0, 0, 0];
    this.bodyVel = [0, 0, 0];
    this.sway = [0, 0, 0];
    // Куда персонажа поставили — туда он и грузится.
    if (this.bodyBase && Array.isArray(snapshot.bodyBase)) {
      this.bodyBase.set(snapshot.bodyBase[0], snapshot.bodyBase[1], snapshot.bodyBase[2]);
    }
    // И с тем же разворотом, с каким его сохранили. Стойку поворачиваем на ту
    // же дельту, иначе корпус смотрит в одну сторону, а стопы стоят «по-старому».
    if (this.motion && Number.isFinite(snapshot.yaw)) {
      let d = snapshot.yaw - (this.motion.yaw || 0);
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      if (Math.abs(d) > 1e-4 && this.motion.rotateStance) this.motion.rotateStance(d);
      this.motion.yaw = snapshot.yaw;
      this.motion.yawTarget = snapshot.yaw;
    }

    // Смещение таза — только в физически возможных пределах.
    const limitXZ = this.motion?.hipHeight || 200;
    const limitDown = this.motion?.maxCrouch || 80;
    if (Array.isArray(snapshot.bodyShift)) {
      this.bodyShift = [
        clampFinite(snapshot.bodyShift[0], -limitXZ, limitXZ),
        clampFinite(snapshot.bodyShift[1], -limitDown, limitDown * 0.25),
        clampFinite(snapshot.bodyShift[2], -limitXZ, limitXZ)
      ];
    }

    // Позу ставим в ОБА слоя: offset — текущее состояние пружины,
    // poseOffset — цель. Без второго слоя пружина тянет суставы назад к
    // позе по умолчанию, и рука проезжает сквозь тело.
    const byName = new Map();
    for (const bone of this.rest.keys()) if (bone.name) byName.set(bone.name, bone);
    const put = (bone, q) => {
      const quat = new THREE.Quaternion(q.x, q.y, q.z, q.w).normalize();
      this.offset.get(bone)?.copy(quat);
      this.poseOffset.get(bone)?.copy(quat);
      this.vel.get(bone)?.set(0, 0, 0);
    };
    for (const [name, q] of Object.entries(snapshot.boneQuats || {})) {
      const bone = byName.get(name);
      if (!bone) continue;
      put(bone, { x: q[0], y: q[1], z: q[2], w: q[3] });
    }
    if (snapshot.offsets) {
      for (const [nodeId, q] of Object.entries(snapshot.offsets)) {
        const bone = this.bones[nodeId];
        if (bone) put(bone, q);
      }
    }
    this.idle = this.poseName === 'relaxed';
    this._applyOffsets();
    if (this.bodyRoot && this.bodyBase) {
      // Восстанавливаем итоговую сохранённую позицию до следующего кадра,
      // чтобы якорь снимался не с промежуточного bodyBase.
      this.bodyRoot.position.set(
        this.bodyBase.x + this.bodyShift[0] + this.sway[0],
        this.bodyBase.y + this.bodyShift[1] + this.sway[1] + this.walkDip,
        this.bodyBase.z + this.bodyShift[2] + this.sway[2]
      );
      this.bodyRoot.parent?.updateWorldMatrix?.(true, false);
      this.bodyRoot.updateMatrixWorld(true);
      if (this.pinBodyRoot) {
        this.bodyBase.copy(this.bodyRoot.position);
        this._clearPinnedBodyMotion();
      }
      this.captureRootAnchorWorld();
      this._applyPinnedBodyRoot();
    }
    this.refreshNodePositions();
  }
}

// Восстановление из снимка: значения приходят извне, поэтому NaN трактуем
// как 0, а границы — обычный clamp из spring-ik-math.
function clampFinite(v, lo, hi) {
  const n = Number(v);
  return Number.isFinite(n) ? clamp(n, lo, hi) : 0;
}
