import { resolveCineCamConfig } from '../config/cinecam-config.js';

// ---------- Переиспользуемая камера от третьего лица ----------------------
//
// Камера построена на чистой логике без привязки к three.js/DOM, чтобы её можно
// было подключать к разным проектам и настраивать через конфигурацию:
//
// 1. ВЕРТИКАЛЬНАЯ ГИСТЕРЕЗИСНАЯ ЗАДЕРЖКА ВЫСОТЫ (как в GTA V / GTA IV)
//    Камера НЕ следует за высотой персонажа мгновенно. Мелкое изменение высоты
//    опоры (меньше 1/4 роста персонажа ≈ 45 см) выдерживается в «зоне ожидания»
//    ~1.2 секунды, и персонаж свободно гуляет по экрану вверх-вниз в этой полосе
//    (пандусы, бугры, мелкие ступени — камера не «дышит» и не дёргается), а уже
//    потом камера медленно и плавно догоняет новый уровень. Резкие большие
//    изменения (падение с крыши, телепорт, крутая лестница) догоняются сразу.
//    Есть жёсткий предел отставания, чтобы персонаж никогда не ушёл из кадра.
//
// 2. ПОРТРЕТНАЯ КАМЕРА У ШЕИ (< 3 м)
//    При приближении ближе 3 метров фокус плавно переходит от груди к шее:
//    - персонаж СМОТРИТ в камеру → портретная компоновка по фактической шее;
//    - персонаж НЕ смотрит в камеру → компоновка у плеча, как в GTA V.
//    Когда прицел скрыт, вся вертикальная точка фокуса опускается на 10% от
//    высоты над опорой — умеренно ниже исходной компоновки.
//    На близкой дистанции прицел автоматически скрывается.
//
// 3. ДИНАМИКА GTA V
//    - мягкий демпфированный орбитальный шлейф (камера чуть отстаёт в движении);
//    - при спринте штанга слегка растягивается назад и FOV увеличивается (speed feel);
//    - упреждение фокуса по направлению движения (movement lead);
//    - сокрытие штанги за препятствиями: камера быстро «съезжает» внутрь при
//      блокировке обзора и медленно возвращается обратно, как в играх Rockstar.

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function clamp01(v) {
  return clamp(v, 0, 1);
}

function smoothstep01(v, lo, hi) {
  const span = hi - lo;
  if (!(span > 1e-6)) return v >= hi ? 1 : 0;
  const t = clamp01((v - lo) / span);
  return t * t * (3 - 2 * t);
}

function dampMix(current, target, lambda, dt) {
  return current + (target - current) * (1 - Math.exp(-lambda * Math.max(0, dt)));
}

/** Угол в диапазон (-π, π] — как camera-yaw минус heading, без скачков через ±π. */
function wrapAnglePi(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export class CineCamRig {
  constructor(options = {}) {
    this.config = null;
    this.applyConfig(options.config || options);
    const { zoom } = this.config;

    // Состояние
    this.anchorYM = 0; // гистерезисная опорная высота камеры
    this.holdTimerSec = 0;
    this.lastHoldSign = 0;
    this.chasingHeight = false; // режим полной догонки после заметного скачка
    this.focusXM = 0;
    this.focusYM = 0;
    this.focusZM = 0;
    this.appliedDistanceM =
      options.initialDistanceM != null ? options.initialDistanceM : zoom.initialDistanceM;
    this.boomBlockedLimitM = Infinity;
    this.boomClearTimerSec = 0;
    this.reticleHidden = false;
    this.focusMode = 'normal'; // 'normal' | 'close-gta' | 'portrait-neck'
    this.lastYaw = 0;
    this.lastPitch = 0;
    this.closeT = 0;
    this.lookingAtCamera = false;
    this.faceOn01 = 0;
    this.shoulderSide = 1; // сглаженная сторона плеча: +1 справа, -1 слева
    this.shoulderSideTarget = 1;
  }

  /**
   * Перечитывает компоновку без сброса состояния камеры. Нужна, когда
   * параметры меняются на лету — например при смене роста персонажа
   * (`applyCineCamBodyHeight`): фокус, штанга и гистерезис остаются на месте,
   * меняются только «телесные» метры.
   */
  applyConfig(config) {
    this.config = resolveCineCamConfig(config || {});
    const { height, framing, movement } = this.config;

    // Адаптированные плоские поля сохраняют простой API обновления и телеметрии.
    this.bodyHeightM = height.bodyHeightM;
    this.heightHoldDelaySec = height.holdDelaySec;
    this.heightBandFraction = height.bandFraction;
    this.heightDeadbandM = height.deadbandM;
    this.heightHardCapFraction = height.hardCapFraction;
    this.heightCreepLambda = height.creepLambda;
    this.heightCreepMaxSpeed = height.creepMaxSpeedMps;
    this.heightFastLambda = height.fastLambda;
    this.heightChaseTailLambda = height.chaseTailLambda;
    this.heightTeleportSnapM = height.teleportSnapM;

    this.portraitDistanceM = framing.portraitDistanceM;
    this.minBoomDistanceM = framing.minBoomDistanceM;
    this.lookAtCameraDot = framing.lookAtCameraDot;
    this.shoulderOffsetCloseM = framing.shoulderOffsetCloseM;
    this.closeLateralExtraM = framing.closeLateralExtraM;
    this.closeLateralCurve = framing.closeLateralCurve;
    this.sideSwapOnRad = framing.sideSwapOnRad;
    this.shoulderSideLambda = framing.shoulderSideLambda;
    this.farOffsetLateralM = framing.farOffsetLateralM;
    this.farOffsetUpM = framing.farOffsetUpM;
    this.zoomScaleRefM = framing.zoomScaleReferenceM;
    this.zoomRiseFraction = framing.zoomRiseFraction;
    this.zoomShiftFraction = framing.zoomShiftFraction;
    this.chestRelStandM = framing.chestHeightStandM;
    this.chestRelCrouchM = framing.chestHeightCrouchM;
    this.chestRelProneM = framing.chestHeightProneM;
    this.neckRelStandM = framing.neckHeightStandM;
    this.neckRelCrouchM = framing.neckHeightCrouchM;
    this.neckRelProneM = framing.neckHeightProneM;
    this.neckLocalMinM = framing.neckLocalMinM;
    this.neckLocalMaxScale = framing.neckLocalMaxScale;
    this.noReticleFocusHeightScale = framing.noReticleFocusHeightScale;

    this.sprintPullbackM = movement.sprintPullbackM;
    this.moveLeadMaxM = movement.moveLeadMaxM;
    this.moveLeadSeconds = movement.moveLeadSeconds;
    this.focusFollowLambda = movement.focusFollowLambda;
    this.boomShrinkLambda = movement.boomShrinkLambda;
    this.boomRestoreLambda = movement.boomRestoreLambda;
    this.boomUserZoomLambda = movement.boomUserZoomLambda;
    this.boomClearDelaySec = movement.boomClearDelaySec;
    this.reticleHideDistanceM = movement.reticleHideDistanceM;
    this.reticleShowDistanceM = movement.reticleShowDistanceM;
    this.fovSprintBoost = movement.fovSprintBoostDeg;

    return this.config;
  }

  /** Сброс состояния (вход в игровой режим / телепорт на другую карту). */
  reset(xM, groundYM, zM, distanceM, yaw = this.lastYaw, pitch = this.lastPitch) {
    this.anchorYM = groundYM;
    this.holdTimerSec = 0;
    this.lastHoldSign = 0;
    this.chasingHeight = false;
    this.focusXM = xM;
    this.focusYM = groundYM + this.neckRelStandM;
    this.focusZM = zM;
    if (distanceM != null) this.appliedDistanceM = distanceM;
    this.reticleHidden = this.appliedDistanceM < this.reticleHideDistanceM;
    if (Number.isFinite(yaw)) this.lastYaw = wrapAnglePi(yaw);
    if (Number.isFinite(pitch)) this.lastPitch = pitch;
    this.shoulderSide = 1;
    this.shoulderSideTarget = 1;
    this.boomBlockedLimitM = Infinity;
    this.boomClearTimerSec = 0;
  }

  /**
   * Боковое смещение тела в кадре на близкой дистанции, м.
   * `close01` — близость камеры: 0 на портретной дистанции (тело по центру),
   * 1 у минимальной штанги (тело максимально сбоку). Базовый член линейный,
   * добавка — по степенной кривой, поэтому основное смещение появляется уже
   * там, где прицел скрывается, и заметнее всего вплотную.
   */
  closeLateral(close01) {
    const t = clamp01(close01);
    const curve = Number.isFinite(this.closeLateralCurve) && this.closeLateralCurve > 0
      ? this.closeLateralCurve
      : 1;
    return this.shoulderOffsetCloseM * t + this.closeLateralExtraM * Math.pow(t, curve);
  }

  chestRelativeHeight(crouch01, prone01) {
    const stand01 = Math.max(0, 1 - crouch01 - prone01);
    return (
      stand01 * this.chestRelStandM +
      crouch01 * this.chestRelCrouchM +
      prone01 * this.chestRelProneM
    );
  }

  neckRelativeHeight(crouch01, prone01) {
    const stand01 = Math.max(0, 1 - crouch01 - prone01);
    return (
      stand01 * this.neckRelStandM +
      crouch01 * this.neckRelCrouchM +
      prone01 * this.neckRelProneM
    );
  }

  /** Порог «мелкого» изменения высоты: 1/4 роста персонажа (≈45 см). */
  get heightBandM() {
    return this.heightBandFraction * this.bodyHeightM;
  }

  /**
   * Шаг обновления камеры.
   * @param {number} dt секунды
   * @param {object} input
   *   xM, zM             — позиция персонажа (таз) в метрах
   *   groundYM           — уровень опоры под стопами (точка съёма высоты), метры
   *   yaw, pitch         — орбитальные углы камеры, рад
   *   targetDistanceM    — желаемая длина штанги (колесо мыши), метры
   *   facingYaw          — куда повёрнут персонаж, рад
   *   crouch01, prone01  — бленды стоек
   *   velXM, velZM       — горизонтальная скорость персонажа, м/с
   *   verticalVelM       — вертикальная скорость, м/с
   *   sprint01           — бленд спринта 0..1
   *   neckXM, neckYM, neckZM — (необязательно) фактическая мировая позиция шеи
   *   resolveObstructionM(fx,fy,fz, dx,dy,dz, dist) -> clampedDist (необязательно)
   * @returns {{cam:{x,y,z}, focus:{x,y,z}, distanceM:number, closeT:number,
   *            lookingAtCamera:boolean, focusMode:string, reticleVisible:boolean, fovDeg:null}}
   */
  update(dt, input) {
    const safeDt = clamp(dt || 0.016, 1 / 240, 0.1);
    const xM = input.xM || 0;
    const zM = input.zM || 0;
    const groundYM = input.groundYM || 0;
    const crouch01 = clamp01(input.crouch01 || 0);
    const prone01 = clamp01(input.prone01 || 0);

    // ---------------------------------------------------------------------
    // 1. Вертикальная гистерезисная задержка высоты опоры (как в GTA V)
    // ---------------------------------------------------------------------
    const bandM = this.heightBandM; // 1/4 роста
    const hardCapM = Math.max(bandM * 1.25, this.heightHardCapFraction * this.bodyHeightM);
    const err = groundYM - this.anchorYM;
    const absErr = Math.abs(err);
    const sign = absErr > 1e-6 ? Math.sign(err) : this.lastHoldSign;
    const vy = Math.abs(input.verticalVelM || 0);

    // Мёртвая зона глушит только свежий дребезг, но уже начатое удержание/
    // заползание доводится до полной сходимости (иначе камера замирала бы
    // на 4.5 см ниже/выше нового уровня навсегда)
    const settledEpsM = 0.006;
    const isFreshNoise = absErr <= this.heightDeadbandM && this.holdTimerSec === 0;

    if (absErr > this.heightTeleportSnapM) {
      // Телепорт / смена карты — мгновенная установка уровня камеры
      this.anchorYM = groundYM;
      this.holdTimerSec = 0;
      this.lastHoldSign = 0;
      this.chasingHeight = false;
    } else if (isFreshNoise) {
      // Микродребезг стопы на неровной земле — камера неподвижна
      this.lastHoldSign = 0;
    } else if (absErr <= settledEpsM) {
      // Догнали новый уровень — успокаиваемся
      this.holdTimerSec = 0;
      this.lastHoldSign = 0;
      this.chasingHeight = false;
    } else {
      // Резкий скачок (заметнее 1/4 роста) или быстрый вертикальный полёт
      // запускает режим догонки ДО КОНЦА — без новых пауз на «хвосте»
      if (absErr > bandM || vy > 3.4) this.chasingHeight = true;

      if (this.chasingHeight) {
        // Догоняем новый уровень: быстро на большой дистанции,
        // плавно затухая на остатке (как естественное движение в GTA V)
        const chaseLambda = absErr > bandM ? this.heightFastLambda : this.heightChaseTailLambda;
        this.anchorYM = dampMix(this.anchorYM, groundYM, chaseLambda, safeDt);
        this.holdTimerSec = 0;
        this.lastHoldSign = sign;
      } else {
        // Мелкое изменение (< 1/4 роста): сначала выдерживаем паузу ~1.2 с,
        // персонаж свободно поднимается/опускается в кадре, затем медленно
        // подтягиваем камеру к новому уровню
        if (sign !== this.lastHoldSign) {
          this.holdTimerSec = 0;
          this.lastHoldSign = sign;
        }
        this.holdTimerSec += safeDt;
        if (this.holdTimerSec >= this.heightHoldDelaySec) {
          let step = err * (1 - Math.exp(-this.heightCreepLambda * safeDt));
          const maxStep = this.heightCreepMaxSpeed * safeDt;
          step = clamp(step, -maxStep, maxStep);
          this.anchorYM += step;
        }
      }
    }

    // Жёсткий предел отставания: персонаж никогда не уходит из кадра
    const capErr = groundYM - this.anchorYM;
    if (Math.abs(capErr) > hardCapM) {
      this.anchorYM = groundYM - Math.sign(capErr) * hardCapM;
      this.holdTimerSec = this.heightHoldDelaySec;
    }

    // ---------------------------------------------------------------------
    // 2. Длина штанги: спринт-растяжение, сокрытие за препятствиями
    // ---------------------------------------------------------------------
    const sprint01 = clamp01(input.sprint01 || 0);
    const baseTargetDistM =
      clamp(input.targetDistanceM != null ? input.targetDistanceM : 3.1, this.minBoomDistanceM, 40) +
      this.sprintPullbackM * sprint01;

    // Не подменяем невалидный угол нулём: после NaN камера могла бы
    // мгновенно перескочить на противоположную сторону. Держим последний
    // конечный курс и обновляем его только валидным вводом.
    if (Number.isFinite(input.yaw)) this.lastYaw = wrapAnglePi(input.yaw);
    if (Number.isFinite(input.pitch)) this.lastPitch = input.pitch;
    const yaw = this.lastYaw;
    const pitch = this.lastPitch;
    const boomDx = Math.sin(yaw) * Math.cos(pitch);
    const boomDy = Math.sin(pitch);
    const boomDz = Math.cos(yaw) * Math.cos(pitch);

    let rawLimitM = baseTargetDistM;
    if (typeof input.resolveObstructionM === 'function') {
      const clamped = input.resolveObstructionM(
        this.focusXM || xM,
        isFinite(this.focusYM) ? this.focusYM : this.anchorYM + this.neckRelativeHeight(crouch01, prone01),
        this.focusZM || zM,
        boomDx,
        boomDy,
        boomDz,
        baseTargetDistM
      );
      if (isFinite(clamped)) rawLimitM = clamp(clamped, 0.45, baseTargetDistM);
    }

    // Гистерезис блокировки штанги: на грани препятствия (угол стены, край холма)
    // луч попеременно то задевает, то освобождается — без гистерезиса камера
    // «помпила» бы туда-сюда с рывками до метра за кадр. Держим блокировку,
    // пока путь непрерывно не очищается ~0.22 с.
    if (rawLimitM < baseTargetDistM - 0.02) {
      this.boomBlockedLimitM = Math.min(
        isFinite(this.boomBlockedLimitM) ? this.boomBlockedLimitM : rawLimitM,
        rawLimitM
      );
      this.boomClearTimerSec = 0;
    } else {
      this.boomClearTimerSec += safeDt;
      if (this.boomClearTimerSec >= this.boomClearDelaySec || !isFinite(this.boomBlockedLimitM)) {
        this.boomBlockedLimitM = Infinity;
      }
    }
    const boomLimitM = isFinite(this.boomBlockedLimitM)
      ? Math.min(baseTargetDistM, this.boomBlockedLimitM)
      : baseTargetDistM;

    // GTA V: камера быстро «съезжает» внутрь при блокировке обзора,
    // но медленно и плавно возвращается обратно; ручной зум колесом — отзывчивый
    const userChangedTarget =
      Math.abs(baseTargetDistM - (this._lastBaseTargetDistM || 0)) > 0.02;
    this._lastBaseTargetDistM = baseTargetDistM;
    if (boomLimitM < this.appliedDistanceM) {
      this.appliedDistanceM = dampMix(this.appliedDistanceM, boomLimitM, this.boomShrinkLambda, safeDt);
    } else {
      this.appliedDistanceM = dampMix(
        this.appliedDistanceM,
        boomLimitM,
        userChangedTarget ? this.boomUserZoomLambda : this.boomRestoreLambda,
        safeDt
      );
    }

    // Прицел и вертикальная компоновка переключаются по одной и той же
    // дистанции с гистерезисом; обновляем флаг до расчёта точки фокуса.
    if (this.appliedDistanceM < this.reticleHideDistanceM) this.reticleHidden = true;
    else if (this.appliedDistanceM > this.reticleShowDistanceM) this.reticleHidden = false;

    // Степень близости камеры: 0 — дальняя (>= 3 м), 1 — портретная (minBoom)
    const close01 = clamp01(
      (this.portraitDistanceM - this.appliedDistanceM) /
        Math.max(0.001, this.portraitDistanceM - this.minBoomDistanceM)
    );
    this.closeT = close01;

    // ---------------------------------------------------------------------
    // 3. Режим фокуса: дальний GTA / близкий GTA / портрет у шеи
    // ---------------------------------------------------------------------
    const lookDot = Math.cos(yaw - (input.facingYaw || 0)); // 1 — камера перед лицом
    this.lookingAtCamera = lookDot > this.lookAtCameraDot;
    // Насколько камера стоит ПЕРЕД лицом: 0 — за спиной/сбоку, 1 — ровно в лицо.
    // Нужна, чтобы при взгляде в лицо камера вставала по центру, а при взгляде
    // вдоль спины — держалась за плечо. Переход плавный: камера не прыгает,
    // когда персонаж поворачивается к ней.
    this.faceOn01 = smoothstep01(lookDot, this.lookAtCameraDot, 1);

    if (close01 > 0.02) {
      this.focusMode =
        close01 > 0.12 && this.lookingAtCamera ? 'portrait-neck' : 'close-gta';
    } else {
      this.focusMode = 'normal';
    }

    // Высота фокуса камеры центрируется точно на шее персонажа на всех дистанциях.
    // Если хост прислал фактическую шею (кость нарисованного тела), берём её —
    // тогда кадр одинаков для любого роста. Иначе считаем шею от опоры по
    // «телесным» метрам конфигурации, которые масштабированы под рост тела.
    const neckRelM = this.neckRelativeHeight(crouch01, prone01);
    const hasRealNeck =
      isFinite(input.neckXM) && isFinite(input.neckYM) && isFinite(input.neckZM);
    const neckAbsYM = hasRealNeck ? input.neckYM : this.anchorYM + neckRelM;
    const localNeckYM = hasRealNeck
      ? clamp(
          input.neckYM - groundYM,
          this.neckLocalMinM,
          this.bodyHeightM * this.neckLocalMaxScale
        )
      : neckRelM;
    const anchoredNeckYM = this.anchorYM + localNeckYM;
    const farT = 1 - 0.8 * close01;
    const zoomDeltaM = Math.max(0, this.appliedDistanceM - this.zoomScaleRefM);
    const zoomRiseM = this.zoomRiseFraction * zoomDeltaM;
    const zoomShiftM = this.zoomShiftFraction * zoomDeltaM;
    const behindAngle = wrapAnglePi(yaw - (input.facingYaw || 0) - Math.PI);
    if (Number.isFinite(input.shoulderSideTarget) && input.shoulderSideTarget !== 0) {
      this.shoulderSideTarget = input.shoulderSideTarget < 0 ? -1 : 1;
    } else if (behindAngle > this.sideSwapOnRad) {
      this.shoulderSideTarget = 1;
    } else if (behindAngle < -this.sideSwapOnRad) {
      this.shoulderSideTarget = -1;
    }
    const sideLambda = Number.isFinite(input.shoulderSideLambda)
      ? Math.max(0, input.shoulderSideLambda)
      : this.shoulderSideLambda;
    this.shoulderSide = dampMix(
      this.shoulderSide,
      this.shoulderSideTarget,
      sideLambda,
      safeDt
    );
    // Хост может попросить постоянное смещение фокуса по высоте и отдельное —
    // у самой камеры (например, чтобы близкий кадр смотрел в грудь, а не в шею).
    const focusYOffsetM = Number.isFinite(input.focusYOffsetM) ? input.focusYOffsetM : 0;
    const focusCloseYOffsetM = Number.isFinite(input.focusCloseYOffsetM)
      ? input.focusCloseYOffsetM
      : 0;
    const focusYTargetM =
      anchoredNeckYM * (1 - close01) +
      neckAbsYM * close01 +
      this.farOffsetUpM * farT +
      zoomRiseM +
      focusYOffsetM +
      clamp01(close01) * focusCloseYOffsetM;

    // XZ фокуса: упреждение по движению (как GTA V при беге) + плечевое смещение
    const velX = input.velXM || 0;
    const velZ = input.velZM || 0;
    const speedH = Math.hypot(velX, velZ);
    const leadK = speedH > 0.01 ? Math.min(this.moveLeadMaxM, speedH * this.moveLeadSeconds * Math.max(1, speedH * 0.35)) : 0;
    const invSpeed = speedH > 0.01 ? 1 / speedH : 0;
    let targetFocusXM = xM + velX * invSpeed * leadK * (1 - 0.65 * close01);
    let targetFocusZM = zM + velZ * invSpeed * leadK * (1 - 0.65 * close01);

    // Портретный захват фактической шеи по XZ (персонаж может стоять боком/наклоняться)
    if (hasRealNeck && close01 > 0.02) {
      const xzBlend = this.focusMode === 'portrait-neck' ? 0.85 * close01 : 0.3 * close01;
      targetFocusXM = targetFocusXM * (1 - xzBlend) + input.neckXM * xzBlend;
      targetFocusZM = targetFocusZM * (1 - xzBlend) + input.neckZM * xzBlend;
    }

    // Плечевое смещение: чем ближе камера, тем сильнее тело уходит в сторону.
    // Дальнее смещение лёгкое и постоянное, близкое растёт по мере приближения:
    // у самой камеры тело иначе занимает весь кадр и закрывает то, что впереди.
    // Считается ПОСЛЕ захвата шеи, поэтому близкий портрет тоже сдвигает
    // персонажа вбок — там прицел уже скрыт, и кадр держится за тело сбоку.
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const closeLateralM = this.closeLateral(clamp01(close01));
    // Взгляд в лицо: камера по центру персонажа, а не сбоку от него.
    // Как только камера стоит перед лицом (а не за плечом), боковое смещение
    // гасится полностью — независимо от дистанции: это уже не «вид из-за
    // спины», а портрет, и он должен быть симметричным.
    const centerOnFace01 = this.faceOn01;
    const lateralM =
      (this.farOffsetLateralM * farT + zoomShiftM + closeLateralM) *
      this.shoulderSide *
      (1 - centerOnFace01);
    if (Math.abs(lateralM) > 1e-5) {
      targetFocusXM += rightX * lateralM;
      targetFocusZM += rightZ * lateralM;
    }

    // Плавное следование точки фокуса (мягкий орбитальный шлейф GTA)
    this.focusXM = dampMix(this.focusXM, targetFocusXM, this.focusFollowLambda, safeDt);
    this.focusZM = dampMix(this.focusZM, targetFocusZM, this.focusFollowLambda, safeDt);
    this.focusYM = dampMix(this.focusYM, focusYTargetM, this.focusFollowLambda, safeDt);

    // ---------------------------------------------------------------------
    // 4. Позиция камеры и прицел
    // ---------------------------------------------------------------------
    const cam = {
      x: this.focusXM + boomDx * this.appliedDistanceM,
      y: this.focusYM + boomDy * this.appliedDistanceM,
      z: this.focusZM + boomDz * this.appliedDistanceM,
    };

    return {
      cam,
      focus: { x: this.focusXM, y: this.focusYM, z: this.focusZM },
      distanceM: this.appliedDistanceM,
      closeT: close01,
      lookingAtCamera: this.lookingAtCamera,
      faceOn01: this.faceOn01,
      centeredOnFace: centerOnFace01,
      focusMode: this.focusMode,
      reticleVisible: !this.reticleHidden,
      anchorYM: this.anchorYM,
      shoulderSide: this.shoulderSide,
      yawRad: yaw,
      fovSprintBoost: this.fovSprintBoost * sprint01,
    };
  }
}

export default CineCamRig;
