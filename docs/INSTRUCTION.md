# fws-physio — руководство

Установка, запуск, настройка, расширение и справочник API. Правила структуры
проекта — в [ARC-INSTRUCTION.md](ARC-INSTRUCTION.md).

## Установка и скрипты

Нужен Node.js >= 20.19.

```bash
npm install git+https://github.com/Kilyakus/fws-physio.git   # как зависимость
npm ci                                                        # в репозитории
```

| Скрипт | Действие |
| --- | --- |
| `npm run dev` | студия на `http://localhost:5177` (Vite, корень `src/web/`) |
| `npm run build` | сборка в `dist/` |
| `npm run preview` | просмотр сборки на порту 4177 |
| `npm run build:standalone` | один HTML-файл `standalone/index.html` |
| `npm test` | юнит-тесты `tests/*.test.js` (`node --test`) |
| `npm run test:browser` | браузерные тесты на Playwright (нужен установленный Chromium) |
| `npm run test:browser:mocap`, `npm run test:browser:facing` | отдельные браузерные тесты |

Браузерные тесты поднимают собственный Vite-сервер; для проверки готовой сборки
задайте `PHYSIO_URL` (адрес или `file://`-путь).

## Структура

```
src/app/main.js       запуск студии
src/app/studio/       интерфейс: области, раскладка, превью, обмен между областями
src/app/engine/       физика, механика движения, сессия, CineCam, анимация
src/plugins/          worlds/ (карты), viewport3d/ (плагин сцены)
src/config/           app.js (раскладки), module.js (паспорт модуля)
src/web/              index.html, стили, шрифты
api/                  engine.js и studio.js: публичные реэкспорты
```

Подробные правила — в `ARC-INSTRUCTION.md`.

## Студия

Области: «3D Просмотр», «Структура», «Физика», «Объекты сцены»,
«Управление». Раскладка
адаптивна (три режима по ширине окна: до 680, до 1020 и шире), сохраняется
в `localStorage` отдельно для каждого режима; меню «Вид» меняет и сбрасывает её.

- **Просмотр** — свободный обзор сцены. **Управление** — режим персонажа.
- **Запустить** (в шапке) открывает игровую сцену на весь экран и включает
  управление; выход — кнопка или Esc (первое нажатие освобождает курсор,
  второе возвращает в редактор).
- Панель «Физика»: пауза, шаг, сброс, гравитация предметов (-25…0 м/с²),
  масштаб времени (0,25–2).
- Панель «Объекты сцены»: список предметов сцены, добавление (сфера, куб,
  груша), масса выбранного (0,1–100 кг), импульс, удаление.
- Панель «Управление»: положение персонажа, кнопки движения, выбор походки.
- «Объект» выбирает управляемое тело: капсульный манекен, куб или сфера.

| Ввод | Действие |
| --- | --- |
| W A S D / стрелки | движение |
| Shift | бег |
| Пробел | прыжок |
| C / X | присед / положение лёжа |
| V | вид от третьего / первого лица |
| Мышь, колесо | камера CineCam, дистанция |
| Shift + ЛКМ | взять и перетащить предмет в игре (в редакторе предметы тянутся мышью) |

На сенсорном экране доступны экранные кнопки движения и действий. Если браузер
не даёт захватить курсор, камеру можно вращать перетаскиванием.

В третьем лице с видимым прицелом тело следует направлению камеры (A/D — приставной
шаг, S — спиной); без прицела камера свободно облетает персонажа, а тело
разворачивается по скорости. В первом лице тело поворачивается вместе с камерой
всегда. Движение персонажа ограничено областью ±3 м по X/Z, если карта не задаёт
свои границы.

Походка: «автоматически по скорости» или явный выбор `walk`, `jog`, `run`,
`sprint`. Выбор влияет только на анимацию, не на физическую скорость; присед и
прыжок выбираются отдельно.

## Концепции

- **Единицы** — метры, секунды, килограммы, м/с². Поля с суффиксом `M` — метры
  (`positionM`, `radiusM`).
- **PhysioWorld** — обёртка над миром Cannon: предметы (`createProp`), статическая
  карта (`setEnvironment`), кинематические акторы, захват. Владеет созданными телами
  и удаляет их в `dispose()`. Мир можно передать снаружи (`world`): тогда им шагает
  хозяин, а `step()` запрещён.
- **Сессия** (`createPhysioSession`) — готовый мир с предметами по умолчанию,
  контроллером персонажа и подпиской на неизменяемые снимки состояния. Хост сам
  вызывает `step(dt)`.
- **Механика движения** — чистые функции и состояние без Three.js и DOM
  (`createLocomotion`, `createLocomotionState`); `PhysicsBridge` связывает её
  с объектом, у которого есть `position`.
- **CineCam** — камера третьего и первого лица; работает в метрах, позу применяет
  адаптер хоста.
- **Области (scopes)** — независимые панели студии. Общаются через обменник
  `createScopeExchange` с каналами `simulation`, `selection`, `control`, `display`:
  каналы отдают замороженные снимки и принимают только разрешённые команды.
- **Анимация** — необязательный слой Three.js: mocap-клипы управляют походкой,
  позой стоп и тазом, присед ретаргетируется под длину ног модели. Анимация пишет
  кости и не двигает физический корень.

## Настройка

Параметры `PhysioWorld` (все необязательны):

| Параметр | По умолчанию | Смысл |
| --- | --- | --- |
| `gravity` | `[0, -9.81, 0]` | гравитация собственного мира |
| `world`, `cannon`, `material` | `null`, `CANNON`, новый | внешний мир, реализация Cannon, материал |
| `floor`, `floorY` | `true` для собственного мира, `0` | плоскость пола |
| `iterations`, `tolerance` | `24`, `0.0005` | решатель |
| `maxStep`, `maxFrame` | `1/120`, `1/15` с | подшаг и предел кадра |

`step(dt)` режет кадр до `maxFrame` и делит на подшаги не длиннее `maxStep`;
лишнее время не догоняется. `setGravity([x,y,z])` или `setGravity(x,y,z)` будит предметы.

Параметры `createPhysioSession({ initialProps, gravity })`: `gravity` — число от
-40 до 0 (по умолчанию -9.81), иначе `RangeError`; `initialProps` — массив
спецификаций предметов (по умолчанию `DEFAULT_STUDIO_PROPS`). Остальное меняют
методы: `setGravity` (-40…0), `setTimeScale` (0,25–2), `setSelectedMass` (0,1–100).

Спецификация предмета (`createProp`):

| Поле | Применимо к | Смысл |
| --- | --- | --- |
| `type` | все | `sphere`, `box`, `pendulumBag` |
| `positionM` | все | положение `[x,y,z]` |
| `radiusM` | сфера, груша | радиус |
| `halfExtentsM` | куб | половины размеров `[x,y,z]` |
| `heightM`, `anchorM` | груша | высота и точка подвеса |
| `mass` | все | масса, кг |
| `velocityM`, `linearDamping`, `angularDamping` | все | начальная скорость, демпфирование |
| `buoyant`, `boundsM` | все | плавучесть; границы бассейна `{minXM,maxXM,minZM,maxZM,maxYM}` |

Карта (`setEnvironment`): `boxes` (`{position, halfExtents, isWall}` в единицах
сцены; перевод в метры через `unitsPerMeter` и `origin`), `ramps`
(`{axis:'x'|'z', minXM, maxXM, minZM, maxZM, hStartM, hEndM}`), `cylinders`
(`{xM, zM, radiusM, heightM}`), `pools` (`{type:'water', xM, zM, halfXM, halfZM,
waterLevelM}`), `heightfield` (`{heightAtMeters(x,z)}`), `walkableRagdoll`.
Вода и рельеф работают по упрощённым правилам, это не гидродинамика и не меш-решатель.

Фильтры столкновений: `GROUPS = { GROUND: 1, RAGDOLL: 2, ACTOR: 2, PROP: 4, PROPS: 4 }`;
собственные тела задавайте с совместимыми `collisionFilterGroup`/`Mask`.

Настройка механики движения и камеры:

- `resolveLocomotionConfig(overrides)`, `LOCOMOTION_TUNING`, `GAIT`, `FOOTING` —
  данные походки и постановки стоп; `createCharacterController({ physicsConfig })`
  принимает переопределения.
- `DEFAULT_CINECAM_CONFIG` — замороженные значения камеры по секциям `input`,
  `zoom`, `height`, `framing`, `movement`, `obstruction`, `firstPerson`, `projection`;
  `resolveCineCamConfig(overrides)` возвращает изменяемую копию с вашими правками.
  Расстояния — метры, углы — радианы.

Модуль для `framework-preparatorio` (`fws-physio/module`): параметр
`params.physio.gravity` (по умолчанию -9.81, от -40 до 0). Компоненты:
`physio.engine`, `physio.studio`, `physio.cinecam`, `physio.session`
(сессия с гравитацией из параметров; освобождается вместе с приложением).

```js
// config/modules.js приложения
export default { modules: { physio: () => import("fws-physio/module") } };
```

## Примеры

Мир без сессии:

```js
import { PhysioWorld } from "fws-physio";

const sim = new PhysioWorld();
const ball = sim.createProp({ type: "sphere", positionM: [0, 2, 0], radiusM: 0.2, mass: 2 });
sim.setEnvironment({
  boxes: [{ position: [2, 0.5, 0], halfExtents: [0.5, 0.5, 0.5] }],
  cylinders: [{ xM: 3, zM: 0, radiusM: 0.4, heightM: 1.2 }],
});
sim.addActor("player", { position: [-1, 0, 0], radius: 0.28, height: 1.7 });
sim.moveActor("player", [-0.5, 0, 0]);          // цель до следующего step

for (let i = 0; i < 120; i++) sim.step(1 / 60);

const grab = sim.grab(ball, [0, 0.2, 0]);       // мировая точка захвата
if (grab) { sim.moveGrab(grab, [0.5, 1, 0]); sim.releaseGrab(grab, [2, 1, 0]); } // бросок до 12 м/с
sim.dispose();
```

Актор — кинематическое тело, которое толкает предметы; перемещение дальше 1,25 м
за кадр считается телепортацией и никого не толкает. Столкновения самого актора со
стенами и реакцию на персонажа обеспечивает хост.

Существующий мир Cannon:

```js
import { PhysioWorld, applyEnvironmentEffects, CANNON } from "fws-physio";

const physics = new PhysioWorld({ world: hostWorld, cannon: CANNON });
physics.setEnvironment({ boxes: mapBoxes, pools: waterPools });

function substep(dt) {                           // шагом управляет хозяин мира
  applyEnvironmentEffects({ world: hostWorld, props: physics.props,
    pools: physics.pools, heightfield: physics.heightfield, dt });
  hostWorld.step(dt);
}
physics.dispose();                               // тела хозяина не трогает
```

Заимствованный мир не получает пол, материалы контакта и гравитацию; их задаёт хост.

Обменник областей:

```js
import { createPhysioSession } from "fws-physio/engine";
import { createDisplayState, createScopeExchange } from "fws-physio/studio";

const session = createPhysioSession();
const display = createDisplayState();
const scopes = createScopeExchange({ session, display });

const off = scopes.channel("simulation").subscribe((s) => console.log(s.gravity));
scopes.channel("simulation").setGravity(-5);
scopes.channel("control").pressKey("KeyW");
for (let i = 0; i < 60; i++) session.step(1 / 60);

off();
scopes.dispose();      // только подписки обменника
display.dispose();
session.dispose();     // тела, ограничения, контроллер
```

Анимация персонажа на Three.js (`root` — `THREE.Group` с костями):

```js
import { createCharacterController } from "fws-physio/engine";
import { createModelPoseRig, MocapLocomotionAnimator } from "fws-physio/animation";

const controller = createCharacterController({ root });
const rig = createModelPoseRig(root);            // null, если нет нужных костей
const animation = new MocapLocomotionAnimator({ root, rig, groundAt: () => 0 });

// каждый кадр
controller.setCameraView({ yaw: cameraYaw, firstPerson, reticleVisible });
controller.update(dt);                           // двигает root
animation.update(dt, controller.physics.state, {
  crouching: controller.crouching, prone: controller.prone,
  running: controller.keys.has("ShiftLeft"),
  cameraCoupled: controller.cameraCoupled,
  // forcedGait: "walk" | "jog" | "run" | "sprint"; без поля — автоматически
});
```

`yaw` — угол CineCam от точки фокуса к камере. Корень должен стоять на опорной
поверхности, `state.groundY` — её мировая высота. Для другого рига передайте свой
адаптер с `bones`, `rest`, `signs`, `reset()` и `apply(pose)`; нужны обе ноги
и равномерный масштаб.

Камера:

```js
import { CineCam } from "fws-physio/cinecam";

const cam = new CineCam({ camera, canvas: renderer.domElement,
  config: { zoom: { initialDistanceM: 4 } } });
const pose = cam.updateThirdPerson(dt, { xM, zM, groundYM, facingYaw });
cam.applyPose(pose, { unitsPerMeter: 1 });
cam.updateFov(dt, pose);
// первое лицо: cam.setFirstPerson(true); cam.firstPersonPose({ x, y, z });
cam.exitPointerLock(); cam.dispose();
```

`updateThirdPerson` принимает также `crouch01`, `prone01`, `velXM`, `velZM`,
`verticalVelM`, `sprint01`, `neckXM/YM/ZM` и `resolveObstructionM(fx,fy,fz,dx,dy,dz,wantedM)`
для проверки препятствий. Метод возвращает позу и сам камеру не меняет.
Опции `isEnabled` и `isMenuOpen` приостанавливают ввод; `canvas: null` отключает
DOM-обработчики.

## Расширение

### Карта (плагин мира)

Каждая карта — папка `src/plugins/worlds/<id>/` с `manifest.json` и файлом входа.
Студия находит их по маске `plugins/worlds/*/manifest.json`; править код студии не нужно.

```json
{ "kind": "world", "id": "yard", "label": "Двор", "description": "Площадка с ящиком",
  "shortcut": "Shift 5", "entry": "world.js", "order": 5 }
```

```js
// src/plugins/worlds/yard/world.js
export const id = "yard", label = "Двор";
export const spawnPoints = [{ id: "center", label: "Центр", x: 0, z: 0, yaw: 0 }];

export function mount(ctx) {
  const { THREE } = ctx;
  ctx.arena({ half: 6, groundY: 0 });
  const crate = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
  crate.position.set(2, 0.5, 0);
  ctx.add(crate);
  ctx.physics.addBox({ position: [2, 0.5, 0], halfExtents: [0.5, 0.5, 0.5] });
  ctx.own(() => { crate.geometry.dispose(); crate.material.dispose(); });
}
export function update(dt, ctx) {}
export function dispose(ctx) {}
export default { id, label, spawnPoints, mount, update, dispose };
```

В `ctx.physics` доступны `addBox`, `addRamp`, `addCylinder`, `addPool`,
`clearMapProps`; предметы карты создаёт `ctx.state.mapBridge.spawnMapProp(spec)`
(спецификация как у `createProp`). Всё, что карта создаёт, освобождайте через
`ctx.own(fn)`. Образец полной карты — `gym/world.js`.

### Область студии

1. Опишите область в `src/app/studio/registry.js`:
   `registry.register(Object.freeze({ id, areaId, label, hint, selector, hideable, iconPath, template }))`,
   где `template` — HTML с корнем, подходящим под `selector`.
2. Напишите `activate({ node, exchange, session })` в `src/app/studio/scopes.js`.
   Функция работает только с `node` и каналами обменника и возвращает функцию
   освобождения ресурсов.
3. Добавьте пару `[id, activate]` в список активации в `src/app/studio/app.js`.
4. При необходимости задайте положение в `placements` (`src/config/app.js`).

```js
export function activateStats({ node, exchange }) {
  const sub = exchange.channel("simulation").subscribe((s) => {
    node.querySelector("[data-count]").textContent = s.count;
  });
  return () => sub();
}
```

Чтобы область могла вызывать новую команду, добавьте метод в сессию и его имя
в список команд нужного канала в `createScopeExchange`
(`src/app/studio/scopes/exchange.js`).

## Публичный API

Импорты `fws-physio/engine` и `fws-physio/studio` не создают рендерер, DOM-слушатели
и цикл событий. Сигнатуры ниже взяты из кода; `?` — необязательный аргумент.

### `fws-physio`

| Имя | Назначение |
| --- | --- |
| `PhysioWorld(options?)` (также `default`) | мир предметов, карты, акторов и захвата |
| `GROUPS`, `CANNON` | группы фильтров столкновений; реэкспорт `cannon-es` |
| `strikeProps(props, origin, direction, reach = 1.25, impulse = 18)` | удар по предметам; возвращает число задетых |
| `applyEnvironmentEffects({ world, props, pools, heightfield, strikers, waterBodies, dt })` | вода, рельеф, границы бассейнов, толчок конечностей; вызывать перед каждым подшагом |

Методы `PhysioWorld`: `createProp(spec)`, `resetProp(p)`, `removeProp(p)`,
`clearProps()`, `impulse(prop, impulse, relativePoint?)`, `strike(origin, direction, reach?, impulse?)`,
`grab(prop, worldPoint?)`, `moveGrab(grab, position)`, `releaseGrab(grab, throwVelocity?)`,
`setEnvironment(spec)`, `clearEnvironment()`, `addActor(id, { position, radius, height })`,
`moveActor(id, position, { teleport }?)`, `removeActor(id)`, `setGravity(...)`,
`step(dt)`, `dispose()`. Поля: `world`, `props`, `pools`, `heightfield`, `statics`, `actors`.

### `fws-physio/engine`

Включает всё из `fws-physio` и `fws-physio/cinecam`, а также:

| Имя | Назначение |
| --- | --- |
| `createPhysioSession({ initialProps?, gravity? })` | сессия; методы ниже |
| `DEFAULT_STUDIO_PROPS` | предметы сессии по умолчанию (шар, куб, груша) |
| `createCharacterController({ root, bounds?, baseY?, speed?, physicsConfig?, emit? })` | контроллер персонажа без рендерера |
| `createMotionControllerClass(deps)` | класс контроллера с моделью и анимацией; `deps` задаёт хост (Three.js, риг, анимационные адаптеры) |
| `bindCharacterInput({ engine, target?, root?, isEnabled?, excludedSelector?, checkPointerEnabled? })` | привязка клавиатуры и кнопок `[data-move]`; возвращает объект с `dispose()` |
| `PropController`, `createPropController(options)` | управляемый шар или куб на реальном теле Cannon |
| `PhysicsBridge(adapter, emit?)` | связь механики движения с объектом, имеющим `position` |
| `GAIT`, `FOOTING` | данные походки и постановки стоп |
| `createLocomotion({ state, world?, config?, hooks? })`, `createLocomotionState()`, `resetLocomotionState(state)` | ядро механики движения |
| `buildInputFrame`, `sanitizeInputFrame`, `EMPTY_INPUT` | кадр ввода механики |
| `MOVE`, `MOVE_PLUGINS`, `resolveMoves`, `LOCOMOTION_PLUGIN_CONTRIBUTION`, `LOCOMOTION_TUNING`, `LOCOMOTION_VERSION`, `resolveLocomotionConfig` | набор движений и их настройка |
| `composeSpeedMultiplier`, `updateGaitState`, `stepGroundMotion`, `dampImpulseVelocity`, `turnMomentumTo`, `commitMomentumTo`, `stripMomentumInto` | шаги наземного движения |
| `stepGravity`, `integrateVertical`, `airGravityMultiplier`, `resolveVerticalContact`, `clampDescentSpeed`, `attemptJump` | воздух и прыжок |
| `LANDING`, `applyLandingImpact`, `resolveLanding`, `groundStateAfterLanding`, `consumeJumpBuffer` | приземление |
| `clamp`, `smoothstep`, `easeOut`, `len2`, `normalize2`, `angleDelta`, `turnToward` | математика |

Методы сессии:

| Группа | Методы |
| --- | --- |
| Состояние | `snapshot()`, `subscribe(listener, { immediate = true }?)` (возвращает отписку), `running`, `disposed`, `getEntries()` |
| Время и мир | `setRunning(bool)`, `setGravity(n)`, `setTimeScale(n)`, `step(dt, { force }?)`, `stepOnce()`, `reset()`, `dispose()` |
| Предметы | `addProp(type)`, `select(id)`, `removeSelected()`, `setSelectedMass(kg)`, `impulseSelected([x,y,z]?)` |
| Захват | `beginGrab(id, [x,y,z])`, `moveGrab([x,y,z])`, `endGrab(throwVelocity?)` |
| Персонаж | `pressKey(code)`, `releaseKey(code)`, `clearKeys()`, `jump()`, `toggleCrouch()`, `toggleProne()`, `resetActor()`, `setCameraYaw(rad)`, `setCameraView({ yaw, firstPerson, reticleVisible, aimOrigin?, aimPoint? })`, `setPlayerModel('capsule' \| 'box' \| 'sphere')` |
| Карта | `setMapEnvironment(spec)`, `clearMapEnvironment()`, `addMapProp(spec)`, `clearMapProps()` |
| Доступ к объектам | `physio` (`PhysioWorld`), `controller`, `playerProp` — для рендерера и хоста |

`snapshot()` возвращает замороженный объект `{ running, gravity, timeScale, selectedId,
props, selected, playerModel, actor }`; `actor` — `{ position, velocity, rotationY,
grounded, crouching, prone, speed }`. Подписчикам снимок отправляется не чаще чем раз в
0,12 с симуляции и при каждой команде. Вызовы после `dispose()` бросают ошибку.

Контроллер персонажа: `update(dt)`, `snapshot()`, `pressKey`, `releaseKey`,
`clearKeys`, `jump`, `toggleCrouch`, `toggleProne`, `teleport([x,y,z])`,
`setCameraYaw`, `setCameraView`, `dispose`; свойства `physics`, `keys`, `crouching`,
`prone`, `cameraCoupled`, `cameraFirstPerson`, `cameraAimRay`. Для `bindCharacterInput`
хост обязан предоставить `pressKey`, `releaseKey`, `clearKeys`, `jump`; для клавиш C и X —
также `toggleCrouch`, `toggleProne`.

### `fws-physio/cinecam`

| Имя | Назначение |
| --- | --- |
| `CineCam({ camera?, canvas?, config?, isEnabled?, isMenuOpen?, onPointerLockChange?, ... })` | камера: `state` (`yawRad`, `pitchRad`, `distanceM`, `firstPerson`, `pointerLocked`), `updateThirdPerson`, `firstPersonPose`, `applyPose`, `updateFov`, `setFirstPerson`, `toggleFirstPerson`, `requestPointerLock`, `exitPointerLock`, `setConfig`, `reset`, `dispose` |
| `CineCamRig` | численный риг без DOM и Three.js |
| `CineCamInputController` | мышь, колесо, pointer lock |
| `DEFAULT_CINECAM_CONFIG`, `resolveCineCamConfig(overrides?)` | настройки |
| `buildCineCamFirstPersonPose`, `applyCineCamPose`, `updateCineCamFov`, `applyCineCamBodyHeight` | функции для собственного адаптера |
| `CINECAM_BODY_RELATIVE_KEYS`, `CINECAM_REFERENCE_BODY_HEIGHT_M` | параметры, привязанные к росту тела |

### `fws-physio/animation` (нужен `three`)

| Имя | Назначение |
| --- | --- |
| `MOCAP_ANIMATIONS`, `mocapData(kind)`, `mocapEntry(id)` | каталог клипов: CMU walk, jog, run, sprint, jump и два набора приседа |
| `MocapPlayer({ id, rig, root })`, `sampleCurve` | проигрыватель клипа (`advance(dt)`) |
| `MapPoseRig`, `createModelPoseRig(root)`, `resolveModelBones(root)`, `MODEL_BONE_ALIASES`, `CORE_BONES` | позирование костей модели |
| `MocapLocomotionAnimator({ root, rig, groundAt, measureLowestPoint? })`, `measureSkinnedLowestPoint` | анимация походки по состоянию физики (`update`, `reset`) |
| `ResonanceAnimator`, `ResonancePreview`, `blendToIdle` | процедурная анимация и превью |
| `solveCrouchLegs`, `orientCrouchLegs`, `CROUCH_LATERAL_STRIDE`, `CrouchFooting` | IK и постановка стоп в приседе |

### `fws-physio/studio` (`/scopes`)

| Имя | Назначение |
| --- | --- |
| `createScopeExchange({ session?, display? })` | обменник: `channel(name)` (`simulation`, `selection`, `control`, `display`), `dispose()`; канал — `value`, `subscribe`, `dispatch` и методы разрешённых команд |
| `createDisplayState({ gridVisible?, colliderVisible?, characterVisible? })` | состояние вида: `snapshot`, `subscribe`, `setGridVisible`, `setColliderVisible`, `setCharacterVisible`, `setAnimationGait`, `resetView`, `dispose` |
| `createPhysioObjectTemplate()`, `PHYSIO_OBJECT_TEMPLATE`, `mountPhysioObjectSelector({ node, modelSource, createSelect })` | селектор управляемого объекта |
| `collectObjectStructure(root)`, `renderObjectStructure(...)`, `PHYSIO_STRUCTURE_PANEL`, `PHYSIO_OBJECT_ICON_PATH`, `PHYSIO_STRUCTURE_ICON_PATH` | дерево структуры объекта |
| `makePhysioObjectPortraits(options)`, `makePropVisual(type, radius, { colors }?)`, `PROP_COLORS`, `PHYSIO_PROP_COLORS` | портреты и меши предметов |
| `BONE_GROUP_COLORS`, `BONE_GROUP_LABELS`, `classifyBoneGroup`, `boneGroupColor`, `summarizeBoneGroups` | группы костей |

### Остальные пути

- `fws-physio/module` — паспорт модуля (см. «Настройка»).
- `fws-physio/locomotion/*` — файлы из `src/app/engine/movement/mechanics/`.
- `fws-physio/studio/objects.css` — стили селектора объекта.
- `fws-physio/control` и `fws-physio/contracts/locomotion` совпадают с `fws-physio/engine`;
  `fws-physio/api/engine(.js)` и `fws-physio/api/studio(.js)` — прямые пути к `api/`.

## Тесты

`npm test` запускает юнит-тесты: падение и контакты, статическая геометрия,
груша, вода и рельеф, акторы, телепортация и захват, жизненный цикл мира,
сессии и обменник, механика движения, CineCam, mocap, паспорт модуля, независимость
движка от студии. `npm run test:browser` проверяет в Chromium настоящий `viewport3d`,
ввод, выбор и перетаскивание, панели, превью, mocap и ориентацию персонажа.

## Лицензии встроенных материалов

Сам пакет проприетарный (`LICENSE`, `UNLICENSED`). Полные уведомления — в
`THIRD_PARTY_NOTICES.txt`.

- `character-mannequin` (манекен студии) — только для некоммерческого использования;
  для коммерческого нужно письменное разрешение.
- Клипы `walk`, `jog`, `run`, `sprint`, `jump` — данные CMU Motion Capture Database,
  свободные для любого использования.
- Клипы `crouch-idle` и `crouch-walk` — сэмплы FBX-анимаций; автор и лицензия не
  установлены, права на распространение проверяйте отдельно.
- Ограничения действуют и на исходники, и на сборки, включая `standalone/index.html`.

## Kinetica

Используйте ECMAScript-модули. Для новой интеграции:

```js
import { createChain, createRigForModel } from 'fws-physio/kinetica';
const chain = createChain({points: [[0,0,0],[0,-0.1,0],[0,-0.2,0]], radius: 0.01});
chain.setColliders([{a:[0,-0.3,0], b:[0.1,-0.3,0], radius:0.04}]);
chain.grab(2, [0.08,-0.18,0]);
chain.advance(1/60);
const points = chain.positions();
chain.release();
```

Координаты в метрах, время в секундах. Вызывайте `advance(dt)` один раз за кадр. Шаг по умолчанию 1/120 с, до 8 подшагов. `setRoot(xyz)` задаёт положение закреплённой точки, `setGravity(xyz)` — ускорение в общей системе координат. Для Z вверх задайте `[0,0,-9.81]`. `grab` принимает индекс подвижной точки, цель и податливость; `reset` возвращает исходные позиции. Коллизии дискретные, между точками цепочки и сферами либо капсулами, без проверки всей поверхности меша. Не запускайте два решателя на одних костях одновременно.

Скелетный режим: `createRigForModel({ THREE, root, enabled:true })` возвращает объект с `rig` либо `null`, если скелет не найден. Вызывайте `rig.step(dt)`. Для совместимости доступны `SpringRig` и `createSpringIkForModel` из `fws-physio/spring-ik`. В контейнере Physio доступна ленивая точка `physio.kinetica`. Для тестов ядра: `node --test tests/kinetica.test.js`.
