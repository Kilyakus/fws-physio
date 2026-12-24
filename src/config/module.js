/**
 * Паспорт модуля Physio для приложений на `framework-preparatorio` (≥ 1.4).
 *
 * Паспорт — данные: тяжёлое (Cannon, Three.js) подключается лениво.
 * Приложение включает модуль в `config/modules.js`:
 *
 *   modules: { physio: () => import('fws-physio/module') }
 *
 * Модуль самодостаточен и не зависит от других игровых модулей.
 *
 * Компоненты:
 *   physio.engine   публичный API движка (`fws-physio/engine`)
 *   physio.studio   публичный API интерфейса (`fws-physio/studio`)
 *   physio.cinecam  общая игровая камера (`fws-physio/cinecam`)
 *   physio.session  `createPhysioSession` с параметрами приложения; освобождается
 *                   вместе с приложением (тела, ограничения, контроллер)
 *
 * Параметры (`params.physio.*`):
 *   gravity  ускорение свободного падения по Y, от -40 до 0 (по умолчанию -9.81)
 */
export default Object.freeze({
  id: 'physio',
  version: '0.4.0',
  title: 'Physio — физический движок, управление персонажами и студия',
  framework: '>=1.4.0',
  requires: Object.freeze({}),
  params: Object.freeze({ gravity: -9.81 }),
  components: Object.freeze({
    'physio.engine': () => import('../../api/engine.js'),
    'physio.studio': () => import('../../api/studio.js'),
    'physio.cinecam': () => import('../app/engine/cinecam/index.js'),
    'physio.kinetica': () => import('../app/engine/kinetica/index.js'),
    'physio.session': {
      inject: {},
      async factory(_deps, container) {
        const { createPhysioSession } = await container.get('physio.engine');
        return createPhysioSession({ gravity: container.get('params').get('physio.gravity') });
      },
    },
  }),
});
