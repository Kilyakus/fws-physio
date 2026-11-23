/** Translate metre-based map descriptors into the host-owned Physio world.
 * Only map-owned colliders/props are cleared on a switch; user props and the
 * controlled player are independent of the map's lifetime. */
export function createPhysioMapAdapter(session){
 return function createContext(ctx){
  const boxes=[],ramps=[],cylinders=[],pools=[];
  let live=true;
  const physics={
   addBox:box=>boxes.push(box),addRamp:ramp=>ramps.push(ramp),addCylinder:cylinder=>cylinders.push(cylinder),addPool:pool=>pools.push(pool),
   clearMapProps:()=>session.clearMapProps(),
  };
  const state={unitsPerMeter:1,groundY:0,mapBridge:{spawnMapProp:spec=>session.addMapProp(spec)}};
  const arena=({half})=>{state.arenaHalf=half};
  ctx.own(()=>{if(!live)return;live=false;session.clearMapProps();session.clearMapEnvironment();});
  return {physics,state,arena,toast:()=>{},commitPhysics(){if(live)session.setMapEnvironment({boxes,ramps,cylinders,pools,unitsPerMeter:1,bounds:state.arenaHalf?{minX:-state.arenaHalf,maxX:state.arenaHalf,minZ:-state.arenaHalf,maxZ:state.arenaHalf}:undefined});}};
 };
}
