function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function cloneConfig(value) {
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [
      key,
      child && typeof child === 'object' ? cloneConfig(child) : child,
    ])
  );
}

/**
 * Параметры штатной игровой камеры Rephlexia Studio.
 * Все расстояния — в метрах, углы — в радианах, время — в секундах.
 * Значения сохранены по умолчанию такими, как были до выделения библиотеки.
 */
export const DEFAULT_CINECAM_CONFIG = deepFreeze({
  input: {
    initialYawRad: Math.PI,
    initialPitchRad: 0.24,
    mouseSensitivityRadPerPixel: 0.0023,
    // 0 — вертикаль наследует горизонтальную чувствительность.
    verticalSensitivityRadPerPixel: 0,
    maxMouseDeltaPx: 240,
    thirdPersonPitchMinRad: -0.45,
    thirdPersonPitchMaxRad: 1.28,
    firstPersonPitchMinRad: -1.35,
    firstPersonPitchMaxRad: 1.42,
    wheelZoomMetersPerPixel: 0.0028,
  },
  zoom: {
    initialDistanceM: 3.1,
    minDistanceM: 0.85,
    maxDistanceM: 10.5,
  },
  height: {
    bodyHeightM: 1.8,
    holdDelaySec: 1.2,
    bandFraction: 0.25,
    deadbandM: 0.045,
    hardCapFraction: 0.46,
    creepLambda: 1.5,
    creepMaxSpeedMps: 0.95,
    fastLambda: 7.0,
    chaseTailLambda: 3.4,
    teleportSnapM: 4.0,
  },
  framing: {
    portraitDistanceM: 3.0,
    minBoomDistanceM: 0.9,
    lookAtCameraDot: 0.32,
    shoulderOffsetCloseM: 0.17,
    // Добавка к плечевому смещению у самой камеры: чем ближе штанга, тем
    // сильнее тело уходит вбок (степень — closeLateralCurve). 0 отключает.
    closeLateralExtraM: 0.26,
    closeLateralCurve: 1.3,
    sideSwapOnRad: 0.5,
    shoulderSideLambda: 1.4,
    farOffsetLateralM: 0.16,
    farOffsetUpM: 0.16,
    zoomScaleReferenceM: 3.1,
    zoomRiseFraction: 0.075,
    zoomShiftFraction: 0.045,
    chestHeightStandM: 1.36,
    chestHeightCrouchM: 0.98,
    chestHeightProneM: 0.5,
    neckHeightStandM: 1.5,
    neckHeightCrouchM: 1.1,
    neckHeightProneM: 0.55,
    // Пол и потолок высоты шеи НАД опорой. Пол нужен, чтобы в ползании камера
    // не ушла под землю, потолок — чтобы сбойный кадр не утащил прицел в небо.
    // Оба считаются от роста тела: пол — в метрах (масштабируется вместе с
    // телом), потолок — в долях роста.
    neckLocalMinM: 0.35,
    neckLocalMaxScale: 1.25,
    noReticleFocusHeightScale: 0.9,
  },
  movement: {
    sprintPullbackM: 0.55,
    moveLeadMaxM: 0.24,
    moveLeadSeconds: 0.06,
    focusFollowLambda: 8.5,
    boomShrinkLambda: 14.0,
    boomRestoreLambda: 2.2,
    boomUserZoomLambda: 8.0,
    boomClearDelaySec: 0.22,
    reticleHideDistanceM: 2.85,
    reticleShowDistanceM: 3.2,
    fovSprintBoostDeg: 4.5,
    sprintBlendFollowLambda: 5.5,
  },
  obstruction: {
    marginM: 0.24,
    sampleCount: 20,
    minBoomDistanceM: 0.45,
    hitInsetM: 0.3,
  },
  firstPerson: {
    eyeHeightStandM: 1.66,
    eyeHeightCrouchM: 1.12,
    eyeHeightProneM: 0.3,
    torsoEyeOffsetM: 0.355,
    captureLeadMaxM: 0.14,
    captureLeadScale: 0.12,
    captureLeadFollowLambda: 8.0,
    eyeHorizontalFollowLambda: 70.0,
    eyeVerticalFollowLambda: 20.0,
    eyeForwardM: 0.105,
    noseForwardM: 0.18,
    // Насколько камера отходит назад, когда стойка поднята на ПКМ. Смещение
    // включается только на время блока и растёт вместе с подъёмом рук.
    // Предел жёсткий: отход не дальше плоскости глаз, то есть максимум на
    // разницу между носом и глазом (noseForwardM - eyeForwardM = 0.075 м).
    // Вне блока значение не используется вовсе — камера стоит на своём месте.
    blockBackM: 0.075,
    // Доля отхода, которая остаётся сразу при взятии блока (руки у груди),
    // дальше отход растёт вместе с подъёмом стойки до blockBackM.
    blockBackBase01: 0.12,
    noseVerticalOffsetM: 0.025,
    // Высота глаз над суставом головы. Кость головы стоит у основания
    // черепа, а глаза — выше: без этой поправки в первом лице камера смотрит
    // из шеи, и подбородок персонажа закрывает низ кадра.
    headBoneEyeOffsetM: 0.11,
    rigidHeadAnchor: true,
    lookDistanceM: 2.0,
  },
  projection: {
    baseFovDeg: 42,
    fovFollowLambda: 5.5,
    minGroundClearanceM: 0.32,
  },
});

/**
 * Рост тела, под который записаны значения по умолчанию. Все «телесные»
 * метры в конфигурации (высоты шеи/груди/глаз, смещения плеча и носа) заданы
 * для тела такого роста и при другом росте масштабируются.
 */
export const CINECAM_REFERENCE_BODY_HEIGHT_M = DEFAULT_CINECAM_CONFIG.height.bodyHeightM;

/**
 * Параметры компоновки, записанные в «метрах тела». Их обязательно
 * масштабировать вместе с ростом: иначе у низкого персонажа прицел висит над
 * головой, а у высокого смотрит в грудь — ровно та рассинхронизация, из-за
 * которой камера казалась привязанной к «эталонному человеку», а не к телу.
 *
 * Дистанции бума/зума, допуски препятствий, доли и временные константы — это
 * величины мира и ощущения камеры, они ростом не масштабируются.
 */
export const CINECAM_BODY_RELATIVE_KEYS = Object.freeze({
  framing: Object.freeze([
    'chestHeightStandM',
    'chestHeightCrouchM',
    'chestHeightProneM',
    'neckHeightStandM',
    'neckHeightCrouchM',
    'neckHeightProneM',
    'farOffsetUpM',
    'farOffsetLateralM',
    'shoulderOffsetCloseM',
    'closeLateralExtraM',
    'neckLocalMinM',
  ]),
  firstPerson: Object.freeze([
    'eyeHeightStandM',
    'eyeHeightCrouchM',
    'eyeHeightProneM',
    'torsoEyeOffsetM',
    'noseForwardM',
    'noseVerticalOffsetM',
    'headBoneEyeOffsetM',
  ]),
});

/**
 * Пересобирает компоновку камеры под фактический рост тела.
 *
 * `reference` — конфигурация, в которой «телесные» метры записаны для
 * эталонного роста (по умолчанию — та же конфигурация). Чтобы вызов был
 * идемпотентным, неизменённый эталон нужно хранить отдельно: он не портится
 * повторными применениями роста.
 */
export function applyCineCamBodyHeight(config, bodyHeightM, options = {}) {
  if (!config || typeof config !== 'object') return config;
  const target = Number(bodyHeightM);
  if (!Number.isFinite(target) || target <= 0) return config;
  const rawReference = Number(options.referenceBodyHeightM);
  const referenceBodyHeightM = Number.isFinite(rawReference) && rawReference > 0
    ? rawReference
    : CINECAM_REFERENCE_BODY_HEIGHT_M;
  const reference = options.reference && typeof options.reference === 'object'
    ? options.reference
    : config;
  const k = target / referenceBodyHeightM;

  config.height = config.height && typeof config.height === 'object' ? config.height : {};
  config.height.bodyHeightM = target;

  for (const [section, keys] of Object.entries(CINECAM_BODY_RELATIVE_KEYS)) {
    const source = reference[section] && typeof reference[section] === 'object'
      ? reference[section]
      : DEFAULT_CINECAM_CONFIG[section];
    const destination = config[section] && typeof config[section] === 'object'
      ? config[section]
      : (config[section] = {});
    for (const key of keys) {
      const value = Number(source?.[key]);
      if (Number.isFinite(value)) destination[key] = value * k;
    }
  }
  return config;
}

const LEGACY_FLAT_KEYS = Object.fromEntries(
  Object.entries(DEFAULT_CINECAM_CONFIG).flatMap(([section, values]) =>
    Object.keys(values).map((key) => [key, section])
  )
);

/**
 * Создаёт независимую конфигурацию камеры с частичными переопределениями.
 * Поддерживает основную секционную форму (например `{ input: { ... } }`)
 * и старые плоские параметры `CineCamRig` для обратной совместимости.
 */
export function resolveCineCamConfig(overrides = {}) {
  const source = overrides && typeof overrides === 'object'
    ? (overrides.config && typeof overrides.config === 'object' ? overrides.config : overrides)
    : {};
  const config = cloneConfig(DEFAULT_CINECAM_CONFIG);

  for (const [section, defaults] of Object.entries(DEFAULT_CINECAM_CONFIG)) {
    const sectionOverrides = source[section];
    if (sectionOverrides && typeof sectionOverrides === 'object') {
      for (const key of Object.keys(defaults)) {
        const value = sectionOverrides[key];
        if (Number.isFinite(value)) config[section][key] = value;
      }
    }
  }

  // Плоская форма применяется поверх секционной. Это сохраняет старый API
  // и удобно для быстрого изменения одного параметра в небольшом проекте.
  for (const [key, section] of Object.entries(LEGACY_FLAT_KEYS)) {
    if (Number.isFinite(source[key])) config[section][key] = source[key];
  }

  // Старые параметры имели названия, отличающиеся от новых секционных.
  const legacyAliases = {
    heightHoldDelaySec: ['height', 'holdDelaySec'],
    heightBandFraction: ['height', 'bandFraction'],
    heightDeadbandM: ['height', 'deadbandM'],
    heightHardCapFraction: ['height', 'hardCapFraction'],
    heightCreepLambda: ['height', 'creepLambda'],
    heightCreepMaxSpeed: ['height', 'creepMaxSpeedMps'],
    heightFastLambda: ['height', 'fastLambda'],
    heightChaseTailLambda: ['height', 'chaseTailLambda'],
    heightTeleportSnapM: ['height', 'teleportSnapM'],
    zoomScaleRefM: ['framing', 'zoomScaleReferenceM'],
    chestRelStandM: ['framing', 'chestHeightStandM'],
    chestRelCrouchM: ['framing', 'chestHeightCrouchM'],
    chestRelProneM: ['framing', 'chestHeightProneM'],
    neckRelStandM: ['framing', 'neckHeightStandM'],
    neckRelCrouchM: ['framing', 'neckHeightCrouchM'],
    neckRelProneM: ['framing', 'neckHeightProneM'],
    fovSprintBoost: ['movement', 'fovSprintBoostDeg'],
    minDistanceM: ['zoom', 'minDistanceM'],
    maxDistanceM: ['zoom', 'maxDistanceM'],
    initialDistanceM: ['zoom', 'initialDistanceM'],
  };
  for (const [key, [section, targetKey]] of Object.entries(legacyAliases)) {
    if (Number.isFinite(source[key])) config[section][targetKey] = source[key];
  }

  return config;
}
