// Nara Motion Apache-2.0: Physio uses only the skeleton and sole calibration.
import {Bone,Vector3} from 'three'
import {createRig} from './rig.js'
import {addBones} from './bones.js'

function addNeck(rig){
  const {bones}=rig,{Chest:chest,Head:head}=bones
  const top=head.getWorldPosition(new Vector3())
  const low=chest.getWorldPosition(new Vector3())
  const base=top.clone();base.y-=.075
  const neck=new Bone();neck.name='Neck';neck.position.copy(base).sub(low)
  chest.add(neck);head.position.copy(top).sub(base);neck.add(head);bones.Neck=neck
}
// Same Nara skeleton, premeasured shoe and body data. No offscreen skin generation.
import fit from './fit.json' with {type:'json'};
export function createBareRig(){
 const rig=createRig();addNeck(rig);
 for(const [i,s] of ['L','R'].entries()){
  const toe=new Bone();toe.name='Toe'+s;toe.position.fromArray(fit.toe[i]);
  rig.bones['Foot'+s].add(toe);rig.bones[toe.name]=toe;
 }
 addBones(rig);
 rig.fit={sole:fit.sole.map(a=>new Vector3(...a)),tip:new Vector3(...fit.tip)};
 rig.sections=fit.parts;
 return rig;
}
