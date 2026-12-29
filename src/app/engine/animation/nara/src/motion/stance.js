// Nara Motion (Apache-2.0) — Physio: unarmed crouch and transitions only.
import {Quaternion,Vector3,MathUtils} from 'three'
import {limb} from './ranges.js'
import {reach} from './format.js'
import {wrap} from './maths.js'
import {at,world,turnTo} from './joints.js'
const {clamp}=MathUtils,X=new Vector3(1,0,0)
// Of the length of a leg: standing, the knee keeps about 10 degrees.
const EASY=.996
const spin=new Quaternion()

// Solves one leg to an ankle position and a foot orientation. The knee keeps the direction it
// has, turned by `twist`, or takes the one given as `front`.
export function leg(bones,s,ankle,foot,twist,front){
  const T=bones['Thigh'+s],S=bones['Shin'+s],F=bones['Foot'+s],hip=at(T),l1=hip.distanceTo(at(S)),l2=at(S).distanceTo(at(F))
  const line=ankle.clone().sub(hip),n=reach(line.length(),l1+l2,EASY*(l1+l2));line.normalize()
  const pole=front??new Vector3(0,0,1).applyQuaternion(world(T)).applyQuaternion(spin.setFromAxisAngle(UP,twist))
  pole.addScaledVector(line,-pole.dot(line)).normalize()
  // A well bent leg keeps its knee where it is; the thigh's own front points up when it is level and says nothing.
  if(!front){
    const bent=at(S).sub(hip);bent.addScaledVector(line,-bent.dot(line))
    const w=clamp((bent.length()-.15)/.07,0,1);if(w)pole.multiplyScalar(1-w).addScaledVector(bent.normalize(),w).normalize()
  }
  const c=clamp((l1*l1+n*n-l2*l2)/(2*l1*n),-1,1)
  const knee=line.clone().multiplyScalar(l1*c).addScaledVector(pole,l1*Math.sqrt(1-c*c)),shin=line.clone().multiplyScalar(n).sub(knee)
  turnTo(T,limb(knee,pole,new Quaternion()));turnTo(S,limb(shin,pole,new Quaternion()));turnTo(F,foot)
}

// Solve both legs from the same pelvis height. Reserve a few degrees of
// support flexion before IK, including the next heel about to touch down.
export function placeTurn(bones,feet,hip,heading,lean,mix){
  const H=bones.Hips,prev=at(H)
  const along=new Vector3(Math.sin(heading),0,Math.cos(heading))
  const upright=new Vector3(0,1,0).applyQuaternion(world(H))
  const roll=Math.asin(clamp(upright.dot(new Vector3(-along.z,0,along.x)),-1,1))
  turnTo(H,world(H).premultiply(spin.setFromAxisAngle(along,(-.43*lean-roll)*mix)))
  for(const {s,lock} of feet){
    const root=at(bones['Thigh'+s]).sub(prev)
    const leg=(bones['Shin'+s].position.length()+bones['Foot'+s].position.length())*.99
    const dx=hip.x+root.x-lock.goal.x,dz=hip.z+root.z-lock.goal.z
    const high=lock.goal.y-root.y+Math.sqrt(Math.max(.16,leg*leg-dx*dx-dz*dz))
    hip.y-=.006*Math.log1p(Math.exp((hip.y-high)/.006))
  }
  H.position.add(hip.sub(prev).applyQuaternion(world(H.parent).invert()));H.updateMatrixWorld(true)
  for(const {s,side,y,lock} of feet){
    const angle=heading+clamp(.68*wrap(y-heading)+side*.07,-.7,.7)
    const pole=new Vector3(Math.sin(angle),0,Math.cos(angle))
    leg(bones,s,lock.goal,lock.flat,0,pole)
    const toe=bones['Toe'+s]
    toe.quaternion.setFromAxisAngle(X,-Math.min(.8,lock.bend));toe.updateMatrixWorld(true)
  }
}
