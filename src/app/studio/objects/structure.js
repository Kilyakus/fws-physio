import {boneGroupColor} from 'framework-preparatorio/scopes/viewport3d';
/** Low-level object inspection and tree rendering. No Three copy or solver is
 * imported: the host owns selection, mutations, extension nodes and lifecycle. */
export const PHYSIO_OBJECT_ICON_PATH='M8 1.6 13.5 4.6v6.8L8 14.4l-5.5-3V4.6z M2.5 4.6 8 7.6l5.5-3 M8 7.6v6.8';
export const PHYSIO_STRUCTURE_ICON_PATH='M3 2h4v4H3z M9 10h4v4H9z M5 6v6h4';
export const PHYSIO_STRUCTURE_PANEL=`<section class="ai-scope ai-structure prep-structure" aria-label="Структура"><div class="structure-subtitle"><div class="b-search structure-search prep-structure-search"><input type="search" data-structure-search aria-label="Фильтр объектов" placeholder="Фильтр объектов"></div></div><div class="structure-workspace prep-structure__workspace"><nav class="tabs control-mode-rail" role="tablist" aria-label="Разделы структуры" aria-orientation="vertical"><button class="control-mode-button active" type="button" role="tab" id="structure-tab-player" data-structure-player aria-label="Игрок" title="Игрок" aria-selected="true" aria-controls="structure-player-panel"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v7M12 9.4 8.2 12M12 9.4 15.8 12M12 15l-2.6 5M12 15l2.6 5 M12 2.8a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2"/></svg></button></nav><div class="structure-content prep-structure__content prep-scroll" id="structure-player-panel" role="tabpanel" aria-labelledby="structure-tab-player"><p class="scope-note prep-structure__stats" data-structure-stats></p><div data-structure-tree role="tree" aria-label="Структура объекта"></div></div></div></section>`;

export function collectObjectStructure(root,{exclude=()=>false}={}){
 const bones=[],meshes=[],materials=new Map();
 root?.traverse?.(object=>{
  if(exclude(object))return;
  if(object.isBone)bones.push(object);
  if(!object.isMesh)return;
  meshes.push(object);
  for(const material of (Array.isArray(object.material)?object.material:[object.material])){
   if(!material)continue;const item=materials.get(material)??{material,meshes:0};item.meshes++;materials.set(material,item);
  }
 });
 return {root,bones,meshes,materials:[...materials.values()]};
}

/** Nodes are host-provided: `{id,label,children,action,visible,selected,
 * select,color,dragging,icon,detail}`. Theme and callbacks stay with host. */
export function renderObjectStructure({tree,nodes=[],query='',open=new Set(),variant='animio',refresh=()=>{}}={}){
 if(!tree?.ownerDocument)throw new TypeError('Structure tree requires a DOM element');
 const doc=tree.ownerDocument,q=query.trim().toLocaleLowerCase(),morphia=variant==='morphia';
 const match=n=>!q||`${n.label} ${n.detail||''}`.toLocaleLowerCase().includes(q)||n.children?.some(match);
 tree.replaceChildren();
 function draw(n,depth){
  if(!match(n))return;
  const row=doc.createElement('div'),has=!!n.children?.length,expanded=has&&(!!q||open.has(n.id));
  row.className=morphia?'b-tree-row':'ai-tree-row prep-tree-row';row.dataset.node=n.id;row.style.paddingLeft=`${depth*14+(morphia?3:0)}px`;
  row.setAttribute('role','treeitem');row.setAttribute('aria-level',String(depth+1));if(has)row.setAttribute('aria-expanded',String(expanded));
  if(n.select){row.tabIndex=n.tabIndex??0;row.setAttribute('aria-selected',String(!!n.selected));row.classList.toggle('is-selected',!!n.selected);row.classList.toggle('is-dragging',!!n.dragging);
   if(n.dragging)row.title='Тянется сейчас';else if(n.selected)row.title='Выбранный сустав';
   const select=()=>n.select();row.addEventListener('click',e=>{if(!e.target.closest('button'))select()});row.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target===row){e.preventDefault();select()}});
  }
  const toggle=doc.createElement('button');toggle.type='button';if(morphia)toggle.className='b-tree-toggle';toggle.textContent=has?(expanded?'▾':'▸'):(morphia?'':'·');toggle.disabled=!has;
  if(has){toggle.setAttribute('aria-label',`${expanded?'Свернуть':'Раскрыть'}${morphia?':':''} ${n.label}`);toggle.addEventListener('click',()=>{open.has(n.id)?open.delete(n.id):open.add(n.id);refresh()})}row.append(toggle);
  if(n.id?.startsWith('bone:') && !Number.isInteger(n.color))n={...n,color:boneGroupColor(n.label)};
  if(morphia){const icon=doc.createElement('span');icon.className='b-tree-kind';icon.textContent=n.icon||'·';icon.setAttribute('aria-hidden','true');if(Number.isInteger(n.color))row.style.setProperty('--tree-color',`#${n.color.toString(16).padStart(6,'0')}`);row.append(icon)}
  else if(Number.isInteger(n.color)){const marker=doc.createElement('span');marker.className='ai-tree-color prep-tree-marker';marker.style.backgroundColor=`#${n.color.toString(16).padStart(6,'0')}`;marker.setAttribute('aria-hidden','true');row.append(marker)}
  const label=doc.createElement('span');label.className=morphia?'b-tree-label':'ai-tree-label';label.textContent=n.label;if(morphia)label.title=n.label;row.append(label);
  if(n.detail){const detail=doc.createElement(morphia?'span':'small');if(morphia)detail.className='b-tree-detail';detail.textContent=n.detail;detail.title=n.detail;row.append(detail)}
  if(n.action){const eye=doc.createElement('button');eye.type='button';if(morphia)eye.className='b-tree-eye';eye.textContent=n.visible?'◉':'○';eye.setAttribute('aria-pressed',String(!!n.visible));eye.setAttribute('aria-label',`${n.visible?'Скрыть':'Показать'}${morphia?':':''} ${n.label}`);eye.title=eye.getAttribute('aria-label');eye.addEventListener('click',e=>{e.stopPropagation();n.action();refresh()});row.append(eye)}
  tree.append(row);if(expanded)for(const child of n.children)draw(child,depth+1);
 }
 for(const n of nodes)draw(n,0);
 if(!tree.children.length){if(morphia){const empty=doc.createElement('div');empty.className='b-tree-empty';empty.textContent='Ничего не найдено';tree.append(empty)}else tree.textContent='Ничего не найдено'}
}
