/** Reusable object source adapter. Preparatorio owns the select, icons,
 * keyboard interaction, popup placement and option actions; the host owns
 * model data and file operations. */
export function createPhysioObjectTemplate({extension=''}={}) {
 return `<section class="character-scope physio-object-scope" aria-label="Объект"><div class="character-content"><label class="character-model-label"><span>Объект</span><div data-character-select data-object-select></div></label><div data-character-extensions hidden></div>${extension}</div></section>`;
}
export const PHYSIO_OBJECT_TEMPLATE=createPhysioObjectTemplate();

const svgData=paths=>`data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#9ea8a3" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`)}`;
const fallback={capsule:svgData('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 3-7 8-7s8 2 8 7"/>'),box:svgData('<path d="M4 7 12 3l8 4v10l-8 4-8-4z M4 7l8 4 8-4M12 11v10"/>'),sphere:svgData('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c4 3 4 15 0 18M12 3c-4 3-4 15 0 18"/>')};
const renameIcon=svgData('<path d="M4 20l4-.8L19 8.2 15.8 5 4.8 16zM13.9 6.9l3.2 3.2M4 20h16"/>');

export function mountPhysioObjectSelector({node,modelSource,createSelect,onChange=()=>{},onError=error=>console.error('Объект:',error)}={}) {
 if(!node?.querySelector('[data-object-select]')||!modelSource?.list||!modelSource?.current||!modelSource?.select||typeof createSelect!=='function')throw new TypeError('Object selector requires its template, source and createSelect');
 const doc=node.ownerDocument;let disposed=false;
 const options=()=>modelSource.list()??[],current=()=>modelSource.current();
 const selectOptions=()=>options().map(x=>({value:x.id,label:x.label,description:x.description??'',icon:x.portrait||fallback[x.type]||fallback[x.id]||fallback.capsule}));
 const invoke=(fn,...args)=>Promise.resolve().then(()=>fn(...args)).then(refresh).catch(onError);
 const select=createSelect({label:'Выбор объекта',options:selectOptions(),value:current(),
  onChange:id=>invoke(async()=>{await modelSource.select(id);onChange()}),
  optionActions:option=>{
   const item=options().find(x=>String(x.id)===option.value),actions=[];if(!item)return actions;
   if((item.imported||item.renamable)&&typeof modelSource.rename==='function')actions.push({label:`Переименовать ${item.label}`,icon:renameIcon,dataset:{characterRename:item.id},onSelect:()=>invoke(()=>modelSource.rename(item.id))});
   if(item.imported&&typeof modelSource.remove==='function')actions.push({label:`Удалить ${item.label}`,text:'×',dataset:{characterRemove:item.id},onSelect:()=>invoke(()=>modelSource.remove(item.id))});
   return actions;
  },
  renderFooter(footer,{close}){
   footer.dataset.characterActions='';
   const button=doc.createElement('button');button.type='button';button.dataset.characterImport='';button.className='b-menu-item character-import-toggle';button.innerHTML='<span class="character-import-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 16V4m-4 4 4-4 4 4M5 15v4h14v-4"/></svg></span><span class="character-import-label">Импорт объекта</span><span aria-hidden="true">›</span>';
   button.disabled=typeof modelSource.import!=='function';if(button.disabled)button.title='Импорт объектов пока недоступен';button.setAttribute('aria-expanded','false');
   const formats=doc.createElement('div');formats.className='character-import-formats';formats.hidden=true;
   for(const [format,label] of [['fbx','FBX'],['glb','GLB'],['vrm','VRM'],['blend','Blender (.blend)']]){const choice=doc.createElement('button');choice.type='button';choice.className='b-menu-item';choice.dataset.characterImportFormat=format;choice.textContent=label;choice.addEventListener('click',()=>{close();invoke(()=>modelSource.import(format))});formats.append(choice)}
   button.addEventListener('click',()=>{formats.hidden=!formats.hidden;button.setAttribute('aria-expanded',String(!formats.hidden))});footer.append(button,formats);
  },
 });
 select.menu.classList.add('character-select-menu');node.querySelector('[data-object-select]').append(select.element);
 function refresh(){
  if(disposed)return;
  const header=node.closest('[data-v3d-object-host]')?null:node.closest('.physio-area, .b-area')?.querySelector(':scope > .b-header');let hint=header?.querySelector('.b-header-hint');
  if(header&&!hint){hint=doc.createElement('span');hint.className='b-header-hint';header.querySelector('.b-header-title')?.after(hint)}
  if(hint){const labels=[...node.querySelectorAll('label')].filter(label=>label.querySelector('[data-object-select],select,input')).map(label=>label.querySelector(':scope > span')?.textContent?.trim()).filter(Boolean);hint.textContent=[...new Set(labels)].join(' / ')}
  select.setOptions(selectOptions());select.setValue(current());
 }
 refresh();return {refresh,dispose(){if(disposed)return;disposed=true;select.destroy()}};
}
