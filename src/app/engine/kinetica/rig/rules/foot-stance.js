// Целевая ширина между центрами стоп согласована с геометрией модели:
// ширина плеч 88/260 ≈ 0,338 м, центры стоп 92/260 ≈ 0,354 м.
// Цель 0,38 м — небольшой анатомичный запас в рабочем диапазоне 0,36–0,42 м.
export const STANDING_FOOT_HALF_WIDTH_M = 0.19;
export const TURN_FOOT_WIDTH_SCALE = 1.12;
export const TURN_FOOT_HALF_WIDTH_MAX_M = 0.21;

// Стойку корректируем только при заметном смещении. После базового порога
// 6 см добавлен ещё запас 20%; на неровном рельефе пороги удваиваются, чтобы
// естественная разница опор под стопами не вызывала лишних переступов.
export const STANCE_ASSIST_DEVIATION_GROWTH = 1.2;
export const STANCE_ASSIST_UNEVEN_GROUND_DELTA_M = 0.025;
export const STANCE_ASSIST_UNEVEN_GROUND_SCALE = 2;

export function getStanceAssistThresholds(groundHeightL, groundHeightR, groundBaseHeight) {
  const left = Number.isFinite(groundHeightL) ? groundHeightL : null;
  const right = Number.isFinite(groundHeightR) ? groundHeightR : null;
  const base = Number.isFinite(groundBaseHeight) ? groundBaseHeight : null;
  let terrainSpreadM = 0;
  if (left !== null && right !== null) terrainSpreadM = Math.abs(left - right);
  if (left !== null && base !== null) terrainSpreadM = Math.max(terrainSpreadM, Math.abs(left - base));
  if (right !== null && base !== null) terrainSpreadM = Math.max(terrainSpreadM, Math.abs(right - base));

  const unevenGround = terrainSpreadM >= STANCE_ASSIST_UNEVEN_GROUND_DELTA_M;
  const terrainScale = unevenGround ? STANCE_ASSIST_UNEVEN_GROUND_SCALE : 1;
  const baseRawFootDeviationM = 0.06 * terrainScale;
  return {
    unevenGround,
    terrainSpreadM,
    // Обычная коррекция ждёт ещё 20%; на ровном полу постповоротный возврат
    // сохраняет прежний порог, чтобы разворот не оставлял стопы слишком узко.
    rawFootDeviationM: baseRawFootDeviationM * STANCE_ASSIST_DEVIATION_GROWTH,
    turnRecoveryRawFootDeviationM: unevenGround
      ? baseRawFootDeviationM * STANCE_ASSIST_DEVIATION_GROWTH
      : baseRawFootDeviationM,
  };
}

function clamp01(value) {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

// В приседе база становится лишь немного шире — от 0,38 до 0,403 м.
export function getFootStanceHalfWidth(crouchBlend = 0) {
  return STANDING_FOOT_HALF_WIDTH_M * (1 + 0.06 * clamp01(crouchBlend));
}

// Половина ширины плеч по модели (88/260 ≈ 0,338 м). Это анатомический
// предел, за который стопа не имеет права уходить в сторону: в приставном
// шаге и беге вбок маховая нога не должна оказываться дальше
// противоположного плеча (иначе ноги «крест-накрест»).
export const STANDING_SHOULDER_HALF_WIDTH_M = 0.169;
// Небольшой допуск: пятка/носок шире центра стопы, стопе разрешено чуть
// выйти за линию плеча, но не более чем на 4 см.
export const LATERAL_FOOT_LIMIT_MARGIN_M = 0.04;
// Минимальный зазор между стопами по ширине, чтобы ноги не слипались и не
// менялись местами (левая всегда левее правой).
export const MIN_FOOT_LATERAL_SEPARATION_M = 0.06;

// Предел бокового смещения центра стопы от таза: не дальше линии плеч.
// Никогда не уже штатной стойки (0,19 м), иначе походка станет «узкой».
export function getLateralFootLimit(crouchBlend = 0) {
  return (
    Math.max(getFootStanceHalfWidth(crouchBlend), STANDING_SHOULDER_HALF_WIDTH_M) +
    LATERAL_FOOT_LIMIT_MARGIN_M
  );
}

// Во время переступания оставляем небольшой запас, не разводя стопы чрезмерно.
export function getTurnFootHalfWidth(crouchBlend = 0) {
  return Math.min(
    TURN_FOOT_HALF_WIDTH_MAX_M,
    getFootStanceHalfWidth(crouchBlend) * TURN_FOOT_WIDTH_SCALE
  );
}
