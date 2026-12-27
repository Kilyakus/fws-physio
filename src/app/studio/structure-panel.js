import {collectObjectStructure,renderObjectStructure} from './objects/structure.js';

/**
 * Structure panel for the controlled object: skeleton, geometry and materials
 * as one searchable tree. The host supplies the root getter and the model
 * label; the panel owns its DOM, search listener and subtitle placement.
 */
export function mountStructurePanel({panelNode,structureNode,session,getRoot,labelFor}) {
  const tree=structureNode.querySelector('[data-structure-tree]'),search=structureNode.querySelector('[data-structure-search]'),stats=structureNode.querySelector('[data-structure-stats]');
  const open=new Set(['model','skeleton','geometry','materials']);
  const subtitle=panelNode.querySelector('.b-header-hint');subtitle.closest('.b-header')?.classList.add('prep-structure-header');subtitle.replaceChildren(search.closest('.structure-search'));
  const abort=new AbortController();let lastRoot=null,disposed=false;
  function render(){
    if(disposed)return;
    const root=getRoot();lastRoot=root??null;
    if(!root){tree.textContent='Ожидание объекта…';stats.textContent='';return}
    const snapshot=session.snapshot();
    const data=collectObjectStructure(root),boneSet=new Set(data.bones),map=new Map(data.bones.map(b=>[b,{id:`bone:${b.uuid}`,label:b.name||'Кость',children:[]}])),bones=[];
    for(const b of data.bones){let parent=b.parent;while(parent&&!boneSet.has(parent))parent=parent.parent;if(parent)map.get(parent).children.push(map.get(b));else bones.push(map.get(b))}
    stats.textContent=`Костей: ${data.bones.length} · сеток: ${data.meshes.length} · материалов: ${data.materials.length}`;
    const nodes=[{id:'model',label:labelFor(snapshot),visible:root.visible,action:()=>{root.visible=!root.visible},children:[{id:'skeleton',label:'Скелет',detail:String(data.bones.length),children:bones},{id:'geometry',label:'Геометрия',detail:String(data.meshes.length),children:data.meshes.map(m=>({id:`mesh:${m.uuid}`,label:m.name||'Сетка',detail:m.type,visible:m.visible,action:()=>{m.visible=!m.visible}}))},{id:'materials',label:'Материалы',detail:String(data.materials.length),children:data.materials.map(({material:m})=>({id:`material:${m.uuid}`,label:m.name||'Материал',detail:m.type}))}]}];
    renderObjectStructure({tree,nodes,query:search.value,open,refresh:render});
  }
  search.addEventListener('input',render,{signal:abort.signal});
  return Object.freeze({
    render,
    currentRoot:()=>lastRoot,
    dispose(){if(disposed)return;disposed=true;abort.abort();},
  });
}
