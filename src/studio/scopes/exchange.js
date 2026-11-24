/** Per-studio display state: no DOM, renderer or shared singleton. */
export function createDisplayState({gridVisible=true, colliderVisible=false, characterVisible=true}={}) {
  let state={gridVisible:!!gridVisible,colliderVisible:!!colliderVisible,characterVisible:!!characterVisible,animationGait:'auto',viewReset:0},disposed=false;
  const listeners=new Set();
  const check=()=>{if(disposed)throw new Error('Display state disposed');};
  const snapshot=()=>Object.freeze({...state});
  const publish=()=>{const s=snapshot();for(const fn of [...listeners])try{fn(s);}catch(error){console.warn('Physio display listener:',error);}return s;};
  return Object.freeze({
    snapshot(){check();return snapshot();},
    subscribe(fn,{immediate=true}={}){check();if(typeof fn!=='function')throw new TypeError('A listener function is required');const subscription=value=>fn(value);listeners.add(subscription);try{if(immediate)fn(snapshot());}catch(error){listeners.delete(subscription);throw error;}let active=true;return ()=>{if(active){active=false;listeners.delete(subscription);}};},
    setGridVisible(value){check();state={...state,gridVisible:!!value};publish();},
    setColliderVisible(value){check();state={...state,colliderVisible:!!value};publish();},
    setCharacterVisible(value){check();state={...state,characterVisible:!!value};publish();},
    setAnimationGait(value){check();if(!['auto','walk','jog','run','sprint'].includes(value))throw new RangeError('Unknown gait');state={...state,animationGait:value};publish();return value;},
    resetView(){check();state={...state,viewReset:state.viewReset+1};publish();},
    dispose(){if(disposed)return false;disposed=true;listeners.clear();return true;},
  });
}

/**
 * Explicit boundary between independently mounted studio scopes. Sources stay
 * in the host; channels expose frozen projections and a small command list.
 * Disposing an exchange unsubscribes its listeners, not host-owned sources.
 */
export function createScopeExchange({session = null, display = null, hair = null} = {}) {
  let disposed=false;
  const unsubscribers=new Set();
  const makeChannel=(source,project,commands)=>{
    if(!source)return null;
    if(typeof source.snapshot!=='function'||typeof source.subscribe!=='function')throw new TypeError('Scope source needs snapshot and subscribe');
    const channel={
      get value(){return disposed?undefined:project(source.snapshot());},
      subscribe(listener,options){
        if(disposed)throw new Error('Scope exchange disposed');
        if(typeof listener!=='function')throw new TypeError('Scope listener must be a function');
        const release=source.subscribe(value=>listener(project(value)),options);let active=true;
        const unsubscribe=()=>{if(active){active=false;unsubscribers.delete(unsubscribe);release?.();}};
        unsubscribers.add(unsubscribe);return unsubscribe;
      },
      dispatch(command,...args){
        if(disposed)throw new Error('Scope exchange disposed');
        if(!commands.includes(command)||typeof source[command]!=='function')throw new TypeError(`Unknown scope command: ${command}`);
        return source[command](...args);
      },
    };
    for(const command of commands)if(typeof source[command]==='function')channel[command]=(...args)=>channel.dispatch(command,...args);
    return Object.freeze(channel);
  };
  const identity=x=>x;
  const channels=Object.freeze({
    simulation:makeChannel(session,s=>Object.freeze({running:s.running,gravity:s.gravity,timeScale:s.timeScale,count:s.props.length}),
      ['setRunning','setGravity','setTimeScale','stepOnce','reset','addProp']),
    selection:makeChannel(session,s=>Object.freeze({selectedId:s.selectedId,selected:s.selected,props:s.props}),
      ['select','removeSelected','setSelectedMass','impulseSelected']),
    control:makeChannel(session,s=>s.actor,['pressKey','releaseKey','clearKeys','jump','toggleCrouch','toggleProne','resetActor']),
    display:makeChannel(display,identity,['setGridVisible','setColliderVisible','setCharacterVisible','setAnimationGait','resetView']),
    hair: hair ? (() => {
      // Evolvia hair state uses `value`/`subscribe`, not `snapshot()`.
      // Wrap it to the channel contract without importing Evolvia here.
      const source = {
        snapshot: () => hair.value,
        subscribe: (fn) => hair.subscribe(fn),
        ...Object.fromEntries(['setEnabled','setPhysicsEnabled','setShowZones','setZoneColors','setIndependentMotion',
          'setBodyAdhesion','setMirror','selectZone','setPreset','setColor','setPalette',
          'setParam','setZone','resetZones','resetParams','reset','randomize','setStatus']
          .filter(k => typeof hair[k] === 'function').map(k => [k, hair[k].bind(hair)])),
      };
      return makeChannel(source, identity, ['setEnabled','setPhysicsEnabled','setShowZones','setZoneColors','setIndependentMotion',
        'setBodyAdhesion','setMirror','selectZone','setPreset','setColor','setPalette',
        'setParam','setZone','resetZones','resetParams','reset','randomize','setStatus']);
    })() : null,
  });
  return Object.freeze({
    channel(name){return disposed?null:channels[name]??null;},
    dispose(){if(disposed)return false;disposed=true;for(const release of [...unsubscribers])release();return true;},
  });
}
