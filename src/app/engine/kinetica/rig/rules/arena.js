// Арена и границы сцены.
//
// Перенесено из Rephlexia Studio: «арена» — прямоугольник, за который тело не
// выходит. Движок гасит точку захвата на границе (arenaMarginTarget) и держит
// смещение корпуса с запасом до края (arenaMarginShift), чтобы персонаж
// упирался в стену, а не проходил сквозь неё.
//
// Единицы — метры: сцена Rephlexia живёт в 260 единицах на метр, но библиотека
// отдаёт правила в метрах и переводит их сама.
export const DEFAULT_ARENA = Object.freeze({
  // Полуширина арены, м. 2.2 м — рабочая зона персонажа; 0/NaN отключает.
  halfMeters: 2.2,
  // Насколько точка захвата не доходит до края, м.
  marginTargetMeters: 0.073,
  // Запас для смещения корпуса, м.
  marginShiftMeters: 0.25,
});

/**
 * Перевести правила арены в единицы сцены для движка.
 *
 * @param {{ halfMeters?: number, marginTargetMeters?: number, marginShiftMeters?: number }} [options]
 * @param {number} [unitsPerMeter] сколько единиц сцены в метре
 * @returns {{ arenaHalf: number, arenaMarginTarget: number, arenaMarginShift: number }}
 */
export function resolveArena(options = {}, unitsPerMeter = 1) {
  const source = { ...DEFAULT_ARENA, ...(options && typeof options === 'object' ? options : {}) };
  const scale = Number.isFinite(unitsPerMeter) && unitsPerMeter > 0 ? unitsPerMeter : 1;
  const half = Number(source.halfMeters);
  return {
    arenaHalf: Number.isFinite(half) && half > 0 ? half * scale : 0,
    arenaMarginTarget: Math.max(0, Number(source.marginTargetMeters) || 0) * scale,
    arenaMarginShift: Math.max(0, Number(source.marginShiftMeters) || 0) * scale,
  };
}

/** Суставы, у которых нет собственного поворота: стопа и носок — жёсткий блок. */
export const RIGID_FOOT_NODES = Object.freeze(['footL', 'footR']);

/** Правила движка по умолчанию — то, что получает любой проект без настройки. */
export const DEFAULT_RIG_RULES = Object.freeze({
  rigidFeet: RIGID_FOOT_NODES,
  arena: DEFAULT_ARENA,
});
