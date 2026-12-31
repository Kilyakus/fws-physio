// Camera rig regressions adapted from Rephlexia Studio; exercised against the Physio public API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CameraRig } from 'framework-preparatorio/camera';

// Базовый ввод камеры: персонаж стоит в начале координат, камера за спиной
// (facingYaw = yaw + π — персонаж НЕ смотрит в камеру)
function baseInput(over = {}) {
  return {
    xM: 0,
    zM: 0,
    groundYM: 0,
    yaw: 0,
    pitch: 0.24,
    targetDistanceM: 3.1,
    facingYaw: Math.PI,
    crouch01: 0,
    prone01: 0,
    velXM: 0,
    velZM: 0,
    verticalVelM: 0,
    sprint01: 0,
    ...over,
  };
}

function makeRig(over = {}) {
  const rig = new CameraRig(over);
  rig.reset(0, 0, 0, 3.1);
  return rig;
}

function run(rig, seconds, inputFactory, dt = 1 / 60) {
  const steps = Math.round(seconds / dt);
  let out = null;
  for (let i = 0; i < steps; i++) {
    const t = i * dt;
    out = rig.update(dt, typeof inputFactory === 'function' ? inputFactory(t) : inputFactory);
  }
  return out;
}

test('камера GTA V: мелкий подъём (< 1/4 роста) выдерживается ~1.2 с, затем камера плавно догоняет', () => {
  const rig = makeRig();
  run(rig, 0.5, baseInput());

  // Персонаж приподнялся на 30 см (< 45 см = 1/4 роста)
  let out = run(rig, 0.6, (t) => baseInput({ groundYM: 0.3 }));
  assert.ok(
    Math.abs(rig.anchorYM - 0) < 0.02,
    `в течение первых секунд паузы камера не следует за мелким подъёмом (anchor=${rig.anchorYM})`
  );

  // Держим паузу вплоть до ~1.2 с
  out = run(rig, 0.55, baseInput({ groundYM: 0.3 }));
  assert.ok(
    rig.anchorYM < 0.25,
    `задержка высоты удерживается около секунды (anchor=${rig.anchorYM})`
  );

  // После паузы камера плавно догоняет новый уровень
  out = run(rig, 3.2, baseInput({ groundYM: 0.3 }));
  assert.ok(
    Math.abs(out.anchorYM - 0.3) < 0.03,
    `после задержки камера догоняет новую высоту (anchor=${rig.anchorYM})`
  );
  // Обновлённый Camera держит дальний фокус у шеи и добавляет GTA-сдвиг вверх.
  assert.ok(Math.abs(out.focus.y - (out.anchorYM + rig.neckRelStandM + rig.farOffsetUpM)) < 0.08,
    `фокус у шеи с дальним сдвигом (${out.focus.y})`);
});

test('камера GTA V: заметный скачок высоты (> 1/4 роста) догоняется сразу', () => {
  const rig = makeRig();
  run(rig, 0.3, baseInput());
  run(rig, 0.8, baseInput({ groundYM: 1.4 }));
  assert.ok(
    rig.anchorYM > 1.0,
    `большой перепад высоты следуется без задержки (anchor=${rig.anchorYM})`
  );
});

test('камера GTA V: микродребезг стопы на неровной земле не двигает камеру вообще', () => {
  const rig = makeRig();
  run(rig, 0.3, baseInput());
  run(rig, 3.0, (t) => baseInput({ groundYM: 0.02 * Math.sin(t * 21) }));
  assert.ok(
    Math.abs(rig.anchorYM) < 0.01,
    `дребезг ±2 см игнорируется (anchor=${rig.anchorYM})`
  );
});

test('камера GTA V: смена направления перепада перезапускает паузу удержания', () => {
  const rig = makeRig();
  run(rig, 0.3, baseInput());
  // Сначала +0.22 м в течение 0.9 с (пауза не истекла)
  run(rig, 0.9, baseInput({ groundYM: 0.22 }));
  assert.ok(Math.abs(rig.anchorYM) < 0.02);
  // Затем резко -0.22 м: таймер удержания обязан перезапуститься
  run(rig, 0.9, baseInput({ groundYM: -0.22 }));
  assert.ok(
    Math.abs(rig.anchorYM) < 0.02,
    `смена знака перезапускает задержку (anchor=${rig.anchorYM})`
  );
});

test('камера GTA V: длинный пандус — отставание высоты ограничено пределом кадра', () => {
  const rig = makeRig();
  run(rig, 0.3, baseInput());
  let maxDrift = 0;
  run(rig, 8, (t) => {
    const g = Math.min(2.0, t * 0.25); // пандус 0.25 м/с
    maxDrift = Math.max(maxDrift, g - rig.anchorYM);
    return baseInput({ groundYM: g });
  });
  assert.ok(
    maxDrift <= rig.heightBandM * 1.45,
    `отставание на пандусе не превышает предел кадра (drift=${maxDrift.toFixed(3)} м)`
  );
});

test('камера GTA V: близкий портрет центрирует фокус около фактической шеи', () => {
  const rig = makeRig();
  // Успокаиваемся на дальней камере
  run(rig, 0.5, baseInput());
  // Приближаемся до 1.2 м и поворачиваем персонажа лицом к камере (facingYaw = yaw)
  const out = run(
    rig,
    1.6,
    baseInput({ targetDistanceM: 1.2, facingYaw: 0, neckXM: 0, neckYM: 1.5, neckZM: 0 })
  );
  assert.equal(out.focusMode, 'portrait-neck');
  assert.ok(out.lookingAtCamera, 'персонаж определяется как смотрящий в камеру');
  assert.ok(Math.abs(out.focus.y - 1.5) < 0.1,
    `портретный фокус остаётся около фактической шеи (${out.focus.y.toFixed(2)} м)`);
  assert.equal(out.reticleVisible, false, 'прицел скрыт на близкой камере');
});

test('камера GTA V: близко, но персонаж НЕ смотрит в камеру — фокус остаётся у шеи', () => {
  const rig = makeRig();
  run(rig, 0.5, baseInput());
  const out = run(rig, 1.6, baseInput({ targetDistanceM: 1.2, facingYaw: Math.PI }));
  assert.equal(out.focusMode, 'close-gta');
  assert.ok(!out.lookingAtCamera);
  assert.ok(Math.abs(out.focus.y - 1.5) < 0.1,
    `фокус держится около высоты шеи (${out.focus.y.toFixed(2)} м)`);
  // Плечевое смещение по XZ присутствует
  assert.ok(Math.hypot(out.focus.x, out.focus.z) > 0.05, 'плечевое смещение активно');
  assert.equal(out.reticleVisible, false);
});

test('камера GTA V: видимость прицела не меняет высоту neck-фокуса', () => {
  const closeInput = baseInput({ targetDistanceM: 1.2, facingYaw: Math.PI });
  const visibleReticleRig = makeRig({ reticleHideDistanceM: 0.1, reticleShowDistanceM: 0.2 });
  const visible = run(visibleReticleRig, 1.6, closeInput);
  const hidden = run(makeRig(), 1.6, closeInput);

  assert.equal(visible.reticleVisible, true, 'контрольная камера оставляет прицел включённым');
  assert.equal(hidden.reticleVisible, false, 'обычная близкая камера скрывает прицел');
  const visibleHeight = visible.focus.y - visible.anchorYM;
  const hiddenHeight = hidden.focus.y - hidden.anchorYM;
  assert.ok(Math.abs(hiddenHeight - visibleHeight) < 0.01,
    `высота фокуса независима от прицела (${hiddenHeight.toFixed(3)} м против ${visibleHeight.toFixed(3)} м)`);
});

test('камера GTA V: дальняя камера поднимается от зума и прицел виден', () => {
  const rig = makeRig();
  run(rig, 0.4, baseInput());
  const out = run(rig, 1.2, baseInput({ targetDistanceM: 5.0 }));
  assert.equal(out.focusMode, 'normal');
  // Шея (1.5) + GTA-сдвиг вверх (0.16) + 7.5% от дельты зума ≈ 0.143 м.
  assert.ok(Math.abs(out.focus.y - 1.803) < 0.1, `фокус слегка поднят масштабом зума (${out.focus.y})`);
  assert.equal(out.reticleVisible, true);
});

test('камера GTA V: далеко прицел смотрит выше и в сторону от шеи', () => {
  const rig = makeRig();
  run(rig, 2.0, baseInput({ targetDistanceM: 5.0 }));
  const out = rig.update(1 / 60, baseInput({ targetDistanceM: 5.0 }));
  const lat = Math.abs(out.focus.x) + Math.abs(out.focus.z);
  // Боковой сдвиг: база 0.16 + 4.5% от дельты зума 1.9 м ≈ 0.246
  assert.ok(lat > 0.14 && lat < 0.38, `боковой сдвиг прицела (${lat.toFixed(3)} м)`);
  const up = out.focus.y - 1.5;
  // Вертикальный сдвиг относительно шеи: база 0.16 + 7.5% от дельты зума 1.9 м ≈ 0.30
  assert.ok(up > 0.18 && up < 0.45, `вертикальный сдвиг прицела (${up.toFixed(3)} м)`);
  // Лицо и шея при этом остаются ниже прицела
  assert.ok(out.focus.y > 1.55 && out.focus.y < 1.85, `прицел чуть выше шеи (${out.focus.y})`);
});

test('камера GTA V: открученный зум — камера выше на ~7.5% дельты, прицел в сторону на ~4.5%', () => {
  const rig = makeRig();
  // Базовая дистанция 3.1 м — без добавок
  let out = run(rig, 2.0, baseInput({ targetDistanceM: 3.1 }));
  assert.ok(Math.abs(out.focus.y - 1.66) < 0.08, `на базовой дистанции фокус у шеи с базовым смещением (${out.focus.y})`);
  const baseLat = Math.hypot(out.focus.x, out.focus.z);
  assert.ok(baseLat < 0.22, `на базовой дистанции бок чуть (${baseLat.toFixed(2)})`);

  // Откручиваем на 9 м (9.1): дельта 6 м → камера выше на ~0.45 м, прицел в сторону на ~0.27
  out = run(rig, 3.0, baseInput({ targetDistanceM: 9.1 }));
  assert.ok(
    Math.abs(out.focus.y - (1.5 + 0.16 + 0.45)) < 0.14,
    `на дальнем зуме камера выше на ~7.5% дельты (${out.focus.y.toFixed(2)}, ждали ~2.11)`
  );
  const farLat = Math.hypot(out.focus.x, out.focus.z);
  assert.ok(
    Math.abs(farLat - (0.16 + 0.27)) < 0.1,
    `на дальнем зуме прицел в сторону на ~4.5% дельты (${farLat.toFixed(2)}, ждали ~0.43)`
  );
  // И это совсем мягко: роста сдвига намного меньше самого зума
  assert.ok(out.focus.y - 1.66 < 0.1 * (out.distanceM - 3.1), 'добавочный подъём камеры не сильнее 10% зума');
  assert.ok(farLat - baseLat < 0.06 * (out.distanceM - 3.1), 'бок не сильнее 6% зума');
});

test('камера GTA V: камера ушла на вид СПРАВА — плечевое смещение МЕДЛЕННО съезжает вправо', () => {
  const rig = makeRig();
  run(rig, 0.4, baseInput());
  assert.ok(rig.shoulderSide > 0.9, 'по умолчанию камера справа');

  // Сначала уводим камеру на вид СЛЕВА (behindAngle = -0.75) — сторона уезжает влево
  run(rig, 2.5, baseInput({ yaw: Math.PI - 0.75, facingYaw: 0 }));
  assert.ok(rig.shoulderSide < -0.85, `на виде слева смещение влево (${rig.shoulderSide.toFixed(2)})`);

  // Теперь камера переходит на вид СПРАВА (behindAngle = +0.75):
  // сторона должна МЕДЛЕННО переползать обратно вправо, не щёлчком
  const yawRight = Math.PI + 0.75;
  let out = run(rig, 0.35, baseInput({ yaw: yawRight, facingYaw: 0 }));
  assert.ok(
    out.shoulderSide < 0,
    `сторона переползает МЕДЛЕННО, не мгновенно (side=${out.shoulderSide.toFixed(2)} через 0.35с)`
  );
  out = run(rig, 2.2, baseInput({ yaw: yawRight, facingYaw: 0 }));
  assert.ok(out.shoulderSide > 0.85, `сторона плавно доехала вправо (${out.shoulderSide.toFixed(2)})`);
});

test('камера GTA V: после вида слева — сторона держится за затылком и съезжает вправо только на виде справа', () => {
  const rig = makeRig();
  run(rig, 0.4, baseInput());
  run(rig, 2.5, baseInput({ yaw: Math.PI - 0.75, facingYaw: 0 }));
  assert.ok(rig.shoulderSide < -0.8, 'на виде слева сторона влево');

  // Вернулись прямо за затылок — сторона НЕ должна прыгать обратно,
  // она держится левая (гистерезис между висками)
  let out = run(rig, 2.2, baseInput({ yaw: Math.PI, facingYaw: 0 }));
  assert.ok(
    out.shoulderSide < -0.8,
    `за затылком сторона держится левая (${out.shoulderSide.toFixed(2)})`
  );

  // Камера дошла до вида СПРАВА — только теперь сторона зеркалится вправо
  out = run(rig, 0.3, baseInput({ yaw: Math.PI + 0.75, facingYaw: 0 }));
  assert.ok(
    out.shoulderSide < 0,
    `на виде справа сторона МЕДЛЕННО начинает переползать (${out.shoulderSide.toFixed(2)})`
  );
  out = run(rig, 2.2, baseInput({ yaw: Math.PI + 0.75, facingYaw: 0 }));
  assert.ok(
    out.shoulderSide > 0.8,
    `на виде справа сторна вправо (${out.shoulderSide.toFixed(2)})`
  );
});

test('камера GTA V: препятствие резко втягивает штангу, а выход из-за него — медленный', () => {
  const rig = makeRig();
  run(rig, 0.4, baseInput({ targetDistanceM: 5.0 }));
  const near = rig.appliedDistanceM;

  // Стена заслоняет обзор: макс. дистанция 1.2 м
  let out = run(
    rig,
    0.3,
    baseInput({
      targetDistanceM: 5.0,
      resolveObstructionM: () => 1.2,
    })
  );
  assert.ok(
    rig.appliedDistanceM < 1.45,
    `штанга быстро прячется за препятствие (${rig.appliedDistanceM.toFixed(2)} м)`
  );

  // Препятствие исчезло — штанга возвращается медленно (с задержкой очистки)
  out = run(rig, 0.45, baseInput({ targetDistanceM: 5.0 }));
  assert.ok(
    out.distanceM < 4.0,
    `возврат из-за препятствия медленный (${out.distanceM.toFixed(2)} м за 0.45 с)`
  );
  out = run(rig, 2.6, baseInput({ targetDistanceM: 5.0 }));
  assert.ok(out.distanceM > 4.4, `в итоге дистанция восстанавливается (${out.distanceM})`);
});

test('камера GTA V: флапающее препятствие на грани НЕ «помпит» камеру рывками', () => {
  const rig = makeRig();
  run(rig, 0.4, baseInput({ targetDistanceM: 5.0 }));
  // Препятствие то задевает, то освобождается 4 раза в секунду (грань стены)
  let last = null;
  let maxFrameStep = 0;
  let lateMaxFrameStep = 0;
  let minDist = Infinity;
  for (let i = 0; i < 300; i++) {
    const t = i / 60;
    const blocked = Math.floor(t * 8) % 2 === 0;
    const out = rig.update(1 / 60, baseInput({
      targetDistanceM: 5.0,
      resolveObstructionM: () => (blocked ? 1.2 : 5.0),
    }));
    minDist = Math.min(minDist, out.distanceM);
    if (last) {
      const step = Math.hypot(out.cam.x - last.cam.x, out.cam.y - last.cam.y, out.cam.z - last.cam.z);
      maxFrameStep = Math.max(maxFrameStep, step);
      if (t > 1.5) lateMaxFrameStep = Math.max(lateMaxFrameStep, step);
    }
    last = out;
  }
  // Единичное быстрое втягивание при первом контакте — ОК (GTA-поведение),
  // но после установления блокировки камера стоит СТАБИЛЬНО, без помпинга
  assert.ok(
    lateMaxFrameStep < 0.06,
    `камера стабильна на флапающем препятствии (late max=${lateMaxFrameStep.toFixed(3)} м/кадр)`
  );
  assert.ok(
    maxFrameStep < 0.9,
    `нет экстремальных рамковых рывков (max=${maxFrameStep.toFixed(3)} м/кадр)`
  );
  assert.ok(minDist > 1.0, `камера не втягивается в лицо при редких задеваниях (min=${minDist.toFixed(2)} м)`);
});

test('камера GTA V: ручной зум колесом мыши остаётся отзывчивым в обе стороны', () => {
  const rig = makeRig();
  run(rig, 0.4, baseInput());
  run(rig, 1.0, baseInput({ targetDistanceM: 6.0 }));
  assert.ok(
    rig.appliedDistanceM > 5.2,
    `отдаление колесом отзывчивое (${rig.appliedDistanceM})`
  );
  run(rig, 0.5, baseInput({ targetDistanceM: 2.0 }));
  assert.ok(
    rig.appliedDistanceM < 2.6,
    `приближение колесом отзывчивое (${rig.appliedDistanceM})`
  );
});

test('камера GTA V: спринт растягивает штангу и добавляет FOV-кик', () => {
  const rig = makeRig();
  run(rig, 0.4, baseInput({ targetDistanceM: 4.0 }));
  const out = run(
    rig,
    1.6,
    baseInput({ targetDistanceM: 4.0, sprint01: 1, velXM: 6.5, velZM: 0 })
  );
  assert.ok(
    out.distanceM > 4.35,
    `штанга растягивается при спринте (${out.distanceM} > 4.0 base)`
  );
  assert.ok(out.fovSprintBoost > 4.0, `FOV кик спринта активен (${out.fovSprintBoost})`);
  // Упреждение фокуса по направлению движения
  assert.ok(out.focus.x > 0.04, `movement lead по скорости (${out.focus.x})`);
});

test('камера GTA V: невалидный yaw сохраняет последний конечный курс, а не сбрасывается к нулю', () => {
  const rig = new CameraRig({ initialDistanceM: 3.1 });
  rig.reset(0, 0, 0, 3.1, Math.PI, 0.24);
  const valid = rig.update(1 / 60, baseInput({ yaw: Math.PI, pitch: 0.24 }));
  const invalid = rig.update(1 / 60, baseInput({ yaw: Number.NaN, pitch: Number.NaN }));

  assert.ok(Math.abs(rig.lastYaw - Math.PI) < 1e-9 || Math.abs(rig.lastYaw + Math.PI) < 1e-9);
  assert.ok(Math.abs(invalid.cam.x - valid.cam.x) < 0.03);
  assert.ok(Math.abs(invalid.cam.z - valid.cam.z) < 0.03, 'камера не прыгает на 180°');
});

// ---------------------------------------------------------------------------
// Боковое смещение на близкой камере. Прицел стоит в точке фокуса, поэтому
// сдвиг фокуса вбок = сдвиг тела вбок в кадре. Чем ближе штанга, тем сильнее
// персонаж уходит со средины — особенно там, где прицел уже скрыт.
// ---------------------------------------------------------------------------
function lateralAt(rig, distanceM, over = {}, seconds = 2.5) {
  const out = run(rig, seconds, baseInput({ targetDistanceM: distanceM, ...over }));
  return { lateral: Math.hypot(out.focus.x, out.focus.z), out };
}

test('камера GTA V: у ближней камеры тело сильнее сбоку, у дальней — как раньше', () => {
  const rig = makeRig();
  const far = lateralAt(rig, 3.1);
  // Дальний план не менялся: прежнее лёгкое плечевое смещение из конфигурации.
  assert.ok(
    Math.abs(far.lateral - rig.farOffsetLateralM) < 0.02,
    `на дальней камере смещение прежнее (${far.lateral.toFixed(3)} ≈ ${rig.farOffsetLateralM})`
  );

  const rig2 = makeRig();
  const steps = [3.1, 2.5, 2.0, 1.5, 1.2, 0.95];
  const samples = steps.map((d) => {
    const out = run(rig2, 2.5, baseInput({ targetDistanceM: d }));
    return { d, lateral: Math.hypot(out.focus.x, out.focus.z), reticle: out.reticleVisible, mode: out.focusMode };
  });
  for (let i = 1; i < samples.length; i += 1) {
    assert.ok(
      samples[i].lateral > samples[i - 1].lateral + 0.02,
      `ближе — сильнее сбоку: ${samples[i].d} м (${samples[i].lateral.toFixed(3)}) > ${samples[i - 1].d} м (${samples[i - 1].lateral.toFixed(3)})`
    );
  }
  const closest = samples.at(-1);
  assert.ok(closest.lateral > far.lateral * 2.5, `вплотную смещение в разы больше дальнего (${closest.lateral.toFixed(3)} против ${far.lateral.toFixed(3)})`);
  assert.equal(closest.reticle, false, 'вплотную прицел уже скрыт — именно там смещение и нужно');
  // Тело остаётся в кадре: угол на камеру меньше половины горизонтального FOV 4:3.
  const angleDeg = (Math.atan2(closest.lateral, closest.d) * 180) / Math.PI;
  assert.ok(angleDeg < 27, `персонаж не вылетает из кадра (${angleDeg.toFixed(1)}° < 27°)`);
});

test('камера GTA V: взгляд в лицо ставит камеру по центру персонажа', () => {
  // Близкая камера ПЕРЕД лицом — портрет: прицел скрыт, тело по центру кадра,
  // никакого плечевого смещения. Именно тут камера смотрит человеку в лицо.
  const rig = makeRig();
  const out = run(rig, 2.5, baseInput({ targetDistanceM: 1.2, facingYaw: 0, neckYM: 1.5, neckXM: 0, neckZM: 0 }));
  assert.equal(out.focusMode, 'portrait-neck');
  assert.equal(out.reticleVisible, false);
  assert.ok(out.faceOn01 > 0.99, `камера определена как смотрящая в лицо (${out.faceOn01})`);
  const lateral = Math.hypot(out.focus.x, out.focus.z);
  assert.ok(lateral < 0.02, `фокус по центру персонажа, а не сбоку (${lateral.toFixed(3)} м)`);
  assert.ok(Math.abs(out.focus.x) < 0.02 && Math.abs(out.focus.z) < 0.02, 'камера стоит на оси тела');
});

test('камера GTA V: взгляд в лицо не отменяет боковое смещение, когда камера сбоку', () => {
  // Тот же зум, но персонаж стоит боком (90°): смещение остаётся полным.
  const rig = makeRig();
  const out = run(rig, 2.5, baseInput({ targetDistanceM: 1.2, facingYaw: Math.PI / 2, neckYM: 1.5 }));
  assert.ok(out.faceOn01 < 0.01, `взгляд не в лицо (${out.faceOn01})`);
  const lateral = Math.hypot(out.focus.x, out.focus.z);
  assert.ok(lateral > 0.3, `сбоку от персонажа смещение остаётся (${lateral.toFixed(3)} м)`);
});

test('камера GTA V: разворот к камере гасит смещение плавно, без скачка', () => {
  // Персонаж плавно поворачивается от «спиной к камере» к «лицом к камере».
  const rig = makeRig();
  run(rig, 1.5, baseInput({ targetDistanceM: 1.2, facingYaw: Math.PI }));
  const samples = [];
  const steps = 40;
  for (let i = 1; i <= steps; i += 1) {
    const facingYaw = Math.PI - (Math.PI * i) / steps;
    const out = rig.update(1 / 60, baseInput({ targetDistanceM: 1.2, facingYaw }));
    samples.push({ facingYaw, lateral: Math.hypot(out.focus.x, out.focus.z) });
  }
  for (let i = 1; i < samples.length; i += 1) {
    assert.ok(
      samples[i].lateral <= samples[i - 1].lateral + 1e-6,
      `смещение только уменьшается при развороте к камере (шаг ${i}: ${samples[i].lateral.toFixed(3)})`
    );
  }
  const settled = run(rig, 1.0, baseInput({ targetDistanceM: 1.2, facingYaw: 0 }));
  const tail = Math.hypot(settled.focus.x, settled.focus.z);
  assert.ok(tail < 0.03, `в конце разворота камера по центру (${tail.toFixed(3)} м)`);
  // За один кадр смещение не прыгает больше чем на 15% исходного.
  const maxStep = samples.reduce((m, s, i) => (i ? Math.max(m, Math.abs(s.lateral - samples[i - 1].lateral)) : m), 0);
  assert.ok(maxStep < 0.08, `переход плавный (макс. шаг ${maxStep.toFixed(3)} м)`);
});

test('камера GTA V: closeLateralExtraM=0 возвращает прежнюю линейную схему', () => {
  const rig = makeRig({ config: { closeLateralExtraM: 0 } });
  const out = run(rig, 2.5, baseInput({ targetDistanceM: 1.2 }));
  const lateral = Math.hypot(out.focus.x, out.focus.z);
  // shoulderOffsetCloseM * close01 + far * farT
  assert.ok(lateral < 0.25, `без добавки смещение прежнее (${lateral.toFixed(3)} м)`);
  assert.ok(lateral > 0.1, 'базовое плечевое смещение осталось');
});
