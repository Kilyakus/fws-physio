// Пределы подвижности суставов для Spring IK.
//
// Источник таблицы — rules/joint-limits.js: единая анатомия Rephlexia Studio,
// по которой живёт и физика рэгдолла. Она же стоит по умолчанию
// (DEFAULT_JOINT_LIMITS), поэтому библиотеке не нужен проект-хост ради
// человеческих пределов; хост может подменить таблицу.
//
// Формат таблицы тот же, что у остальных движков Rephlexia (градусы):
//
//   hinge — работает в одной плоскости (колено, локоть):
//           flex — сгиб в рабочую сторону, ext — переразгиб в обратную.
//   range — беззнаковый диапазон угла между сегментами (min…max).
//   foot  — диапазон с возможностью задать свою нейтраль: relative задаёт
//           допуски от позы покоя (стопа на каблуке), а не абсолютные углы.
//   cone  — отклонение сегмента от направления в позе покоя в любую сторону.
//
// Общие поля: cone (предел отклонения), twist (выкрут вокруг своей оси),
// lateral (боковой завал).

import {
  DEFAULT_LIMIT,
  DEG,
  JOINT_LIMITS as JOINT_LIMIT_TABLE,
} from '../../rules/joint-limits.js';

export { DEG };

// Базовый ограничитель для суставов, которых нет в таблице.
export const DEFAULT_LIMIT_SPEC = DEFAULT_LIMIT;

/**
 * Таблица пределов по умолчанию.
 *
 * Это ЕДИНАЯ таблица анатомии Rephlexia Studio (rules/joint-limits.js): те же
 * числа использует физика рэгдолла, поэтому кость и тело не спорят о том,
 * насколько глубоко можно согнуть колено. Библиотека берёт её «из коробки»,
 * проект может передать свою через `new SpringRig(character, { limits })`.
 */
export const DEFAULT_JOINT_LIMITS = JOINT_LIMIT_TABLE;

/**
 * Привести таблицу пределов в градусах к внутреннему виду движка (радианы).
 *
 * @param {Record<string, object>} specs таблица вида { knee: {kind:'hinge',...} }
 * @returns {Record<string, {flex?: number, back?: number, cone: number, min?: number, max?: number, lateral?: number, twist?: number, relative?: object}>}
 */
export function normalizeJointLimits(specs = DEFAULT_JOINT_LIMITS) {
  const limits = {};
  for (const [name, spec] of Object.entries(specs || {})) {
    if (!spec || typeof spec !== 'object') continue;
    const lim = {};
    if (spec.kind === 'hinge') {
      lim.flex = (spec.flex || 0) * DEG;
      lim.back = (spec.ext || 0) * DEG;
    }
    // cone — предел полного отклонения от позы покоя. У шарнира это его
    // максимальный сгиб (вокруг поперечной оси), у шарового сустава — конус.
    lim.cone = (spec.cone !== undefined
      ? spec.cone
      : (spec.kind === 'hinge' ? (spec.flex || 0) : 45)) * DEG;
    if (Number.isFinite(spec.min)) lim.min = spec.min * DEG;
    if (Number.isFinite(spec.max)) lim.max = spec.max * DEG;
    if (Number.isFinite(spec.lateral)) lim.lateral = spec.lateral * DEG;
    // relative — диапазон сустава считается от позы покоя (стопа на каблуке).
    if (spec.relative) lim.relative = { ...spec.relative };
    // twist — предел выкрута вокруг СОБСТВЕННОЙ оси кости.
    if (Number.isFinite(spec.twist)) lim.twist = spec.twist * DEG;
    if (spec.kind === 'range' || spec.kind === 'foot') {
      // Для стопы/кисти конус — максимальное отклонение от нейтрали.
      if (spec.cone !== undefined) {
        lim.cone = spec.cone * DEG;
      } else if (Number.isFinite(spec.min) && Number.isFinite(spec.max)) {
        lim.cone = Math.max(spec.max - 90, 90 - spec.min) * DEG;
      }
    }
    limits[name] = lim;
  }
  return limits;
}

/** Базовый ограничитель в радианах для суставов вне таблицы. */
export function normalizeDefaultLimit(spec = DEFAULT_LIMIT_SPEC) {
  const cone = Number.isFinite(spec?.cone) ? spec.cone : DEFAULT_LIMIT_SPEC.cone;
  return { cone: cone * DEG };
}
