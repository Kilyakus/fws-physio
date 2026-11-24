import {icons} from './registry.js';
import * as evolviaHair from 'fws-evolvia/engine';

/** Scopes touch only their own root and the explicitly provided channels. */
export function activateDisplay({node,exchange,licenseNotices}) {
  const display=exchange.channel('display'),simulation=exchange.channel('simulation');
  const abort=new AbortController(),{signal}=abort;
  let dialog=null;
  node.querySelector('[data-show-licenses]').addEventListener('click',()=>{
    if(dialog){dialog.showModal();return;}
    dialog=document.createElement('dialog');dialog.className='license-dialog';
    const head=document.createElement('div');head.className='license-dialog-head';
    const title=document.createElement('strong');title.textContent='Лицензии и ограничения';
    const close=document.createElement('button');close.type='button';close.textContent='Закрыть';close.addEventListener('click',()=>dialog.close(),{signal});
    head.append(title,close);const pre=document.createElement('pre');pre.textContent=licenseNotices;dialog.append(head,pre);document.body.append(dialog);dialog.showModal();
  },{signal});
  const buttons=[...node.querySelectorAll('[data-display]')];
  for(const button of buttons)button.addEventListener('click',()=>{
    const state=display.value;
    if(button.dataset.display==='grid')display.setGridVisible(!state.gridVisible);
    if(button.dataset.display==='collider')display.setColliderVisible(!state.colliderVisible);
    if(button.dataset.display==='character')display.setCharacterVisible(!state.characterVisible);
  },{signal});
  const offDisplay=display.subscribe(state=>{
    const active={grid:state.gridVisible,collider:state.colliderVisible,character:state.characterVisible};
    for(const button of buttons){const pressed=active[button.dataset.display];button.classList.toggle('active',pressed);button.setAttribute('aria-pressed',String(pressed));}
  });
  const offSim=simulation.subscribe(state=>{node.querySelector('[data-display-status]').textContent=state.running?'АКТИВЕН':'ПАУЗА';});
  return ()=>{abort.abort();offDisplay();offSim();dialog?.remove();dialog=null;};
}

export function activatePhysics({node,exchange}) {
  const simulation=exchange.channel('simulation'),selection=exchange.channel('selection');
  const abort=new AbortController(),{signal}=abort;
  const $=selector=>node.querySelector(selector),list=$('[data-object-list]');
  let signature='',lastSelection=null;
  const labelFor={all:'Все разделы',simulation:'Симуляция',objects:'Объекты',environment:'Среда'};
  let filter='all';
  function setFilter(value){
    filter=value;for(const button of node.querySelectorAll('[data-section-filter]')){
      const active=button.dataset.sectionFilter===value;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));
    }
    for(const section of node.querySelectorAll('[data-section]'))section.hidden=value!=='all'&&section.dataset.section!==value;
    $('[data-filter-label]').textContent=labelFor[value];node.querySelector('.section-scroll').scrollTop=0;
  }
  for(const button of node.querySelectorAll('[data-section-filter]'))button.addEventListener('click',()=>{
    const id=button.dataset.sectionFilter;setFilter(filter===id&&id!=='all'?'all':id);
  },{signal});
  $('[data-run]').addEventListener('click',()=>simulation.setRunning(!simulation.value.running),{signal});
  $('[data-step]').addEventListener('click',()=>simulation.stepOnce(),{signal});
  $('[data-reset]').addEventListener('click',()=>simulation.reset(),{signal});
  for(const button of node.querySelectorAll('[data-add]'))button.addEventListener('click',()=>simulation.addProp(button.dataset.add),{signal});
  $('[data-gravity]').addEventListener('input',event=>simulation.setGravity(Number(event.target.value)),{signal});
  $('[data-time]').addEventListener('input',event=>simulation.setTimeScale(Number(event.target.value)),{signal});
  list.addEventListener('click',event=>{const button=event.target.closest('[data-prop-id]');if(button&&list.contains(button))selection.select(button.dataset.propId);},{signal});
  $('[data-impulse]').addEventListener('click',()=>selection.impulseSelected(),{signal});
  $('[data-remove]').addEventListener('click',()=>selection.removeSelected(),{signal});
  $('[data-mass]').addEventListener('change',event=>{
    const value=Number(event.target.value);
    if(Number.isFinite(value)&&value>=.1&&value<=100)selection.setSelectedMass(value);
    else event.target.value=String(selection.value.selected?.mass??'');
  },{signal});
  const offSim=simulation.subscribe(state=>{
    const running=state.running,run=$('[data-run]');run.setAttribute('aria-pressed',String(running));
    run.querySelector('span').textContent=running?'Пауза':'Запустить';
    run.querySelector('svg').outerHTML=running?icons.pause:icons.play;
    $('[data-step]').disabled=running;$('[data-live-pill]').textContent=running?'В РАБОТЕ':'ПАУЗА';
    $('[data-world-count]').textContent=String(state.count).padStart(2,'0');$('[data-objects-count]').textContent=String(state.count);
    $('[data-gravity-short]').textContent=Math.abs(state.gravity).toFixed(2);$('[data-time-short]').textContent=`${state.timeScale.toFixed(1)}×`;
    const gravity=$('[data-gravity]'),time=$('[data-time]');if(document.activeElement!==gravity)gravity.value=String(state.gravity);if(document.activeElement!==time)time.value=String(state.timeScale);
    $('[data-gravity-value]').textContent=`${Math.abs(state.gravity).toFixed(2)} м/с²`;$('[data-time-value]').textContent=`${state.timeScale.toFixed(2)}×`;
  });
  const offSelection=selection.subscribe(state=>{
    const next=state.props.map(x=>`${x.id}:${x.type}`).join('|');
    if(next!==signature){
      signature=next;list.replaceChildren();
      for(const prop of state.props){
        const button=document.createElement('button');button.type='button';button.className='object-row';button.dataset.propId=prop.id;
        const icon=document.createElement('span');icon.className='object-icon';icon.innerHTML=prop.type==='sphere'?icons.ball:prop.type==='box'?icons.box:icons.bag;
        const text=document.createElement('span');text.className='object-text';const title=document.createElement('b');title.textContent=prop.label;
        const description=document.createElement('small');description.textContent=prop.type==='pendulumBag'?'Подвесное тело':'Динамическое тело';text.append(title,description);
        const mass=document.createElement('span');mass.className='object-mass';mass.dataset.objectMass='';
        button.append(icon,text,mass);list.append(button);
      }
      if(!state.props.length){const empty=document.createElement('p');empty.className='empty-list';empty.textContent='В сцене пока нет предметов.';list.append(empty);}
    }
    for(const prop of state.props){const button=[...list.querySelectorAll('[data-prop-id]')].find(x=>x.dataset.propId===prop.id);if(!button)continue;
      button.classList.toggle('selected',prop.id===state.selectedId);button.setAttribute('aria-pressed',String(prop.id===state.selectedId));button.querySelector('[data-object-mass]').textContent=`${prop.mass.toFixed(1)} кг`;}
    const selected=state.selected;$('[data-selected-label]').textContent=selected?selected.label:'Объект не выбран';
    $('[data-selected-type]').textContent=selected?'ВЫБРАН':'ВЫБОР';$('[data-selected-empty]').hidden=!!selected;$('[data-selected-settings]').hidden=!selected;
    const mass=$('[data-mass]');if(selected&&(document.activeElement!==mass||lastSelection!==state.selectedId))mass.value=String(selected.mass);lastSelection=state.selectedId;
  });
  return ()=>{abort.abort();offSim();offSelection();};
}

export function activateControl({node,exchange,session}) {
  const control=exchange.channel('control'),simulation=exchange.channel('simulation'),display=exchange.channel('display');
  const abort=new AbortController(),{signal}=abort;
  const $=s=>node.querySelector(s);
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
  const syncEnabled=()=>{const running=simulation.value.running,isProp=session.snapshot().playerModel!=='capsule';for(const button of node.querySelectorAll('[data-move],[data-jump]'))button.disabled=!running;for(const button of node.querySelectorAll('[data-crouch],[data-prone]'))button.disabled=!running||isProp;node.querySelector('[data-animation-gait]').disabled=isProp;const title=node.querySelector('.control-card-heading b');if(title)title.textContent=isProp?(session.snapshot().playerModel==='box'?'Куб':'Сфера'):'Капсульный манекен';};
  const offSim=simulation.subscribe(syncEnabled),offPlayer=session.subscribe(syncEnabled);
  return ()=>{abort.abort();offControl();offSim();offPlayer();offDisplay();};
}

export function activateHair({node,exchange}) {
  const hair=exchange.channel('hair');
  if(!hair)return ()=>{};
  const abort=new AbortController(),{signal}=abort;
  const $=s=>node.querySelector(s);
  const presetSelect=$('[data-hair-preset]'),paletteSelect=$('[data-hair-palette]');
  if(presetSelect && !presetSelect.options.length) {
    for(const preset of evolviaHair.HAIR_PRESETS ?? []) {
      const opt=document.createElement('option');
      opt.value=preset.id;opt.textContent=preset.label;
      presetSelect.append(opt);
    }
  }
  if(paletteSelect && !paletteSelect.options.length) {
    for(const palette of evolviaHair.HAIR_PALETTES ?? []) {
      const opt=document.createElement('option');
      opt.value=palette.id;opt.textContent=palette.label;
      paletteSelect.append(opt);
    }
  }
  presetSelect?.addEventListener('change',event=>hair.setPreset(event.currentTarget.value),{signal});
  paletteSelect?.addEventListener('change',event=>hair.setPalette(event.currentTarget.value),{signal});
  const bindRange=(selector,output,key)=> {
    const input=$(selector),out=$(output);
    if(!input)return;
    input.addEventListener('input',event=>{hair.setParam(key,Number(event.currentTarget.value));},{signal});
  };
  bindRange('[data-hair-length]','[data-hair-length-value]','length');
  bindRange('[data-hair-density]','[data-hair-density-value]','density');
  bindRange('[data-hair-stiffness]','[data-hair-stiffness-value]','stiffness');
  bindRange('[data-hair-gravity]','[data-hair-gravity-value]','gravity');
  bindRange('[data-hair-wind]','[data-hair-wind-value]','wind');
  $('[data-hair-toggle]')?.addEventListener('click',()=>hair.setEnabled(!hair.value.enabled),{signal});
  $('[data-hair-random]')?.addEventListener('click',()=>hair.randomize(),{signal});
  const offHair=hair.subscribe(state=>{
    if(presetSelect && presetSelect.value!==state.preset)presetSelect.value=state.preset;
    if(paletteSelect && paletteSelect.value!==state.palette)paletteSelect.value=state.palette;
    const toggle=$('[data-hair-toggle]');
    if(toggle){toggle.setAttribute('aria-pressed',String(state.enabled));toggle.textContent=state.enabled?'Волосы: вкл':'Волосы: выкл';}
    const status=$('[data-hair-status]');
    if(status)status.textContent=state.status?.stage==='ready'?'ГОТОВО':state.status?.stage==='error'?'ОШИБКА':state.status?.stage==='preparing'?'СБОРКА':'—';
    const msg=$('[data-hair-message]');
    if(msg && state.status?.message)msg.textContent=state.status.message;
    const syncRange=(selector,output,key)=>{
      const input=$(selector),out=$(output);
      if(!input||!out)return;
      const v=state.params?.[key];
      if(Number.isFinite(v) && document.activeElement!==input)input.value=String(v);
      if(Number.isFinite(v))out.textContent=`${Math.round(v*100)}%`;
    };
    syncRange('[data-hair-length]','[data-hair-length-value]','length');
    syncRange('[data-hair-density]','[data-hair-density-value]','density');
    syncRange('[data-hair-stiffness]','[data-hair-stiffness-value]','stiffness');
    syncRange('[data-hair-gravity]','[data-hair-gravity-value]','gravity');
    syncRange('[data-hair-wind]','[data-hair-wind-value]','wind');
  });
  return ()=>{abort.abort();offHair();};
}
