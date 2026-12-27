import {icons} from './registry.js';
import {attachRailKeyboardNav,createRailOverview,renderRail} from 'uix-preparatorio';

export function activatePhysics({node,exchange,studio}) {
  const simulation=exchange.channel('simulation');
  const abort=new AbortController(),{signal}=abort;
  const $=selector=>node.querySelector(selector);
  // Рейл разделов — актуальная система uix: renderRail рисует кнопки,
  // createRailOverview держит режим «обзор» (все разделы), клавиатуру и
  // восстановление фокуса даёт attachRailKeyboardNav/rerenderRail внутри.
  const rail=$('.physics-rail'),scroll=$('.section-scroll');
  const railItems=[
    {id:'simulation',label:'Симуляция',icon:icons.motion},
    {id:'environment',label:'Среда',icon:icons.sliders},
  ];
  function drawRail(){
    const {currentId,overview:all}=overview.state;
    renderRail(rail,railItems,{currentId,overview:all,title:$('[data-filter-label]'),overviewLabel:'Все разделы',
      isUserAction:overview.isUserAction,onSelect:(id,info)=>overview.select(id,info),scroll});
    // Subtitle панели следует за рейлом: в обзоре перечисляет разделы через
    // « / », при выборе — только выбранный.
    const hint=studio?.panels?.physics?.node.querySelector('.b-header-hint');
    if(hint)hint.textContent=all?railItems.map(item=>item.label).join(' / '):railItems.find(item=>item.id===currentId)?.label??'';
  }
  function applyFilter(){
    const {currentId,overview:all}=overview.state;
    for(const section of node.querySelectorAll('[data-section]'))section.hidden=!all&&section.dataset.section!==currentId;
  }
  const overview=createRailOverview({initialId:'simulation',onChange:()=>{applyFilter();drawRail();}});
  const detachRailKeys=attachRailKeyboardNav(rail,{overview});
  // Стартовое состояние — обзор («Все разделы»), как раньше: повторный
  // пользовательский выбор начального раздела включает обзор.
  overview.select('simulation',{active:true,userAction:true});
  $('[data-run]').addEventListener('click',()=>simulation.setRunning(!simulation.value.running),{signal});
  $('[data-step]').addEventListener('click',()=>simulation.stepOnce(),{signal});
  $('[data-reset]').addEventListener('click',()=>simulation.reset(),{signal});
  $('[data-gravity]').addEventListener('input',event=>simulation.setGravity(Number(event.target.value)),{signal});
  $('[data-time]').addEventListener('input',event=>simulation.setTimeScale(Number(event.target.value)),{signal});
  const offSim=simulation.subscribe(state=>{
    const running=state.running,run=$('[data-run]');run.setAttribute('aria-pressed',String(running));
    run.querySelector('span').textContent=running?'Пауза':'Запустить';
    run.querySelector('svg').outerHTML=running?icons.pause:icons.play;
    $('[data-step]').disabled=running;$('[data-live-pill]').textContent=running?'В РАБОТЕ':'ПАУЗА';
    $('[data-world-count]').textContent=String(state.count).padStart(2,'0');
    $('[data-gravity-short]').textContent=Math.abs(state.gravity).toFixed(2);$('[data-time-short]').textContent=`${state.timeScale.toFixed(1)}×`;
    const gravity=$('[data-gravity]'),time=$('[data-time]');if(document.activeElement!==gravity)gravity.value=String(state.gravity);if(document.activeElement!==time)time.value=String(state.timeScale);
    $('[data-gravity-value]').textContent=`${Math.abs(state.gravity).toFixed(2)} м/с²`;$('[data-time-value]').textContent=`${state.timeScale.toFixed(2)}×`;
  });
  return ()=>{abort.abort();detachRailKeys();offSim();};
}

export function activateObjects({node,exchange}) {
  const simulation=exchange.channel('simulation'),selection=exchange.channel('selection');
  const abort=new AbortController(),{signal}=abort;
  const $=selector=>node.querySelector(selector),list=$('[data-object-list]');
  // Рейл на renderRail: один раздел «Объекты сцены» без режима обзора.
  const objectsRail=$('.objects-rail');
  renderRail(objectsRail,[{id:'objects',label:'Объекты сцены',icon:icons.box}],{currentId:'objects',includeOverview:false});
  const detachObjectsRailKeys=attachRailKeyboardNav(objectsRail,{});
  let signature=null,lastSelection=null;
  for(const button of node.querySelectorAll('[data-add]'))button.addEventListener('click',()=>simulation.addProp(button.dataset.add),{signal});
  list.addEventListener('click',event=>{const button=event.target.closest('[data-prop-id]');if(button&&list.contains(button))selection.select(button.dataset.propId);},{signal});
  $('[data-impulse]').addEventListener('click',()=>selection.impulseSelected(),{signal});
  $('[data-remove]').addEventListener('click',()=>selection.removeSelected(),{signal});
  $('[data-mass]').addEventListener('change',event=>{
    const value=Number(event.target.value);
    if(Number.isFinite(value)&&value>=.1&&value<=100)selection.setSelectedMass(value);
    else event.target.value=String(selection.value.selected?.mass??'');
  },{signal});
  const offSelection=selection.subscribe(state=>{
    $('[data-objects-count]').textContent=String(state.props.length);
    const next=state.props.map(x=>`${x.id}:${x.type}`).join('|');
    if(next!==signature){
      signature=next;list.replaceChildren();
      // Every entity — capsule included — is a row of this one list.
      for(const prop of state.props){
        const button=document.createElement('button');button.type='button';button.className='object-row';button.dataset.propId=prop.id;
        const icon=document.createElement('span');icon.className='object-icon';icon.innerHTML=prop.type==='sphere'?icons.ball:prop.type==='box'?icons.box:prop.type==='character'?icons.person:prop.type==='lampPost'?icons.lamp:icons.bag;
        const text=document.createElement('span');text.className='object-text';const title=document.createElement('b');title.textContent=prop.label;
        const description=document.createElement('small');description.textContent=prop.kind==='static'?'Статическое тело':prop.type==='pendulumBag'?'Подвесное тело':'Динамическое тело';text.append(title,description);
        const mass=document.createElement('span');mass.className='object-mass';mass.dataset.objectMass='';
        button.append(icon,text,mass);list.append(button);
      }
      if(!state.props.length){const empty=document.createElement('p');empty.className='empty-list';empty.textContent='В сцене пока нет предметов.';list.append(empty);}
    }
    for(const prop of state.props){const button=[...list.querySelectorAll('[data-prop-id]')].find(x=>x.dataset.propId===prop.id);if(!button)continue;
      const active=prop.id===state.selectedId||prop.id===state.controlledId;button.classList.toggle('selected',active);button.setAttribute('aria-pressed',String(active));button.querySelector('[data-object-mass]').textContent=`${prop.mass.toFixed(1)} кг`;}
    const selected=state.selected;$('[data-selected-label]').textContent=selected?selected.label:'Объект не выбран';
    $('[data-selected-type]').textContent=selected?'ВЫБРАН':'ВЫБОР';$('[data-selected-empty]').hidden=!!selected;$('[data-selected-settings]').hidden=!selected;
    const mass=$('[data-mass]');if(selected&&(document.activeElement!==mass||lastSelection!==state.selectedId))mass.value=String(selected.mass);lastSelection=state.selectedId;
    const isStatic=selected?.kind==='static';mass.disabled=isStatic;$('[data-impulse]').disabled=isStatic;
  });
  return ()=>{abort.abort();detachObjectsRailKeys();offSelection();};
}

export function activateControl({node,exchange,session}) {
  const control=exchange.channel('control'),simulation=exchange.channel('simulation'),display=exchange.channel('display');
  const abort=new AbortController(),{signal}=abort;
  const $=s=>node.querySelector(s);
  // Рейл на renderRail: один раздел «Управление» без режима обзора.
  const controlRail=$('.control-rail');
  renderRail(controlRail,[{id:'control',label:'Управление',icon:icons.motion}],{currentId:'control',includeOverview:false});
  const detachControlRailKeys=attachRailKeyboardNav(controlRail,{});
  $('[data-animation-gait]').addEventListener('change',event=>display.setAnimationGait(event.currentTarget.value),{signal});
  const offDisplay=display.subscribe(state=>{$('[data-animation-gait]').value=state.animationGait;});
  $('[data-crouch]').addEventListener('click',event=>{control.toggleCrouch();if(event.detail>0)event.currentTarget.blur();},{signal});
  $('[data-prone]').addEventListener('click',event=>{control.toggleProne();if(event.detail>0)event.currentTarget.blur();},{signal});
  $('[data-jump]').addEventListener('click',event=>{control.jump();if(event.detail>0)event.currentTarget.blur();},{signal});
  $('[data-reset-actor]').addEventListener('click',()=>control.resetActor(),{signal});
  const offControl=control.subscribe(state=>{
    const status=state.prone?'ЛЁЖА':state.crouching?'ПРИСЕД':!state.grounded?'В ПОЛЁТЕ':state.speed>.08?'ДВИЖЕНИЕ':'СТОИТ';
    $('[data-posture-pill]').textContent=status;$('[data-actor-position]').textContent=`${state.position[0].toFixed(2)} / ${state.position[2].toFixed(2)} м`;
    $('[data-actor-speed]').textContent=`${state.speed.toFixed(2)} м/с`;
    for(const [selector,active] of [['[data-crouch]',state.crouching],['[data-prone]',state.prone]]){const b=$(selector);b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));}
  });
  const syncEnabled=()=>{const snap=session.snapshot(),running=simulation.value.running,kind=snap.controlledKind,isProp=kind==='sphere'||kind==='box';for(const button of node.querySelectorAll('[data-move],[data-jump]'))button.disabled=!running;for(const button of node.querySelectorAll('[data-crouch],[data-prone]'))button.disabled=!running||isProp;node.querySelector('[data-animation-gait]').disabled=isProp;const title=node.querySelector('.control-card-heading b');if(title)title.textContent=kind==='character'?(snap.props.find(p=>p.id===snap.controlledId)?.label??'Персонаж'):isProp?(kind==='box'?'Куб':'Сфера'):'Капсульный манекен';};
  const offSim=simulation.subscribe(syncEnabled),offPlayer=session.subscribe(syncEnabled);
  return ()=>{abort.abort();detachControlRailKeys();offControl();offSim();offPlayer();offDisplay();};
}
