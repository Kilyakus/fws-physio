import { createLocomotion, createLocomotionState, resetLocomotionState } from './index.js';

// Default movement constants match Resonance's roaming character. Hosts can
// override individual physics/move values through adapter.physicsConfig.
export const STUDIO_PHYSICS = Object.freeze({ physics: {}, move: {} });

/**
 * Adapts a scene object's position to the pure, host-neutral physics engine.
 *
 * The studio keeps one movement set: WASD walk, Shift run, crouch, prone and
 * jump. There is no hero split (no jetpack or Force dashes), no combat mode and
 * no parkour state — those belong to a game plugin, not to this library.
 */
export class PhysicsBridge {
  constructor(adapter, emit = () => {}) {
    this.adapter = adapter;
    this.emit = emit;
    this.state = createLocomotionState();
    this.root = null;
    this.baseY = 0;
    this.lastX = null;
    this.lastZ = null;
    this.form='walk';this.lookY=0;
    const supplied = typeof adapter.world === 'function' ? adapter.world() : adapter.world;
    this.world = {
      solids: [], arenaHalf: 0, arenaHalfZ: 0, stepUp: .5,
      collide: () => this.baseY,
      clamp: pos => {
        // Bounds belong to the host scene, not to this standalone engine.
        // Resolve on each step so resizing/repositioning a grid is respected.
        const value=typeof adapter.movementBounds==='function' ? adapter.movementBounds() : adapter.movementBounds;
        if (value) {
          if(Number.isFinite(value.minX))pos.x=Math.max(value.minX,pos.x);
          if(Number.isFinite(value.maxX))pos.x=Math.min(value.maxX,pos.x);
          if(Number.isFinite(value.minZ))pos.z=Math.max(value.minZ,pos.z);
          if(Number.isFinite(value.maxZ))pos.z=Math.min(value.maxZ,pos.z);
        }
      },
      ...supplied,
    };
    const custom=adapter.physicsConfig || {};
    const config={...STUDIO_PHYSICS,...custom,physics:{...STUDIO_PHYSICS.physics,...custom.physics},move:{...STUDIO_PHYSICS.move,...custom.move}};
    const hooks={};
    for(const name of ['onLand','onHardLand','onStagger']) hooks[name]=payload=>emit('locomotion',{action:name,payload});
    this.engine=createLocomotion({state:this.state,world:this.world,config,hooks});
  }
  /** Update the rest-foot offset without teleporting an already moving body.
   * The world support moves with the new offset, but world position and
   * velocity remain authoritative until the integrator lands the character. */
  rebasePreservingPosition(baseY) {
    if (!Number.isFinite(baseY) || !this.root) return false;
    const delta = baseY - this.baseY;
    this.baseY = baseY;
    if (Number.isFinite(this.state.groundY)) this.state.groundY += delta;
    return true;
  }
  ensure(root,baseY) {
    if(this.root!==root) {
      this.root=root;this.baseY=baseY;resetLocomotionState(this.state,baseY);
      this.state.position.x=root.position.x;this.state.position.z=root.position.z;this.state.position.y=baseY;
      this.lastX=root.position.x;this.lastZ=root.position.z;
    } else {
      if(baseY!==this.baseY) {const delta=baseY-this.baseY;this.baseY=baseY;this.state.position.y+=delta;this.state.groundY+=delta;}
      // External character/scene positioning is authoritative, not a second integrator.
      if(this.lastX!==null && Math.abs(root.position.x-this.lastX)>1e-6) this.state.position.x=root.position.x;
      if(this.lastZ!==null && Math.abs(root.position.z-this.lastZ)>1e-6) this.state.position.z=root.position.z;
    }
  }
  frame(vector,keys,yaw=0) {
    const n=Math.hypot(vector.x,vector.z);const sin=Math.sin(yaw),cos=Math.cos(yaw);
    return {moveX:n?vector.x/n:0,moveZ:n?vector.z/n:0,moveMag:Math.min(n,1),moving:n>1e-5,
      shiftHeld:keys.has('ShiftLeft')||keys.has('ShiftRight'),
      forward:keys.has('KeyW')||keys.has('ArrowUp')||keys.has('up'), back:keys.has('KeyS')||keys.has('ArrowDown')||keys.has('down'),
      left:keys.has('KeyA')||keys.has('ArrowLeft')||keys.has('left'),right:keys.has('KeyD')||keys.has('ArrowRight')||keys.has('right'),
      forwardAxis:{x:-sin,z:-cos},rightAxis:{x:cos,z:-sin}};
  }
  step(dt,frame,speedMultiplier=1,options={}) {
    // Bounded fixed-ish substeps avoid tunnelling and large background-tab leaps.
    let left=Math.max(0,Math.min(Number.isFinite(dt)?dt:0,2));
    while(left>1e-9) {
      const step=Math.min(left,1/60), s=this.state;
      // Holstered ground motion: unmodified WASD gait becomes the default walk;
      // holding Shift restores the run gait and speed.
      const freeGround=s.grounded&&!options.preservePosture;
      const runRate=Number.isFinite(this.adapter.runSpeedMultiplier)?Math.max(.01,this.adapter.runSpeedMultiplier):1;
      const rememberedSprint=s.sprintOn;
      if(freeGround)s.sprintOn=true;
      const gaitBlocked=freeGround?!frame.shiftHeld:false;
      const gaitGuard=freeGround?(frame.shiftHeld?1:.5):1;
      // Preserve manual control: let a reversal brake at the normal rate.
      const velLen=Math.hypot(s.moveVel.x,s.moveVel.z);
      const against=frame.moving&&velLen>.01&&(frame.moveX*s.moveVel.x+frame.moveZ*s.moveVel.z)<0;
      const target=this.engine.config.physics.speed*speedMultiplier*(options.stanceSpeed??1)*gaitGuard;
      this.engine.step(step,frame,{blocking:gaitBlocked,speed:{posture:speedMultiplier,stance:options.stanceSpeed ?? 1,guard:gaitGuard},accelerating:(options.accel ?? 1),pivotAllowed:options.pivotAllowed !== false});
      if(freeGround)s.sprintOn=rememberedSprint;
      left-=step;
    }
  }
  jump(frame,{jumpVel}={}) {
    const result=this.engine.jump(frame,{jumpVel});
    if(result.action!=='none')this.emit('locomotion',{action:result.action,payload:result});
    return result.action!=='none';
  }
  resetVertical() {
    // Cancelling a jump lands on the current world's support, not scene zero.
    const ground=Number.isFinite(this.state.groundY)?this.state.groundY:this.baseY;
    this.state.position.y=ground;this.state.vy=0;this.state.grounded=true;this.state.groundY=ground;
    this.state.jumpBufT=-9;
  }
  reset() {this.lastX=Infinity;this.lastZ=Infinity;resetLocomotionState(this.state,this.baseY);this.state.position.y=this.baseY;}
  publish(root) {root.position.x=this.state.position.x;root.position.z=this.state.position.z;this.lastX=root.position.x;this.lastZ=root.position.z;}
}
