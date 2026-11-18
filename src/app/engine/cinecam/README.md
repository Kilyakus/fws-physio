# CineCam

Общая камера Physio для Physio Studio и Morphia. Перенесена из реализации
Morphia, основанной на CineCam Rephlexia Studio 4.0.055. Публичная точка входа —
`fws-physio/cinecam`; именованные экспорты также доступны из `fws-physio/engine`.
Модули расположены в `config/`, `core/`, `input/` и `rig/`. Rephlexia в этом
снимке сохраняет свою локальную реализацию.

Проектный адаптер отвечает за якорь шеи, глаза, препятствия, переключение и
восстановление редакторской камеры. В Physio Studio он находится в
`studio/preview.js` и `studio/scene.js`, в Morphia — в
`src/app/scene/preview-camera.js` и `src/app/scene/camera-anchors.js`.

Переиспользуемый модуль игровой камеры от третьего/первого лица. Он не импортирует `THREE`, физический движок или код Rephlexia: основная логика работает в метрах и принимает позицию персонажа, скорость и функции проверки препятствий от проекта-хоста.

## Быстрый старт

```js
import { CineCam } from 'fws-physio/cinecam';

const cineCam = new CineCam({
  camera,                         // Three.js-совместимая камера; можно опустить и применять позу своим адаптером
  canvas: renderer.domElement,    // нужен для pointer lock и мыши; можно опустить для ручного ввода
  config: {
    zoom: { initialDistanceM: 4.0 },
    input: { mouseSensitivityRadPerPixel: 0.0028 },
  },
  isEnabled: () => gameIsRunning,
  isMenuOpen: () => pauseMenuIsOpen,
  onPointerLockChange: ({ wasLocked, nowLocked }) => {
    // Например, показать/скрыть курсор или открыть меню по Esc.
  },
});

function update(dt, actor) {
  // Подайте SI-позицию, направление и динамику персонажа.
  const pose = cineCam.updateThirdPerson(dt, {
    xM: actor.x,
    zM: actor.z,
    groundYM: actor.groundY,
    facingYaw: actor.yaw,
    crouch01: actor.crouchBlend ?? 0,
    prone01: actor.proneBlend ?? 0,
    velXM: actor.velocityX ?? 0,
    velZM: actor.velocityZ ?? 0,
    verticalVelM: actor.verticalVelocity ?? 0,
    sprint01: actor.sprintBlend ?? 0,
    // По желанию — фактическая мировая позиция шеи/якоря в метрах.
    neckXM: actor.neckX,
    neckYM: actor.neckY,
    neckZM: actor.neckZ,
    // Проект передаёт собственную проверку рельефа/стен. Верните допустимую
    // длину штанги в метрах; если коллизий нет, callback можно не задавать.
    resolveObstructionM: (fx, fy, fz, dirX, dirY, dirZ, wantedDistanceM) =>
      worldCameraCollision(fx, fy, fz, dirX, dirY, dirZ, wantedDistanceM),
  });

  cineCam.applyPose(pose, {
    unitsPerMeter: 1,              // например 260, если сцена хранит сантиметры
    worldOrigin: { x: 0, y: 0, z: 0 },
    groundHeightAtMeters: (x, z) => terrainHeightMeters(x, z),
    minGroundClearanceM: cineCam.config.projection.minGroundClearanceM,
  });
  cineCam.updateFov(dt, pose);
}

// В конце жизни проекта освободите курсор и удалите обработчики DOM:
cineCam.exitPointerLock();
cineCam.dispose();
```

`updateThirdPerson()` возвращает чистую позу `{ cam, focus, distanceM, closeT, focusMode, reticleVisible, ... }` и сам не трогает камеру. Это позволяет использовать другой движок: передайте функцию `applyCineCamPose(camera, pose, options)` в `applyPose()` либо примените `pose` вручную.

## Первое лицо

Модуль отвечает за направление взгляда и положение камеры относительно уже подготовленной позиции глаз. Источник самой позиции зависит от проекта: кость головы, сокет, физический торс или обычная точка.

```js
cineCam.setFirstPerson(true); // или cineCam.toggleFirstPerson()
const pose = cineCam.firstPersonPose(
  { x: eyeX, y: eyeY, z: eyeZ },
  { groundYM: feetY, sprint01: sprintBlend },
);
cineCam.applyPose(pose, sceneAdapter);
cineCam.updateFov(dt, pose);
```

Клавиша переключения (в этой игре `V`), скрытие головы/тела и способ вычисления костной позиции остаются ответственностью проекта. В Morphia якорь считает адаптер `src/app/scene/preview-camera.js` (кости в `src/app/scene/camera-anchors.js`), а общий модуль строит камеру и применяет позу.

## Настройки

`DEFAULT_CINECAM_CONFIG` — замороженный экспортируемый объект со штатными настройками этой игры. Передавайте только изменяемые поля: секции сливаются с defaults, остальные параметры сохраняются. `resolveCineCamConfig(overrides)` возвращает независимую изменяемую копию. Все расстояния — метры, углы — радианы, скорость — м/с, время — секунды.

```js
import { CineCam, resolveCineCamConfig } from 'fws-physio/cinecam';

const config = resolveCineCamConfig({
  input: {
    mouseSensitivityRadPerPixel: 0.003,
    maxMouseDeltaPx: 180,
  },
  zoom: {
    initialDistanceM: 3.8,
    minDistanceM: 0.7,
    maxDistanceM: 14,
  },
  framing: {
    chestHeightStandM: 1.32,
    neckHeightStandM: 1.48,
    noReticleFocusHeightScale: 0.9,
  },
});
const cineCam = new CineCam({ camera, canvas, config });
```

### Параметры по секциям

| Секция | Параметры | Значения по умолчанию |
|---|---|---|
| `input` | `initialYawRad`, `initialPitchRad`; `mouseSensitivityRadPerPixel`, `maxMouseDeltaPx`; `thirdPersonPitchMinRad`, `thirdPersonPitchMaxRad`, `firstPersonPitchMinRad`, `firstPersonPitchMaxRad`; `wheelZoomMetersPerPixel` | `π`, `0.24`; `0.0023`, `240`; `−0.45…1.28`, `−1.35…1.42`; `0.0028` |
| `zoom` | `initialDistanceM`, `minDistanceM`, `maxDistanceM` | `3.1`, `0.85`, `10.5` |
| `height` | `bodyHeightM`, `holdDelaySec`, `bandFraction`, `deadbandM`, `hardCapFraction`, `creepLambda`, `creepMaxSpeedMps`, `fastLambda`, `chaseTailLambda`, `teleportSnapM` | `1.8`, `1.2`, `0.25`, `0.045`, `0.46`, `1.5`, `0.95`, `7`, `3.4`, `4.0` |
| `framing` | `portraitDistanceM`, `minBoomDistanceM`, `lookAtCameraDot`, `shoulderOffsetCloseM`, `sideSwapOnRad`, `shoulderSideLambda`, `farOffsetLateralM`, `farOffsetUpM`, `zoomScaleReferenceM`, `zoomRiseFraction`, `zoomShiftFraction`, `chestHeightStandM` / `CrouchM` / `ProneM`, `neckHeightStandM` / `CrouchM` / `ProneM`, `noReticleFocusHeightScale` | `3.0`, `0.9`, `0.32`, `0.17`, `0.5`, `1.4`, `0.16`, `0.16`, `3.1`, `0.075`, `0.045`, `1.36` / `0.98` / `0.5`, `1.5` / `1.1` / `0.55`, `0.9` |
| `movement` | `sprintPullbackM`, `moveLeadMaxM`, `moveLeadSeconds`, `focusFollowLambda`, `boomShrinkLambda`, `boomRestoreLambda`, `boomUserZoomLambda`, `boomClearDelaySec`, `reticleHideDistanceM`, `reticleShowDistanceM`, `fovSprintBoostDeg`, `sprintBlendFollowLambda` | `0.55`, `0.24`, `0.06`, `8.5`, `14`, `2.2`, `8`, `0.22`, `2.85`, `3.2`, `4.5`, `5.5` |
| `obstruction` | `marginM`, `sampleCount`, `minBoomDistanceM`, `hitInsetM` | `0.24`, `20`, `0.45`, `0.3` |
| `firstPerson` | `eyeHeightStandM`, `eyeHeightCrouchM`, `eyeHeightProneM`, `torsoEyeOffsetM`, `captureLeadMaxM`, `captureLeadScale`, `captureLeadFollowLambda`, `eyeHorizontalFollowLambda`, `eyeVerticalFollowLambda`, `eyeForwardM`, `lookDistanceM` | `1.66`, `1.12`, `0.3`, `0.355`, `0.14`, `0.12`, `8`, `70`, `20`, `0.105`, `2.0` |
| `projection` | `baseFovDeg`, `fovFollowLambda`, `minGroundClearanceM` | `42`, `5.5`, `0.32` |

Настройки `reticleHideDistanceM`/`reticleShowDistanceM` образуют гистерезис: держите значение показа выше значения скрытия, чтобы прицел не мерцал у границы. `minBoomDistanceM` — минимальная дистанция уже применённой штанги, тогда как `zoom.minDistanceM` ограничивает желаемую дистанцию из ввода.

### Ввод и состояние

`cineCam.state` — публичное состояние камеры: `yawRad`, `pitchRad`, `distanceM`, `firstPerson`, `pointerLocked`. Его можно читать/менять из любого игрового контроллера. Методы `setFirstPerson()` и `toggleFirstPerson()` переключают режим; `requestPointerLock()` и `exitPointerLock()` управляют захватом указателя.

Если передан `canvas`, модуль подключает обработчики мыши, колеса и
`pointerlockchange`. Без захвата курсора вращение доступно перетаскиванием,
начатым на canvas. `isEnabled` и `isMenuOpen` позволяют приостанавливать ввод;
сенсорный ввод предоставляется адаптером хоста. `setConfig(config)` обновляет
конфигурацию рига и чувствительность ввода. Хост управляет запросом и
освобождением pointer lock; перед удалением активной камеры вызовите
`exitPointerLock()`, затем `dispose()`. Для безголового сервера/ручного ввода
передайте `canvas: null` или создайте `CineCamInputController` отдельно.

## Экспортируемый API

- `CineCam` — готовая библиотека: состояние, ввод, rig, режим первого лица, применение позы/FOV.
- `CineCamRig` — чистый численный риг без DOM и Three.js.
- `CineCamInputController` — независимый обработчик мыши/pointer lock/зума.
- `DEFAULT_CINECAM_CONFIG`, `resolveCineCamConfig` — настройки и создание пользовательской конфигурации.
- `buildCineCamFirstPersonPose`, `applyCineCamPose`, `updateCineCamFov` — отдельные функции для собственного интеграционного слоя.
