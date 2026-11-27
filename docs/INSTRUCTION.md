# fws-physio — instructions

How to install, run, configure and extend the project. Structure rules for AI models and developers are in [ARC-INSTRUCTION.md](ARC-INSTRUCTION.md).


## FWS Physio

Физический движок на `cannon-es` 0.20.0, управление персонажем и собственная
браузерная студия. Основная физика выделена из карты «Зал» Rephlexia. Движок
не требует Three.js или UI; студия использует `uix-preparatorio`, встроенный
`viewport3d` пакета `framework-preparatorio` и `character-mannequin`.

> **Права:** `character-mannequin` разрешён для некоммерческого использования;
> коммерческое использование требует отдельного разрешения. Источник сэмплов
> двух FBX-приседов указан в Morphia, но сведения об их авторе и лицензии в
> имеющихся материалах отсутствуют; права на дальнейшее использование и
> распространение нужно проверить отдельно. Полные уведомления:
> `THIRD_PARTY_NOTICES.txt` и `licenses/`.
>
> Этот снимок `fws-physio` ещё не опубликован; удалённая установка самого
> Physio не подтверждена. Пакет помечен `UNLICENSED`.

### Установка

После публикации совместимых исходников и настройки доступа к Git:

```bash
npm install git+https://github.com/Kilyakus/fws-physio.git
```

Для работы с локальными исходниками нужны Node.js **не ниже 20.19** и доступ
к npm и указанным Git-зависимостям:

```bash
cd fws-physio
npm ci
npm test
npm run dev                 # локальная студия
npm run build               # dist/
npm run build:standalone    # автономный standalone/index.html
```

В `package-lock.json` framework закреплён на коммите
`7abc9db5ca9fd633a0f86497dc79fbf3876ff464`, содержащем встроенный `viewport3d`.
Чистая установка и обе сборки проверены с этим lock; это не подтверждает
публикацию самого Physio. Автономный HTML содержит скрипты, стили, шрифты и
лицензионные уведомления; открывайте его в браузере с WebGL. Ограничения прав
выше одинаково относятся к исходникам и сборкам.

Для браузерных регрессий установите Chromium для Playwright и запустите
`npm run test:browser`. Тест поднимает отдельный Vite-сервер; для проверки
готовой сборки можно задать `PHYSIO_URL` с адресом либо `file://`-путём.

### Студия

Интерфейс повторяет компоновку Evolvia в жёлто-серой гамме: область просмотра,
«Отображение», «Физика» и «Управление». На узком экране панели становятся
вкладками. Расположение можно менять и сбрасывать в меню «Вид».

Над 3D-сценой доступны режимы **«Просмотр»** (свободный обзор) и
**«Управление»**. Кнопка **«Запустить»** в шапке открывает игровую сцену на
весь экран и временно включает управление персонажем. Селектор в игре позволяет
перейти к свободному обзору и обратно. При выходе восстанавливаются прежний
режим, вид камеры, компоновка панелей и состояние паузы симуляции. Выбор
«Управление» в редакторе сам по себе игру не запускает.

В игре WASD/стрелки перемещают персонажа, Shift ускоряет, Пробел прыгает,
C приседает, X переключает положение лёжа, **V** меняет вид от третьего и
первого лица. Мышь управляет CineCam, колесо изменяет расстояние. На сенсорном
экране используйте кнопки и проводите по сцене для обзора. В панели
«Управление» можно оставить автоматический выбор походки по скорости или до
запуска выбрать шаг, трусцу, бег либо спринт из CMU. Выбор меняет только
анимацию, а не физическую скорость; C и Пробел по-прежнему выбирают отдельные
присед и прыжок. Esc сначала
освобождает курсор, а при свободном курсоре возвращает в редактор; есть и
кнопка выхода. Если браузер запрещает захват курсора, камеру можно вращать
перетаскиванием мыши.

В третьем лице с видимым прицелом тело следует направлению камеры: A/D дают
приставной шаг, S — движение спиной, диагонали сохраняют оба направления. При
приближении камеры или заслонении штанги прицел может исчезнуть: тогда камера
свободно облетает стоящего персонажа, а при движении тело разворачивается по
скорости. V включает первое лицо, где тело сразу поворачивается вместе с
камерой даже на месте. Прицел — исходный круглый `b-play-reticle` Rephlexia,
не нарисованное поверх камеры перекрестие.

В сцене — манекен, мяч, куб и подвесная груша. В редакторе их можно тянуть
мышью; в игре для захвата используйте **Shift + ЛКМ** (с захваченным курсором
цель выбирается по центральному прицелу). Демонстрационная площадка ограничивает
движение персонажа областью ±3 м по X/Z. Кнопка «Пауза» в панели физики
управляет симуляцией отдельно от кнопки запуска игры; там же доступны шаг,
сброс, добавление и удаление предметов, масса, импульс, гравитация предметов и
масштаб времени. Гравитация персонажа задаётся профилем движения, а не
ползунком гравитации предметов.

### Анимация движения

В `src/app/engine/animation/clips/` находятся **семь неизменённых файлов данных из
Morphia**: CMU walk `08_01`, jog `16_35`, run `09_01`, sprint `16_46`,
jump/land `13_11`, а также два набора сэмплов, снятых с FBX
`CrouchLoop_new.fbx` и `Crouch_WalkFwd_new.fbx`. Исходные FBX во время работы
не загружаются. Файлы сравниваются с исходной поставкой по SHA-256 в тестах.

Кривые стоп и таза CMU управляют походкой с привязкой к физической
скорости, постановкой стоп и IK; полёт и приземление берут данные из CMU jump.
Присед интерполирует кватернионы и траектории стоп FBX и ретаргетирует их под
длину ног манекена. Анимация пишет кости, но не перемещает физический корень;
коллайдер в этой демосцене остаётся полной высоты и в приседе/лёжа. Это
адаптация тех же данных к другому ригу, а не покадровая копия исходного FBX.

Не все движения записаны: расслабленные руки и часть корпуса дополняются
процедурно, разворот/поперечная походка используют встроенный процедурный fallback,
а положение лёжа и ползание — процедурные, поскольку соответствующих mocap в
переданном наборе нет. Автоматический выбор удерживает CMU walk для обычной
ходьбы и смешивает походки по скорости при беге. В явном режиме выбранный
клип применяется на земле при движении вперёд; он не подменяет прыжок или
присед и не меняет физику. Крайние развороты могут временно использовать
процедурную постановку ног, пока тело не развернулось по скорости.

Необязательный экспорт `fws-physio/animation` требует Three.js
`>=0.180 <0.190` у хоста (проверен с `0.186.1`). Физика и камера сами по себе
Three.js не требуют. Например, для корня Three.js с уже сопоставленными костями:

```js
import { createCharacterController } from 'fws-physio/engine';
import { createModelPoseRig, MocapLocomotionAnimator } from 'fws-physio/animation';

const controller = createCharacterController({ root }); // root — THREE.Group
const rig = createModelPoseRig(root); // семантические кости капсулы/FBX
const animation = new MocapLocomotionAnimator({ root, rig, groundAt: () => 0 });
// Каждый кадр, после ввода. Эти значения предоставляет камера хоста:
controller.setCameraView({ yaw: cameraYaw, firstPerson, reticleVisible });
controller.update(dt); // только физика, меняет root
const keys = controller.keys;
const back = keys.has('KeyS') || keys.has('ArrowDown') || keys.has('down');
const forward = keys.has('KeyW') || keys.has('ArrowUp') || keys.has('up');
animation.update(dt, controller.physics.state, {
  crouching: controller.crouching, prone: controller.prone,
  running: keys.has('ShiftLeft') || keys.has('ShiftRight'),
  cameraCoupled: controller.cameraCoupled, backwardInput: back && !forward,
  // forcedGait: 'walk' | 'jog' | 'run' | 'sprint' или null для автоматики
});
```

`yaw` — угол CineCam от точки фокуса к камере, `reticleVisible` — видимость из
фактической позы CineCam, а не только положение колеса. Пока прицел виден,
контроллер направляет тело вперёд по камере; при первом лице делает это сразу,
даже если физическая сессия на паузе. Если нужны прежние независимые повороты,
можно использовать только `setCameraYaw(yaw)`: по умолчанию тело следует
скорости. `createPhysioSession` также предоставляет `setCameraView`. Анимация
отмечает процедурный боковой/обратный шаг как `directional-gait`, не как CMU;
при направленном приседе с `cameraCoupled` и `backwardInput` сэмпл проигрывается
назад, как в Morphia.

Корень должен стоять в начале на опорной поверхности, а `state.groundY` —
содержать её мировую высоту. При другом риге хост может предоставить собственный
адаптер с `bones`, `rest`, `signs`, `reset()` и `apply(pose)`, а также
`groundAt` и `measureLowestPoint`. Риг должен иметь полный набор обеих ног и
равномерный мировой масштаб. Подробности происхождения и прав — в уведомлениях.

### Публичные API: движок, управление, scopes

- `fws-physio` — низкоуровневый `PhysioWorld` и совместимые прежние экспорты.
- `fws-physio/engine` — физический мир, функции механики,
  `createPhysioSession`, `createCharacterController` и именованные экспорты
  CineCam; импорт сам по себе не создаёт DOM-слушателей или рендерер.
- `fws-physio/cinecam` — общая игровая камера первого/третьего лица: `CineCam`,
  `CineCamRig`, ввод мыши и настройки. Physio Studio и Morphia используют одну
  реализацию; адаптеры якорей тела, препятствий и вида редактора остаются в
  каждой студии. Rephlexia в этой поставке сохраняет свою локальную камеру.
  Пример и контракт хоста — `src/app/engine/cinecam/README.md`.
- `fws-physio/engine` — `PhysicsBridge`, лёгкий контроллер,
  `bindCharacterInput` и `createMotionControllerClass`. Последняя фабрика
  принимает от хоста Three.js, риг и анимационные адаптеры; Physio не импортирует
  Animio или другой пакет анимаций напрямую.
- `fws-physio/engine` — data-only tuning контракт `GAIT` / `FOOTING`.
  Его могут читать механика и анимация, не импортируя друг друга. Старый путь
  `fws-physio/locomotion/config/gait-config.js` сохранён как совместимый экспорт.
- `fws-physio/animation` — семь наборов сэмплов Morphia и их проигрыватель,
  ретаргетинг, IK, `MocapLocomotionAnimator` и `MapPoseRig`. Этот модуль
  импортируется только при необходимости и использует Three.js хоста.
- `fws-physio/studio` — `createScopeExchange` и `createDisplayState` для
  независимых областей студии. Это отдельная граница, не визуальная оболочка.

Пример сессии и scopes (хост вызывает `step` в своём цикле):

```js
import { createPhysioSession } from 'fws-physio/engine';
import { createDisplayState, createScopeExchange } from 'fws-physio/studio';

const session = createPhysioSession();
const display = createDisplayState();
const scopes = createScopeExchange({ session, display });
const simulation = scopes.channel('simulation');
const unsubscribe = simulation.subscribe(state => console.log(state));
simulation.setGravity(-5);
scopes.channel('control').pressKey('KeyW');
for (let i = 0; i < 60; i++) session.step(1 / 60);
scopes.channel('control').releaseKey('KeyW');
console.log(session.snapshot().actor.position);

unsubscribe();
scopes.dispose();  // только подписки обменника
display.dispose(); // источниками владеет хост
session.dispose(); // тела, ограничения, контроллер
```

Каналы `simulation`, `selection`, `control` и `display` отдают неизменяемые
снимки и допускают только явно разрешённые команды. Экземпляры изолированы;
закрытие обменника не уничтожает переданные хостом сессию и состояние вида.
Состояние и объекты Cannon можно получить через engine API, но scopes не
получают ссылок на изменяемые тела. Вызовы после `dispose()` не поддерживаются.

`bindCharacterInput({engine, root, target, isEnabled})` возвращает объект с
`dispose()` и не создаёт слушателей при импорте. Хост должен обеспечить
`pressKey`, `releaseKey`, `clearKeys` и `jump`; если используются C/X — также
`toggleCrouch` и `toggleProne`. Освобождайте подписку при демонтаже.

### Минимальный работающий пример

```js
import { PhysioWorld } from 'fws-physio';

const sim = new PhysioWorld(); // мир, гравитация [0, -9.81, 0] и пол y=0
const ball = sim.createProp({
  type: 'sphere', positionM: [0, 2, 0], radiusM: 0.2, mass: 2,
});
const crate = sim.createProp({
  type: 'box', positionM: [0, 0.2, 0],
  halfExtentsM: [0.25, 0.2, 0.25], mass: 4,
});

// В приложении вызывайте один раз за кадр с прошедшим временем в секундах.
for (let i = 0; i < 120; i++) sim.step(1 / 60);
console.log(ball.body.position.y, crate.body.position.y); // мяч упал на ящик

// Рисование: после каждого step копируйте position и quaternion каждого
// ball.body / crate.body в соответствующий объект своего рендерера.
sim.dispose(); // удаляет тела, ограничения и собственный пол
```

Координаты и размеры предметов — **метры**, время — секунды, масса — кг,
гравитация — м/с². Поддерживаются `sphere`, `box` и `pendulumBag`; для груши
задайте `positionM`, `anchorM`, `radiusM`, `heightM` и `mass`. Можно задать
`velocityM`, демпфирование, `buoyant` и `boundsM`; формат см. в
`morphia-studio/src/plugins/worlds/gym/world.js` или тестах. `resetProp(p)`
возвращает предмет в исходную позицию, `removeProp(p)` удаляет только предмет,
созданный этим экземпляром, а `clearProps()` — все его предметы.

`step(dt)` ограничивает один кадр `maxFrame` (по умолчанию 1/15 с) и разбивает
его на подшаги не более `maxStep` (1/120 с). Лишнее время длинного кадра не
догоняется. Выбирайте свою стратегию игрового времени и не вызывайте ещё один
`world.step()` параллельно. Метод `setGravity([x, y, z])` явно изменяет
гравитацию и будит предметы.

### Карта и взаимодействие

```js
sim.setEnvironment({
  boxes: [{ position: [2, 0.5, 0], halfExtents: [0.5, 0.5, 0.5] }],
  ramps: [{ axis: 'x', minXM: -2, maxXM: 0, minZM: -1, maxZM: 1,
            hStartM: 0.6, hEndM: 0 }],
  cylinders: [{ xM: 3, zM: 0, radiusM: 0.4, heightM: 1.2 }],
});
sim.addActor('player', { position: [-1, 0, 0], radius: 0.28, height: 1.7 });
sim.moveActor('player', [-0.5, 0, 0]); // точка под ногами, до sim.step(dt)
sim.impulse(ball, [2, 1, 0]);
const grab = sim.grab(crate, [0, 0.2, 0]); // мировая точка захвата
if (grab) {
  sim.moveGrab(grab, [0.5, 1, 0]);
  sim.step(1 / 60);
  sim.releaseGrab(grab, [2, 1, 0]); // скорость броска, не более 12 м/с
}
```

Пример предполагает, что `sim`, `ball` и `crate` созданы как выше и ещё не
удалены. `strike(origin, direction, reach, impulse)` принимает объекты `{x,y,z}`.
`addActor` создаёт кинематическое приближение тела, `moveActor` задаёт цель;
телепортация на расстояние более 1,25 м не проводит тело через всю сцену. Такой
актор толкает предметы, **но не является рэгдоллом**: обратная реакция на
контроллер персонажа и столкновение самого актора со стенами реализуются
хостом. Кинематические тела акторов не засыпают; поэтому после долгой паузы
ходьба вновь будит и толкает спящие предметы. Неподвижный актор не держит их
постоянно бодрствующими. Захват управляется хостом — Physio не перехватывает
мышь самостоятельно.

`setEnvironment` заменяет принадлежащие этому экземпляру статические тела.
Поля `boxes.position` и `boxes.halfExtents` передаются в единицах сцены и
переводятся в метры через `unitsPerMeter` и `origin` (по умолчанию 1 и ноль).
Параметры `ramps`, `cylinders`, `pools` и `heightfield.heightAtMeters(x,z)`
уже заданы в метрах. Вода и рельеф используют упрощённые правила из Rephlexia,
а не гидродинамический или точный mesh-решатель. Низкие проходимые коробки по
умолчанию сталкиваются с предметами, но не с группой рэгдолла, поскольку хост
Rephlexia отдельно рассчитывает его опору. `walkableRagdoll: false` включает
столкновение с рэгдоллом и для таких коробок; рампы используют маску предметов.

`GROUPS` совместимы с Rephlexia: `GROUND=1`, `RAGDOLL=ACTOR=2`, `PROP=4`.
Перед добавлением собственных тел задайте совместимые фильтры Cannon. Параметры
`floor`, `floorY`, `gravity`, `iterations`, `tolerance`, `maxStep` и `maxFrame`
можно передать в конструктор.

### В существующем мире Cannon

```js
import { PhysioWorld, applyEnvironmentEffects, CANNON } from 'fws-physio';

// Для уже существующего hostWorld передайте ту же реализацию Cannon и,
// при необходимости, материал хоста. Существующие тела принадлежат хосту.
const physics = new PhysioWorld({ world: hostWorld, cannon: CANNON });
physics.setEnvironment({ boxes: mapBoxes, pools: waterPools });
physics.createProp({ type: 'sphere', positionM: [0, 2, 0] });

function hostSubstep(dt) {
  applyEnvironmentEffects({
    world: hostWorld, props: physics.props, pools: physics.pools,
    heightfield: physics.heightfield, dt,
    // По желанию: strikers: [тела конечностей], waterBodies: [тела рэгдолла]
  });
  hostWorld.step(dt); // только хозяин мира решает, когда и как шагать
}
// При выгрузке карты:
physics.dispose(); // не удаляет тела хозяина мира
```

Здесь `hostWorld`, `mapBoxes` и `waterPools` создаёт приложение. Заимствованный
мир не получает новый пол, гравитацию, материалы контакта или таймстеп
автоматически. Хост должен предусмотреть собственный пол и контакты, а также
вызывать эффекты до каждого подшага. `physics.step()` для такого мира запрещён;
явный вызов `setGravity` при этом всё же меняет гравитацию общего мира.
Созданные Physio объекты можно удалить, не затрагивая чужие тела. Rephlexia
использует именно этот вариант; её рэгдолл и взаимодействие с персонажем
остаются в Rephlexia.

### Проверки

`npm test` проверяет падение и контакты, статическую геометрию, качание груши,
воду и рельеф, акторов и спящие предметы, телепортацию и захват, очистку
заимствованного мира, сессии, scopes и управление. `npm run test:browser`
проверяет настоящий `viewport3d`, клавиатуру и RAF, выбор и перетаскивание,
панели, компактную компоновку и жизненный цикл.

В Morphia есть дополнительные браузерные тесты персонажа, NPC, захвата и
Spring-IK. Локальная проверка Morphia использовала локальную копию Physio и
подменяла подготовку гардероба при старте; она не подтверждает Git-установку
Physio или все варианты моделей. Это базовая физика предметов, а не
универсальный сетевой/детерминированный движок и не полная физика рэгдолла.

### Статус 3D-просмотра

Режим, состояние симуляции, выбранный объект и подсказки показаны в общей
строке viewport3d framework-preparatorio. При выборе физического объекта XYZ
соответствует его текущим мировым координатам; без выбора показано `—`.
Сброс вида находится в панели viewport. Прицел, сенсорные кнопки и выход из
игрового просмотра остаются доступными как функциональные элементы.

Для сборки из Git требуется опубликованный framework-preparatorio с API строки
состояния. Lockfile помечен `x-pending-publication`: после публикации обновите
его через `npm install --package-lock-only --legacy-peer-deps`, затем установите
зависимости. Автономный HTML включает проверенную локальную сборку.

#### Панели «Объект» и «Структура»

В `fws-physio/studio` находятся шаблон и контроллер выбора объекта
`createPhysioObjectTemplate` / `mountPhysioObjectSelector`, а также
`collectObjectStructure` и `renderObjectStructure`. Хост передаёт источник
объектов и владеет выбором, импортом и жизненным циклом сцены; узлы дерева
могут расширяться собственными действиями и группами. Animio добавляет класс,
стиль и Spring-IK; Morphia использует эти реализации через `fws-animio/studio`.
В каталоге `api` находятся только `engine.js` и `studio.js`. Старые пакетные
подпути `control`, `contracts/locomotion` и `scopes` остаются алиасами.


#### Управляемый объект и предметы сцены

«Объект» выбирает модель игрока: капсульного персонажа, куб или сферу.
Для встроенных моделей Physio формирует 3D-превью; физический контроллер и
создание превью экспортируются через `fws-physio/engine` и `fws-physio/studio`
соответственно, а Animio добавляет свои позы и классы. Список предметов физической
сцены и их выделение для настройки остаются независимыми от управляемой модели.
Кнопка «Объект» в отображении скрывает или показывает текущую модель игрока.

##### Цвета управляемых PROP и миниатюр
`makePropVisual(type, radius, {colors})` принимает палитру хоста `{box, sphere}`; без неё сохраняется совместимая палитра `PROP_COLORS`. Physio передаёт `PHYSIO_PROP_COLORS` и в меш, и в `makePhysioObjectPortraits({…, propColors})`, чтобы изображение селектора соответствовало цвету модели. Animio и Morphia задают собственные цвета; материалы и палитра одного хоста не изменяют другие студии.

### Подключение как модуль

Паспорт модуля `physio` для `framework-preparatorio` ≥ 1.4 — `fws-physio/module`; состав и устройство ядра: `docs/CORE.md` каркаса. Не зависит от других модулей. Компонент `physio.session` создаётся из параметра `physio.gravity`.

## Appendix: src/app/engine/cinecam/README.md

### CineCam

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

#### Быстрый старт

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

#### Первое лицо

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

#### Настройки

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

##### Параметры по секциям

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

##### Ввод и состояние

`cineCam.state` — публичное состояние камеры: `yawRad`, `pitchRad`, `distanceM`, `firstPerson`, `pointerLocked`. Его можно читать/менять из любого игрового контроллера. Методы `setFirstPerson()` и `toggleFirstPerson()` переключают режим; `requestPointerLock()` и `exitPointerLock()` управляют захватом указателя.

Если передан `canvas`, модуль подключает обработчики мыши, колеса и
`pointerlockchange`. Без захвата курсора вращение доступно перетаскиванием,
начатым на canvas. `isEnabled` и `isMenuOpen` позволяют приостанавливать ввод;
сенсорный ввод предоставляется адаптером хоста. `setConfig(config)` обновляет
конфигурацию рига и чувствительность ввода. Хост управляет запросом и
освобождением pointer lock; перед удалением активной камеры вызовите
`exitPointerLock()`, затем `dispose()`. Для безголового сервера/ручного ввода
передайте `canvas: null` или создайте `CineCamInputController` отдельно.

#### Экспортируемый API

- `CineCam` — готовая библиотека: состояние, ввод, rig, режим первого лица, применение позы/FOV.
- `CineCamRig` — чистый численный риг без DOM и Three.js.
- `CineCamInputController` — независимый обработчик мыши/pointer lock/зума.
- `DEFAULT_CINECAM_CONFIG`, `resolveCineCamConfig` — настройки и создание пользовательской конфигурации.
- `buildCineCamFirstPersonPose`, `applyCineCamPose`, `updateCineCamFov` — отдельные функции для собственного интеграционного слоя.
