// Настройки Spring IK по умолчанию и пресеты «характера» пружины.
//
// Движок не читает ни localStorage, ни DOM: всё, что нужно, приходит в
// конструкторе и меняется через setTuning()/applyTuning().

export const SPRING_IK_VERSION = '2.1.0';

/**
 * Пресеты динамики. Ими пользуется и редактор, и любой внешний проект:
 * «мягкая» — тело плывёт за курсором, «пружина» — сбалансированный дефолт,
 * «спокойная» — быстро и упруго возвращается в позу.
 */
export const SPRING_IK_TUNINGS = Object.freeze({
  soft: Object.freeze({ stiffness: 30, damping: 4.2 }),
  springy: Object.freeze({ stiffness: 46, damping: 6.8 }),
  calm: Object.freeze({ stiffness: 65, damping: 12.5 }),
});

/** Допустимые границы регуляторов: за них значения не выходят. */
export const SPRING_IK_TUNING_BOUNDS = Object.freeze({
  stiffness: Object.freeze({ min: 14, max: 100 }),
  damping: Object.freeze({ min: 1.5, max: 18 }),
});

export const DEFAULT_SPRING_IK_CONFIG = Object.freeze({
  /**
   * Автоматический возврат: отпустили сустав — пружина тянет его назад, в позу
   * до захвата. Выключено — поза остаётся там, куда её поставили, а настройки
   * пружины (жёсткость, демпфирование, пресеты) не действуют.
   */
  autoReturn: false,
  // Пружина возврата к позе покоя.
  stiffness: 46,
  damping: 6.8,
  // Пределы одного шага IK и накопленного поворота кости (радианы).
  maxStep: 0.30,
  maxOffset: 1.9,
  // Насколько шарнир может уходить в «неправильную» сторону.
  hingeBackLimit: 0.35,
  collisionsEnabled: true,
  limitsEnabled: true,
  // Свободные конусы пределов (нужно для падений/трюков).
  freeLimits: false,
  // Темп доводки позы.
  relaxScale: 1,
  // Допуск на касание сегментов тела в самоколлизии.
  minPairDistance: 1.0,
  // Spring IK редактирует позу, а не переносит персонажа.
  pinBodyRoot: true,
  // Как ставить руки в позе relaxed.
  // 'always' — прицеливать по ARM_DIRECTIONS (поза совпадает с Rephlexia);
  // 'auto' — не трогать руки, если в FBX они уже опущены (сохранить позу
  // автора как есть); 'never' — никогда не прицеливать.
  relaxedArmAim: 'always',
  // Вторичная инерция (грудь, ягодичные помощники).
  secondary: Object.freeze({
    // Ниже этой доли активности пружины «засыпают», чтобы не дрожать.
    minActivityRatio: 0.05,
    // Масштаб сцены: сколько условных единиц в одном метре.
    sceneUnitsPerMeter: 260,
  }),
  // Сколько единиц сцены в метре. Сетка скелета и правила (арена, стопа,
  // допуск коллизий) заданы в метрах и переводятся этим множителем.
  unitsPerMeter: 1,
  // Арена: полуширина и запас до края, в единицах сцены. 0 — без границ.
  arenaHalf: 0,
  arenaMarginTarget: 0.073,
  arenaMarginShift: 0.25,
});

/**
 * Собрать конфигурацию движка: значения по умолчанию + переопределения хоста.
 * Вложенный объект secondary мержится отдельно, чтобы можно было задать
 * только одно поле.
 */
export function resolveSpringIkConfig(overrides = {}) {
  const source = overrides && typeof overrides === 'object' ? overrides : {};
  const config = { ...DEFAULT_SPRING_IK_CONFIG, ...source };
  config.secondary = {
    ...DEFAULT_SPRING_IK_CONFIG.secondary,
    ...(source.secondary && typeof source.secondary === 'object' ? source.secondary : {}),
  };
  return config;
}

/** Ограничить значение регулятора допустимым диапазоном. */
export function clampTuning(name, value) {
  const bounds = SPRING_IK_TUNING_BOUNDS[name];
  if (!Number.isFinite(value)) return null;
  if (!bounds) return value;
  return Math.max(bounds.min, Math.min(bounds.max, value));
}
