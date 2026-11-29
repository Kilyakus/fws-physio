# fws-physio

Независимый физический движок на `cannon-es` с управлением персонажем и
браузерной студией. Движок даёт мир с телами (шар, куб, подвесная груша),
захват и удар по телам, карту из боксов, пандусов, цилиндров и бассейнов,
контроллер персонажа (шаг, бег, присед, лёжа, прыжок), игровую камеру CineCam
и слой mocap-анимации на Three.js. Студия показывает всё это в 3D и позволяет
настраивать сцену.

## Требования

- Node.js >= 20.19, ES-модули.
- `cannon-es` 0.20.0 ставится как зависимость.
- `three` >= 0.180 и < 0.190: peer, необязательный; нужен для `/animation` и студии.
- Студия и тест модуля используют `framework-preparatorio`, `uix-preparatorio`
  и `character-mannequin` (devDependencies репозитория).

## Установка и запуск

```bash
npm install git+https://github.com/Kilyakus/fws-physio.git
npm test          # юнит-тесты (node:test)
npm run dev       # студия: http://localhost:5177 (в репозитории)
```

## Пример

```js
import { createPhysioSession } from "fws-physio/engine";

const session = createPhysioSession({ gravity: -9.81 });
session.subscribe((state) => console.log(state.actor.position));

session.pressKey("KeyW");                     // идти вперёд
for (let i = 0; i < 60; i++) session.step(1 / 60);

session.addProp("sphere");                    // новый шар, он выбран
session.impulseSelected([2.5, 1.8, 0]);       // толчок выбранному телу
session.dispose();
```

## Точки входа

| Импорт | Содержимое |
| --- | --- |
| `fws-physio` | `PhysioWorld`, `GROUPS`, `strikeProps`, `applyEnvironmentEffects`, `CANNON` |
| `fws-physio/engine` (`/control`, `/contracts/locomotion`) | мир, механика движения, сессия, контроллеры, CineCam |
| `fws-physio/cinecam` | игровая камера `CineCam`, `CineCamRig`, ввод, конфигурация |
| `fws-physio/animation` | mocap-клипы, `MocapPlayer`, `MocapLocomotionAnimator`, риг костей (нужен `three`) |
| `fws-physio/studio` (`/scopes`) | обмен между областями студии, выбор объекта, структура, группы костей |
| `fws-physio/locomotion/*` | файлы механики из `src/app/engine/movement/mechanics/` |
| `fws-physio/module` | паспорт модуля для приложений на `framework-preparatorio` |
| `fws-physio/studio/objects.css` | стили селектора объекта |

## Документация

- [docs/INSTRUCTION.md](docs/INSTRUCTION.md) — использование, настройка, расширение, справочник API.
- [docs/ARC-INSTRUCTION.md](docs/ARC-INSTRUCTION.md) — структура проекта.

## Лицензия

Проприетарная, © 2026 Kilyakus, см. [LICENSE](LICENSE). Сторонние компоненты:
[THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).
