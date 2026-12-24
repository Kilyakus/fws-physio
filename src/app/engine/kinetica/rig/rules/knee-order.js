// Порядок коленей при движении вбок.
//
// Анатомия: человек не идёт боком «колено в колено». Когда он смещается влево,
// правую ногу он выносит ВПЕРЁД и она проходит перед левой; когда вправо —
// наоборот, впереди идёт левая. Это тот же закон, что уже запрещает коленям
// пересекаться: одно колено выталкивается вперёд, и ноги не «слипаются».
//
// Здесь только правило (без физики): библиотека возвращает, какое колено должно
// быть впереди и на сколько, а рэгдолл применяет это к телам.

/** Насколько ведущее колено должно опережать второе (метры, по ходу корпуса). */
export const KNEE_FORWARD_ORDER_MARGIN_M = 0.035;

/** Ниже этого бокового намерения правило не включается (обычный шаг вперёд). */
export const KNEE_ORDER_MIN_LATERAL_INTENT = 0.35;

/** Максимальная скорость выталкивания колена вперёд, м/с. */
export const KNEE_ORDER_MAX_SPEED = 1.1;

/**
 * Боковое намерение по вводу движения: +1 — персонаж смещается ВЛЕВО (его
 * левая сторона), −1 — вправо, 0 — вперёд/назад/на месте.
 * Ось «влево» в системе персонажа при yaw = 0 — это +X (cos yaw, −sin yaw).
 */
export function getLateralMoveIntent(wishX = 0, wishZ = 0, facingYaw = 0) {
  const x = Number.isFinite(wishX) ? wishX : 0;
  const z = Number.isFinite(wishZ) ? wishZ : 0;
  const yaw = Number.isFinite(facingYaw) ? facingYaw : 0;
  const length = Math.hypot(x, z);
  if (length < 1e-4) return 0;
  const leftX = Math.cos(yaw);
  const leftZ = -Math.sin(yaw);
  const lateral = (x * leftX + z * leftZ) / length;
  return Math.max(-1, Math.min(1, lateral));
}

/**
 * Доля продольной составляющей, при которой движение ещё считается боковым.
 * Диагональ (W+A) — это обычный шаг вперёд с боковым сносом: колени там
 * законно чередуются, поэтому правило порядка коленей на неё не включается.
 */
export const KNEE_ORDER_MAX_FORWARD_RATIO = 0.9;

/**
 * Намерение для правила порядка коленей с учётом доминанты движения:
 * возвращает боковое намерение, только если персонаж реально идёт боком
 * (продольная составляющая не больше 0.9 от боковой). Иначе 0.
 */
export function getKneeOrderIntent(wishX = 0, wishZ = 0, facingYaw = 0) {
  const x = Number.isFinite(wishX) ? wishX : 0;
  const z = Number.isFinite(wishZ) ? wishZ : 0;
  const yaw = Number.isFinite(facingYaw) ? facingYaw : 0;
  const length = Math.hypot(x, z);
  if (length < 1e-4) return 0;
  const lateral = getLateralMoveIntent(x, z, yaw);
  // Продольная составляющая по оси взгляда (sin yaw, cos yaw).
  const forward = (x * Math.sin(yaw) + z * Math.cos(yaw)) / length;
  if (Math.abs(forward) > Math.abs(lateral) * KNEE_ORDER_MAX_FORWARD_RATIO) return 0;
  return lateral;
}

/**
 * Какое колено обязано быть впереди: 'L' | 'R' | null.
 * Движение влево — впереди правая нога, движение вправо — левая.
 */
export function getLeadingKneeSide(lateralIntent = 0, minIntent = KNEE_ORDER_MIN_LATERAL_INTENT) {
  const intent = Number.isFinite(lateralIntent) ? lateralIntent : 0;
  if (Math.abs(intent) < minIntent) return null;
  return intent > 0 ? 'R' : 'L';
}
