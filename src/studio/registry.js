import {PHYSIO_STRUCTURE_PANEL,PHYSIO_STRUCTURE_ICON_PATH} from '../../api/studio.js';
import {VIEWPORT3D_STATUS_TEMPLATE} from 'framework-preparatorio/scopes/viewport3d';
import {createScopeRegistry,createViewport3DScope,VIEWPORT3D_HEADER_TEMPLATE,VIEWPORT3D_TOOLS_TEMPLATE} from 'framework-preparatorio';

const svg=(paths)=>`<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
export const icons=Object.freeze({
  grid:svg('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'),
  person:svg('<circle cx="12" cy="4.4" r="2.4"/><path d="M12 7v8m-5.5-4 5.5-3 5.5 3M12 15l-4 6m4-6 4 6"/>'),
  floor:svg('<path d="M3 15l9-5 9 5-9 5zM3 15v-2l9-5 9 5v2M8 12l9 5M16 10l-9 5"/>'),
  collider:svg('<rect x="6" y="2" width="12" height="20" rx="6" stroke-dasharray="2 2"/><path d="M12 5v14M9 12h6"/>'),
  ball:svg('<circle cx="12" cy="12" r="8.5"/><path d="M4 12h16M12 3.5c3.5 3.1 3.5 13.9 0 17M12 3.5c-3.5 3.1-3.5 13.9 0 17"/>'),
  box:svg('<path d="M12 3 3.8 7.5v9L12 21l8.2-4.5v-9zM3.8 7.5 12 12l8.2-4.5M12 12v9"/>'),
  bag:svg('<path d="M12 2v3m-3 0h6m-7 2h8c1.5 0 2.5 1.5 2.5 3v7c0 2.6-2.5 4-6.5 4s-6.5-1.4-6.5-4v-7c0-1.5 1-3 2.5-3zM7 12h10"/>'),
  sliders:svg('<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2" fill="currentColor"/><circle cx="16" cy="12" r="2" fill="currentColor"/><circle cx="10" cy="18" r="2" fill="currentColor"/>'),
  motion:svg('<circle cx="12" cy="4" r="2"/><path d="m8 9 3-2 3 2 3 1m-6-2-1 5 4 2 1 5m-5-7-3 3-2 1"/>'),
  hand:svg('<path d="M8 12.5V5.7a1.7 1.7 0 1 1 3.4 0V11m0-.7a1.55 1.55 0 0 1 3.1 0v.9a1.5 1.5 0 0 1 3 0v1a1.45 1.45 0 0 1 2.9.2v2.5c0 3.1-2.2 5.1-5.3 5.1h-2.2c-2 0-3.3-.8-4.5-2.2l-2.7-3a1.5 1.5 0 0 1 2.3-1.9l1.1 1.2"/>'),
  reset:svg('<path d="M4 5v4h4M4.5 9a7 7 0 1 1 1.1 7"/>'),
  play:svg('<path d="M8 4.5 19 12 8 19.5z"/>'),
  pause:svg('<path d="M8 5v14M16 5v14"/>'),
});

const viewportTemplate=`<section class="v3d-scope physio-viewport" data-viewport3d-scope aria-label="3D Просмотр">
  ${VIEWPORT3D_HEADER_TEMPLATE}
  <div class="v3d-stage physio-stage" data-v3d-stage>
    <div class="v3d-container" data-viewport3d-container></div>${VIEWPORT3D_TOOLS_TEMPLATE}
    <button type="button" class="preview-exit" data-preview-exit hidden><kbd>Esc</kbd><span>Вернуться в редактор</span></button>
    <div class="b-play-reticle" id="playReticle" data-preview-reticle hidden aria-hidden="true"></div>
    <div class="preview-touch" data-preview-touch hidden aria-label="Сенсорное управление">
      <div class="preview-touch-movement" role="group" aria-label="Движение персонажа">
        <span></span><button type="button" data-move="up" aria-label="Вперёд">▲</button><span></span>
        <button type="button" data-move="left" aria-label="Влево">◀</button><button type="button" data-move="down" aria-label="Назад">▼</button><button type="button" data-move="right" aria-label="Вправо">▶</button>
      </div>
      <div class="preview-touch-actions" role="group" aria-label="Действия персонажа">
        <button type="button" data-move="ShiftLeft" aria-label="Бег">БЕГ</button>
        <button type="button" data-preview-action="camera" aria-label="Переключить вид камеры">ВИД</button>
        <button type="button" data-preview-action="crouch" aria-label="Присесть" aria-pressed="false">ПРИСЕСТЬ</button>
        <button type="button" data-preview-action="prone" aria-label="Лечь" aria-pressed="false">ЛЕЧЬ</button>
        <button type="button" data-preview-action="jump" class="touch-jump" aria-label="Прыжок">ПРЫЖОК</button>
      </div>
    </div>
    <div class="stage-error" data-stage-error hidden role="status">Не удалось запустить 3D-графику. Проверьте поддержку WebGL в браузере.</div>
  </div>
  ${VIEWPORT3D_STATUS_TEMPLATE}
</section>`;

const physicsTemplate=`<section class="section-workspace" data-physics-scope>
 <nav class="section-rail" aria-label="Разделы физики">
  <button type="button" class="rail-button active" data-section-filter="all" aria-label="Все разделы" aria-pressed="true" title="Все разделы">${icons.grid}</button><span class="rail-divider"></span>
  <button type="button" class="rail-button" data-section-filter="simulation" aria-label="Симуляция" aria-pressed="false" title="Симуляция">${icons.motion}</button>
  <button type="button" class="rail-button" data-section-filter="objects" aria-label="Объекты" aria-pressed="false" title="Объекты">${icons.box}</button>
  <button type="button" class="rail-button" data-section-filter="environment" aria-label="Среда" aria-pressed="false" title="Среда">${icons.sliders}</button>
 </nav>
 <div class="section-scroll">
  <div class="section-filter-bar"><span>РАЗДЕЛЫ</span><strong data-filter-label>Все разделы</strong></div>
  <section class="tool-section" data-section="simulation">
    <div class="eyebrow">СИМУЛЯЦИЯ / CANNON ES</div><div class="heading-row"><h2>Физическая сцена</h2><span class="pill" data-live-pill>В РАБОТЕ</span></div>
    <div class="simulation-card">
      <div class="sim-card-top"><div><div class="card-kicker"><span class="small-dot"></span> МИР / 01</div><h3>Всё в движении.</h3><p>Управляйте временем и наблюдайте взаимодействия в реальном времени.</p></div><div class="orbit-mark" aria-hidden="true"><span></span><i></i><b></b></div></div>
      <div class="sim-metrics"><div><strong data-world-count>03</strong><small>ОБЪЕКТА</small></div><div><strong data-gravity-short>9.81</strong><small>ГРАВИТАЦИЯ · М/С²</small></div><div><strong data-time-short>1.0×</strong><small>СКОРОСТЬ</small></div></div>
    </div>
    <div class="button-row simulation-actions">
      <button type="button" class="button button-primary" data-run aria-pressed="true">${icons.pause}<span>Пауза</span></button>
      <button type="button" class="button button-light" data-step disabled>Шаг</button>
      <button type="button" class="button button-light" data-reset>Сбросить</button>
    </div>
  </section>
  <section class="tool-section" data-section="objects">
    <div class="tool-heading"><div><div class="eyebrow">ОБЪЕКТЫ / 3D</div><h2>Объекты сцены</h2></div><span class="count-badge" data-objects-count>3</span></div>
    <p class="section-description">Выберите предмет в сцене или в списке.</p>
    <div class="object-list" data-object-list></div>
    <div class="add-label">ДОБАВИТЬ ОБЪЕКТ</div><div class="add-row">
      <button type="button" data-add="sphere">${icons.ball}<span>Сфера</span></button><button type="button" data-add="box">${icons.box}<span>Куб</span></button><button type="button" data-add="pendulumBag">${icons.bag}<span>Груша</span></button>
    </div>
    <div class="inspector" data-inspector><div class="inspector-head"><b data-selected-label>Объект не выбран</b><span data-selected-type>ВЫБОР</span></div>
      <p data-selected-empty>Выберите сферу, куб или грушу для настройки.</p>
      <div data-selected-settings hidden><label class="mass-row">Масса <span><input data-mass type="number" min="0.1" max="100" step="0.1" inputmode="decimal"> кг</span></label>
        <div class="button-row"><button type="button" class="button button-light" data-impulse>Применить импульс</button><button type="button" class="button button-light danger" data-remove>Удалить</button></div></div>
    </div>
  </section>
  <section class="tool-section" data-section="environment">
    <div class="eyebrow">СРЕДА / ПАРАМЕТРЫ</div><div class="heading-row"><h2>Параметры мира</h2><span class="pill">SI · МЕТРЫ</span></div>
    <label class="range-field"><span>Гравитация предметов <output data-gravity-value>9.81 м/с²</output></span><input type="range" min="-25" max="0" step="0.01" value="-9.81" data-gravity></label>
    <label class="range-field"><span>Скорость симуляции <output data-time-value>1.00×</output></span><input type="range" min="0.25" max="2" step="0.05" value="1" data-time></label>
    <p class="field-note">Гравитация ползунка действует на предметы. Персонаж использует профиль движения Physio.</p>
  </section>
 </div>
</section>`;

const hairTemplate=`<section class="section-workspace" data-hair-scope>
 <div class="section-scroll"><div class="section-filter-bar"><span>ВОЛОСЫ</span><strong>Evolvia</strong></div>
  <section class="tool-section"><div class="eyebrow">ПРИЧЁСКА / EVOLVIA</div><div class="heading-row"><h2>Волосы</h2><span class="pill" data-hair-status>ГОТОВО</span></div>
   <p class="section-description">Процедурные волосы на капсульном манекене. Физика пружин и гравитационные направляющие работают в реальном времени.</p>
   <label class="animation-select"><span>Причёска</span><select data-hair-preset aria-label="Причёска"></select></label>
   <label class="animation-select"><span>Цвет</span><select data-hair-palette aria-label="Цвет волос"></select></label>
   <label class="range-field"><span>Длина <output data-hair-length-value>100%</output></span><input type="range" min="0" max="1.5" step="0.02" value="1" data-hair-length></label>
   <label class="range-field"><span>Густота <output data-hair-density-value>100%</output></span><input type="range" min="0" max="1" step="0.02" value="1" data-hair-density></label>
   <label class="range-field"><span>Жёсткость <output data-hair-stiffness-value>50%</output></span><input type="range" min="0" max="1" step="0.02" value="0.5" data-hair-stiffness></label>
   <label class="range-field"><span>Свисание <output data-hair-gravity-value>85%</output></span><input type="range" min="0" max="1.2" step="0.02" value="0.85" data-hair-gravity></label>
   <label class="range-field"><span>Ветер <output data-hair-wind-value>0%</output></span><input type="range" min="0" max="1" step="0.05" value="0" data-hair-wind></label>
   <div class="button-row"><button type="button" class="button button-light" data-hair-toggle aria-pressed="true">Волосы: вкл</button>
   <button type="button" class="button button-light" data-hair-random>Случайно</button></div>
   <p class="field-note" data-hair-message>Волосы собираются в фоне; кэш хранится в IndexedDB.</p>
  </section>
 </div>
</section>`;

const controlTemplate=`<section class="section-workspace" data-control-scope>
 <div class="section-rail control-rail" aria-hidden="true"><span class="rail-button active">${icons.motion}</span></div>
 <div class="section-scroll control-scroll"><div class="section-filter-bar"><span>УПРАВЛЕНИЕ</span><strong>Персонаж</strong></div>
  <section class="tool-section"><div class="eyebrow">АКТОР / 01</div><div class="heading-row"><h2>Управление</h2><span class="pill" data-posture-pill>СТОИТ</span></div>
   <p class="section-description">Один контроллер Physio для движения и взаимодействия с миром.</p>
   <div class="control-card"><div class="control-card-heading"><span>${icons.person}</span><div><b>Капсульный манекен</b><small>Активное физическое тело</small></div><i class="small-dot"></i></div>
    <div class="actor-stats"><div><small>ПОЗИЦИЯ X / Z</small><b data-actor-position>0.00 / 0.00 м</b></div><div><small>СКОРОСТЬ</small><b data-actor-speed>0.00 м/с</b></div></div>
   </div>
   <div class="subhead"><b>Движение</b><small>W A S D / СТРЕЛКИ</small></div>
   <div class="movement-layout"><div class="dpad" aria-label="Кнопки движения"><span></span><button type="button" data-move="up" aria-label="Вперёд">W</button><span></span><button type="button" data-move="left" aria-label="Влево">A</button><button type="button" data-move="down" aria-label="Назад">S</button><button type="button" data-move="right" aria-label="Вправо">D</button></div>
    <div class="movement-help"><b>Зажмите для движения</b><span>Shift — бег<br>Пробел — прыжок</span><button type="button" class="mini-key" data-move="ShiftLeft">SHIFT</button></div></div>
   <div class="subhead"><b>Походка · CMU mocap</b><small>ИСТОЧНИК ДВИЖЕНИЯ</small></div>
   <label class="animation-select"><span>Походка при движении</span><select data-animation-gait aria-label="Походка при движении">
     <option value="auto">Автоматически по скорости</option><option value="walk">Шаг · CMU 08_01</option><option value="jog">Трусца · CMU 16_35</option><option value="run">Бег · CMU 09_01</option><option value="sprint">Спринт · CMU 16_46</option>
   </select></label>
   <p class="field-note">Выбор меняет анимацию, но не скорость физики. Прыжок — CMU; присед и ходьба в приседе — сэмплы FBX. Лёжа и ползание — процедурные.</p>
   <div class="subhead"><b>Положение</b><small>БЫСТРЫЕ ДЕЙСТВИЯ</small></div>
   <div class="posture-actions"><button type="button" class="button button-light" data-crouch aria-pressed="false">Присесть <kbd>C</kbd></button><button type="button" class="button button-light" data-prone aria-pressed="false">Лечь <kbd>X</kbd></button><button type="button" class="button button-light" data-jump>Прыжок</button></div>
   <button type="button" class="text-button" data-reset-actor>Вернуть персонажа в центр →</button>
   <p class="field-note">Кнопки панели действуют в редакторе. Для клавиатуры и игровой камеры нажмите «Запустить». В режиме «Просмотр» стрелки в 3D-окне управляют обзором.</p>
  </section>
 </div>
</section>`;

export function createPhysioRegistry() {
  const registry=createScopeRegistry();
  registry.register(createViewport3DScope({enabled:true,scope:{areaId:'viewport',label:'3D Просмотр',hint:'',hideable:false,
    iconPath:'M2.2 4.6 8 1.8l5.8 2.8v6.8L8 14.2l-5.8-2.8V4.6Z M2.2 4.6 8 7.4l5.8-2.8 M8 7.4v6.8',
    template:viewportTemplate}}));
  registry.register(Object.freeze({id:'physics',areaId:'physics',label:'Физика',hint:'Симуляция / объекты',selector:'[data-physics-scope]',hideable:true,
    iconPath:'M8 1.6a6.4 6.4 0 1 0 0 12.8A6.4 6.4 0 0 0 8 1.6z M8 4v4l2.5 1.5',template:physicsTemplate}));
  registry.register(Object.freeze({id:'control',areaId:'control',label:'Управление',hint:'Персонаж / движение',selector:'[data-control-scope]',hideable:true,
    iconPath:'M8 1.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z M8 5.5v4.2 M4 8l4-2 4 2 M8 9.7 5 14 M8 9.7 11 14',template:controlTemplate}));
  registry.register(Object.freeze({id:'hair',areaId:'hair',label:'Волосы',hint:'Evolvia / причёска',selector:'[data-hair-scope]',hideable:true,
    iconPath:'M12 2c-4 0-7 3-7 7 0 2 1 4 2 5l-1 6c0 1 1 2 2 2h8c1 0 2-1 2-2l-1-6c1-1 2-3 2-5 0-4-3-7-7-7z',template:hairTemplate}));
  registry.register(Object.freeze({id:'structure',areaId:'structure',label:'Структура',hint:'Структура объекта',selector:'.ai-structure',hideable:true,iconPath:PHYSIO_STRUCTURE_ICON_PATH,template:PHYSIO_STRUCTURE_PANEL}));
  return registry;
}

const tab=id=>({type:'tab-area',widgets:[id],currentIndex:0});
export const defaultLayouts=Object.freeze({
 wide:{type:'split-area',orientation:'horizontal',sizes:[.65,.35],children:[tab('viewport'),{type:'split-area',orientation:'vertical',sizes:[.38,.62],children:[{type:'tab-area',widgets:['structure'],currentIndex:0},{type:'tab-area',widgets:['physics','control'],currentIndex:0}]}]},
 medium:{type:'split-area',orientation:'horizontal',sizes:[.57,.43],children:[tab('viewport'),{type:'split-area',orientation:'vertical',sizes:[.42,.58],children:[{type:'tab-area',widgets:['structure'],currentIndex:0},{type:'tab-area',widgets:['physics','control'],currentIndex:0}]}]},
 compact:{type:'split-area',orientation:'vertical',sizes:[.48,.25,.27],children:[tab('viewport'),{type:'tab-area',widgets:['structure'],currentIndex:0},{type:'tab-area',widgets:['physics','control'],currentIndex:0}]},
});
export const layoutMode=width=>width<680?'compact':width<1020?'medium':'wide';
export const placements=Object.freeze({structure:{ref:'viewport',mode:'split-right'},physics:{ref:'structure',mode:'split-bottom'},control:{ref:'physics',mode:'tab-after'},hair:{ref:'control',mode:'tab-after'}});
