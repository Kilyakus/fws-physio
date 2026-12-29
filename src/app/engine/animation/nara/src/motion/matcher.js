// Nara Motion (Apache-2.0) — Physio: unarmed crouch and transitions only.
// Whole-body motion matching. The capture owns pose and travel: the body moves as
// the performer moved, and light corrections keep it on the player's path.
// Method: Clavet, GDC 2016, and Holden et al. 2020. This file is the order of one
// frame; each step is a module of its own. See docs/ARCHITECTURE.md.
import {clamp,wrap} from './maths.js'
import {createPlayback} from './playback.js'
import {createCommand} from './command.js'
import {createChoice} from './choice.js'
import {createRoot} from './root.js'
import {createFeet,createLocks} from './feet.js'
import {createLegs} from './legs.js'
import {createLean} from './lean.js'
import {createTurn} from './turning.js'
import {createWeight} from './weight.js'
import {createTransfer} from './transfer.js'
import {createHead} from './head.js'
import {createLow} from './crouch.js'
import {limitArms} from './free-arms.js'

// `rig` is the skeleton, `model` the object that carries it over the floor.
export function createMatcher(library,model,rig){
  const {Hips}=rig.bones,locks=createLocks(),{sole,tip}=rig.fit
  // state: where the body is and what it does, for everyone to read. sim: where the command alone would lead.
  const state={x:0,z:0,yaw:0,speed:0,vx:0,vz:0,contact:{left:false,right:false},clip:''}
  const sim={x:0,z:0,vx:0,vz:0,ax:0,az:0,yaw:0,w:0}
  const play=createPlayback(library,rig),command=createCommand(state,sim)
  const head=createHead(rig,state,sim),weight=createWeight(rig,state),crouch=createLow(rig,state)
  const transfer=createTransfer(rig.bones,library,state),turnPlan=createTurn(rig.bones,state,locks,library)
  const choice=createChoice({library,play,state,sim,command,locks,crouch,turnPlan})
  const root=createRoot({library,state,sim,command,choice,locks,weight,crouch})
  const legs=createLegs({rig,state,command,weight,crouch}),lean=createLean({library,rig,state,sim,command,choice})
  const feet=createFeet({library,rig,state,command,locks,transfer,legs,sole,tip})
  // dt in seconds; x, z the velocity asked for in the world; face the heading to look at, or undefined.
  function step(dt,x,z,face){
    const {low}=matcher
    settleRoot(dt,x,z,face)
    const {arc}=turnPlan
    command.read(dt,x,z,face,arc,low)
    crouch.step(dt,low,command.goal>.1)
    command.step(dt,choice.look(low,false))
    play.held+=dt
    choice.step(dt,{armed:false,sighted:face!==undefined})

    const {going,turning,rebound}=command
    // Free: nothing but the takes moves her.
    const free=face===undefined&&!arc&&!rebound&&!turnPlan.support&&!low&&!crouch.down
    let i=Math.floor(play.cursor)
    const rate=choice.rate(dt,i,{free,sight:root.sight})
    if(crouch.down&&!low&&play.held===0&&going&&crouch.blend<.5)play.keepVelocity(i,rate,state)
    if(choice.landed)play.keepVelocity(i,rate,state)
    const stride=1
    // Out of a reversal the fall is never slowed down.
    const falling=rebound&&going&&!choice.contact&&state.speed>1
    play.advance(dt,falling?Math.max(rate,1):rate,stride,false)
    i=Math.floor(play.cursor)
    const f=play.cursor-i,travel=play.travel(i,f,rate)
    const speed=root.step(dt,i,travel,{frame:0})
    // Physio adapter: collisions own translation. Preserve the Nara yaw, pose and contacts.
    if(matcher.host){const {x,z,vx,vz}=matcher.host;state.hostDriven=true;Object.assign(state,{x,z,vx,vz,speed:Math.hypot(vx,vz)});sim.x=x;sim.z=z}
    state.clip=library.nameAt(i)
    lean.free=free&&!state.turning&&speed>.5

    play.pose(i,f)
    if(state.turning){
      turnPlan.travel(dt,sim,face!==undefined,travel[0],travel[1])
      if(arc)root.still()
      else turnPlan.pelvis()
    }
    root.look(dt,face)
    root.face(Hips)
    model.position.set(state.x,0,state.z);model.rotation.y=state.yaw+root.sight
    model.updateMatrixWorld(true)

    // From here on the pose is solved in the world: trunk and arms, then feet, then what looks and holds.
    weight.step(dt,command.goal>.1,0,false,sim.w)
    transfer.step(dt,i,going&&!rebound&&face===undefined,turning,wrap(command.facing-state.yaw))
    head.step(dt,false,lean);crouch.hands(false);limitArms(rig.bones,false,state.speed,dt,choice.relaxing)
    if(state.turning&&!arc)turnPlan.place(dt)
    else plant(dt,i,stride)
    if(arc)arc.finish()
    head.bend(dt,free&&!state.turning&&state.speed>.5,turning,lean)
    swingArms(dt,i,speed)
  }

  // Before the take advances: hands the corrections of the last frame to whoever has the body now.
  function settleRoot(dt,x,z,face){
    const {low}=matcher
    if(low&&turnPlan.support)turnPlan.reset(sole[2])
    else if(low&&state.turning)turnPlan.reset()
    // The low supports hold through the last frames of the rise as well.
    if(low||crouch.down||turnPlan.read(dt,x,z,face,null,sole[2]))root.settle()
    else root.haul(dt)
  }

  // Feet on the floor, pelvis over them, then the legs in between.
  function plant(dt,i,stride){
    const {arc,support}=turnPlan,pivot=support?.pivot??sole[2],loosen=0
    feet.place(dt,i,{pivot,stride,support,stance:false,slide:false})
    lean.step(dt,i,arc,root.sight,1)
    weight.plant(locks)
    transfer.pelvis(root.sight)
    support?.clearance()
    if(arc)Hips.position.y-=arc.compression
    turnPlan.pushOff(command.reversal)
    crouch.plant(0,root.sight,locks,pivot,command.x,command.z)
    Hips.updateMatrixWorld(true)
    for(const l of locks)legs.solve(l,dt,{pivot,sole,tip:lean.tip,loosen})
    state.contact={left:!!library.down(i,0),right:!!library.down(i,1)}
    const landing=command.reversal?.landing
    if(landing?.down)state.contact[landing.l.s==='L'?'left':'right']=true
    crouch.check(dt)
    const contact=crouch.contacts(locks)
    if(contact!==locks)state.contact={left:contact[0].on,right:contact[1].on}
  }

  // How freely the arms may swing past the body. The hand still sweeps past the thigh on the
  // last braking step, so it waits for a sustained running take before the swing widens.
  function swingArms(dt,i,speed){
    const {going,rebound}=command,wide=rig.runClearance>0
    const striding=going&&speed>2.2&&library.long[i]&&(play.held>.25||wide)
    const open=striding&&!turnPlan.arc&&!turnPlan.support
    rig.runClearance=command.low||crouch.down?0:clamp(rig.runClearance+(open?dt/.16:-dt/(rebound?.24:.85)),0,1)
  }

  function reset(x=0,z=0,yaw=0){
    limitArms(rig.bones,false,0,1e9) // forgets the pace of the last run
    transfer.reset();turnPlan.reset()
    Object.assign(state,{x,z,yaw,speed:0,vx:0,vz:0});Object.assign(sim,{x,z,vx:0,vz:0,ax:0,az:0,yaw,w:0})
    play.reset();command.reset(yaw);choice.reset();root.reset();feet.reset()
    head.reset();weight.reset();crouch.reset();lean.reset()
    rig.runClearance=0
    // The first pose is taken standing, even after a crouched run.
    const {low}=matcher
    matcher.low=false;step(1/60,0,0);matcher.low=low
  }

  const matcher={
    step,reset,state,sole,weight,low:false,
    get locks(){return crouch.contacts(locks)},get cursor(){return play.cursor},
  }
  return matcher
}
