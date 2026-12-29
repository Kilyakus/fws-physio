// Nara Motion (Apache-2.0) — Physio: unarmed crouch and transitions only.
import {Bone,Matrix4,Quaternion,Vector3} from 'three'
import {lead} from '../motion/free-arms.js'
import {update,worldInto} from '../motion/joints.js'
import {createFingers} from './fingers.js'

const D=180/Math.PI,Y=new Vector3(0,1,0),Z=new Vector3(0,0,1),v=(...a)=>new Vector3(...a),Q=()=>new Quaternion()
const step=x=>{const t=Math.min(1,Math.max(0,x));return t*t*t*(t*(6*t-15)+10)},rise=(x,a,b)=>step((x-a)/(b-a))
// The part of a turn that goes around the bone itself.
const rollOf=q=>{const s=Math.hypot(q.y,q.w);return s<1e-6?0:2*Math.atan2(q.y*(q.w<0?-1:1),Math.abs(q.w))}

// [name, part of the way up, share of the bend, share of the twist]. The lower
// back folds and hardly turns, the ribs turn and hardly fold.
export const spine={from:'Hips',through:'Spine',to:'Chest',low:.98,high:1.40,middle:true,
  list:[['Lumbar01',.2,.2,.06],['Lumbar02',.4,.42,.19],['Thorax01',.6,.63,.42],['Thorax02',.8,.82,.71]]}

// What the collarbone does for an arm that points to `dir` in the chest frame:
// up with a raised arm, ahead with a reach, back with a pull. `k`: 1 left, -1 right.
const still=new Vector3(.165,-.263,-.025).normalize(),lift=y=>Math.acos(Math.min(1,Math.max(-1,-y)))*D,tip=Q()
export function girdle(dir,k,out){
  const up=28*(rise(lift(dir.y),20,165)-rise(lift(still.y),20,165)),ahead=13*(dir.z-still.z)+9*(rise(-dir.x*k,-.2,.8)-rise(-still.x,-.2,.8))
  return out.setFromAxisAngle(Y,-k*ahead/D).multiply(tip.setFromAxisAngle(Z,k*up/D))
}

export function addBones(rig){
  const {bones:B,model}=rig,drives=[],bind={}
  model.updateMatrixWorld(true)
  for(const [n,b] of Object.entries(B))bind[n]={p:b.position.clone(),q:b.quaternion.clone()}
  const add=(name,parent)=>{const b=new Bone();b.name=name;B[parent].add(b);B[name]=b;return b}

  // Trunk and neck: an even curve between two solved bones that meets both.
  function column({from,through,to,low,high,list,middle}){
    const base=v().setFromMatrixPosition(B[from].matrixWorld).y+1.633,M=B[through],T=B[to],end=v(),swing=Q(),twist=Q(),q=Q(),last=Q(),
      mid=Q(),odd=Q(),p=v(),span=high-low
    const top=bind[through].p.y+bind[to].p.y,z=h=>(bind[through].p.z+bind[to].p.z)*(h-base)/top,point=h=>v(0,h-base,z(h))
    const nodes=list.map(([name,u,bend,turn])=>({b:add(name,from),u,bend,turn,step:v(),q:Q(),p:v()}))
    const start=point(low),goal=point(high).sub(point(base+top));let at=start
    for(const n of nodes){n.at=point(low+n.u*span);n.step.copy(n.at).sub(at);at=n.at}
    const rest=point(high).sub(at)
    drives.push(()=>{
      swing.copy(M.quaternion).multiply(T.quaternion)
      end.copy(T.position).applyQuaternion(M.quaternion).add(M.position).add(p.copy(goal).applyQuaternion(swing))
      const roll=rollOf(swing);swing.multiply(twist.setFromAxisAngle(Y,-roll))
      const turn=(bend,turn)=>q.identity().slerp(swing,bend).multiply(twist.setFromAxisAngle(Y,roll*turn))
      // What the captured middle of the back does on top of an even curve.
      if(middle)odd.copy(q.copy(M.quaternion)).multiply(last.copy(turn(.5,.5)).invert())
      p.copy(start);last.identity()
      for(const n of nodes){
        n.q.copy(turn(n.bend,n.turn));if(middle)n.q.premultiply(mid.identity().slerp(odd,4*n.u*(1-n.u)))
        p.add(n.p.copy(n.step).applyQuaternion(mid.copy(last).slerp(n.q,.5)));n.p.copy(p);last.copy(n.q)
      }
      end.sub(p).sub(p.copy(rest).applyQuaternion(mid.copy(last).slerp(turn(1,1),.5)))
      for(const n of nodes){n.b.quaternion.copy(n.q);n.b.position.copy(n.p).addScaledVector(end,n.u)}
    })
  }
  column(spine)

  const own={L:1,R:1},caught=Object.fromEntries(['ClavicleL','ClavicleR','HandL','HandR'].map(n=>[n,Q()]));let known=false,wake=false
  const hands=[]
  for(const [s,k] of [['L',1],['R',-1]]){
    const U=B['UpperArm'+s],H=B['Hand'+s]
    const dir=v(),r=Q()

    // Shoulder girdle. The arm hangs from the collarbone, and keeps pointing
    // where it did when the collarbone moves.
    const K=add('Clavicle'+s,'Chest'),pivot=U.position.clone();K.position.copy(pivot.set(k*.03,pivot.y-.02,pivot.z+.03))
    U.position.sub(pivot);K.add(U);const upper=Q()
    drives.push(()=>{
      dir.copy(Y).applyQuaternion(upper.copy(K.quaternion).multiply(U.quaternion))
      K.quaternion.slerp(known?caught['Clavicle'+s]:girdle(dir,k,r),own[s])
      U.quaternion.copy(r.copy(K.quaternion).invert()).multiply(upper)
    })

    drives.push(()=>{if(known)H.quaternion.slerp(caught['Hand'+s],own[s]*(1-lead[s]))})

    const fingers=createFingers(rig,s,k);hands.push(fingers)
    drives.push(dt=>fingers.drive(dt,dir.copy(Y).applyQuaternion(upper).z,own[s],wake))
  }


  // The pose as captured, before weapons and limits lay their hands on it. The
  // upper arm comes against the chest, so here it is hung from the collarbone.
  const undo=Q(),world=Q(),hand=v(),hips=new Matrix4(),clear={L:.245,R:.30},aside={L:{x:0,v:0},R:{x:0,v:0}};let tick
  rig.catch=()=>{
    known=wake=true;for(const hand of hands)hand.relax()
    for(const s of 'LR')B['UpperArm'+s].quaternion.premultiply(undo.copy(B['Clavicle'+s].quaternion).invert())
    // Performers wore no holster: an arm hanging past the thigh, or past the
    // pistol on her right, opens until the hand goes by.
    update(B.Hips);hips.copy(B.Hips.matrixWorld).invert()
    for(const [s,k] of [['L',1],['R',-1]]){
      const U=B['UpperArm'+s],drop=hand.setFromMatrixPosition(U.matrixWorld).applyMatrix4(hips).y
      hand.setFromMatrixPosition(B['Middle01'+s].matrixWorld).applyMatrix4(hips)
      const push=.015*Math.log1p(Math.exp((clear[s]-k*hand.x)/.015))*rise(-hand.y,-.1,.25)*(1-rise(Math.abs(hand.z),.03,.4))
      worldInto(U.parent,world);worldInto(B.Hips,undo).invert().multiply(world)
      // A running hand goes by in three frames. The arm opens for it in time and
      // stays open until the next swing, or it would jerk out and back at each one.
      const o=aside[s],goal=push/(drop-hand.y),y=2*Math.LN2/(goal>o.x?.03:.25),j=o.v+(o.x-goal)*y,e=Math.exp(-y*(tick??0))
      if(tick){o.x=goal+e*(o.x-goal+j*tick);o.v=e*(o.v-j*y*tick)}else{o.x=goal;o.v=0}
      U.quaternion.premultiply(world.copy(undo).invert().multiply(tip.setFromAxisAngle(Z,k*o.x)).multiply(undo))
    }
    for(const [n,q] of Object.entries(caught))q.copy(B[n].quaternion)
  }
  // Last in the frame. `held`: the weapon already placed that shoulder and its
  // hand, so the socket is left where it is. Changing hands takes a moment.
  rig.drive=(dt,held=false)=>{
    const ease=dt===undefined?1:1-Math.exp(-dt/.07)
    for(const s of ['L','R'])own[s]+=((held?0:1)-own[s])*ease
    tick=dt;for(const f of drives)f(dt)
    B.Hips.updateMatrixWorld(true)
  }
  // For an arm that is moved after `drive`.
  rig.settle=s=>B['UpperArm'+s].updateMatrixWorld(true)
  // The rest pose goes through the same rules, so at rest no skin moves.
  rig.drive()
}
