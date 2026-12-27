import {resolveConfig,serializeConfig} from 'uix-preparatorio';
import {defaultLayouts,layoutMode,placements} from './registry.js';

/** Responsive Lumino layouts, saved per breakpoint. */
export function installLayouts(studio,{namespace}){
  let mode=layoutMode(window.innerWidth),restoring=false,previewSnapshot=null;
  const key=name=>`${namespace}.panels.${name}.v2`;
  const read=name=>{try{return JSON.parse(localStorage.getItem(key(name))||'null');}catch{return null;}};
  const write=(name,value)=>{try{localStorage.setItem(key(name),JSON.stringify(value));}catch{}};
  const ids=node=>!node?[]:node.type==='tab-area'?(node.widgets??[]):(node.children??[]).flatMap(ids);
  function prune(node){
    if(!node||typeof node!=='object')return null;
    if(node.type==='tab-area'){
      const previous=node.widgets??[],widgets=previous.filter(id=>studio.panels[id]&&studio.isAreaVisible(id));if(!widgets.length)return null;
      const selected=previous[Math.max(0,node.currentIndex||0)],i=widgets.indexOf(selected);
      return {type:'tab-area',widgets,currentIndex:i>=0?i:Math.min(node.currentIndex||0,widgets.length-1)};
    }
    if(node.type!=='split-area'||!Array.isArray(node.children))return null;
    const children=node.children.map((child,i)=>({node:prune(child),size:node.sizes?.[i]??1})).filter(x=>x.node);
    if(!children.length)return null;if(children.length===1)return children[0].node;
    return {type:'split-area',orientation:node.orientation==='vertical'?'vertical':'horizontal',sizes:children.map(x=>x.size),children:children.map(x=>x.node)};
  }
  function save(){if(restoring||previewSnapshot||layoutMode(window.innerWidth)!==mode)return;const layout=serializeConfig(studio.dock.saveLayout().main);if(layout&&ids(layout).includes('viewport'))write(mode,layout);}
  function apply(next,force=false){
    const saved=force?null:read(next),source=saved&&ids(saved).includes('viewport')?saved:defaultLayouts[next];
    const config=prune(source)||prune(defaultLayouts[next]);restoring=true;
    try{
      studio.dock.restoreLayout({main:resolveConfig(config,studio.panels)});
      for(const id of Object.keys(studio.panels)){
        const widget=studio.panels[id];if(!widget||!studio.isAreaVisible(id)||studio.dock.contains(widget))continue;
        const p=placements[id]||{ref:'viewport',mode:'tab-after'},preferred=studio.panels[p.ref];
        const ref=next!=='compact'&&preferred&&studio.dock.contains(preferred)?preferred:studio.panels.viewport;
        studio.dock.addWidget(widget,{mode:next==='compact'?'tab-after':p.mode,ref});
      }
    }finally{restoring=false;}
    save();
  }
  const onResize=()=>{if(previewSnapshot)return;const next=layoutMode(window.innerWidth);if(next===mode)return;mode=next;apply(mode);studio.dock.fit();studio.dock.update();};
  studio.dock.layoutModified.connect(save);window.addEventListener('resize',onResize);
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(()=>studio.dock.update()):null;observer?.observe(studio.dock.node);
  apply(mode);
  function beginPreview(){
    if(previewSnapshot)return false;
    save();
    const inert=new Map(Object.entries(studio.panels).filter(([id])=>id!=='viewport').map(([,widget])=>[widget.node,widget.node.inert]));
    previewSnapshot={layout:studio.dock.saveLayout(),inert};
    for(const node of inert.keys())node.inert=true;
    // Promoting the live viewport by CSS leaves the underlying dock layout
    // intact; selecting it also makes preview work from a compact tab.
    studio.dock.activateWidget(studio.panels.viewport);
    studio.root.classList.add('is-preview');window.dispatchEvent(new Event('resize'));
    return true;
  }
  function endPreview(){
    if(!previewSnapshot)return false;
    const previous=previewSnapshot;studio.root.classList.remove('is-preview');
    for(const [node,value] of previous.inert)node.inert=value;
    restoring=true;
    try{
      const next=layoutMode(window.innerWidth);
      if(next!==mode){mode=next;previewSnapshot=null;apply(mode);}
      else studio.dock.restoreLayout(previous.layout);
    }finally{previewSnapshot=null;restoring=false;}
    save();studio.dock.fit();studio.dock.update();window.dispatchEvent(new Event('resize'));
    return true;
  }
  return {get mode(){return mode;},beginPreview,endPreview,
    reset(){for(const name of Object.keys(defaultLayouts))try{localStorage.removeItem(key(name));}catch{}studio.resetLayout();apply(mode,true);},
    dispose(){if(previewSnapshot)endPreview();save();observer?.disconnect();studio.dock.layoutModified.disconnect(save);window.removeEventListener('resize',onResize);}};
}
