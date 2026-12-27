import {PhysioWorld} from '../physics/index.js';

/** Controllable dynamic Physio prop. Uses the real Cannon body, never a fake
 * kinematic transform. A supplied PhysioWorld remains owned/stepped by host.
 * With `prop` (an existing PhysioWorld entry) the controller possesses that
 * scene entity as-is instead of spawning a temporary one, and dispose()
 * leaves the entry alive in the world. */
export class PropController {
 constructor({type='sphere',world=null,prop=null,position=[0,.32,0],radius=.32,mass=3.5,acceleration=16,maxSpeed=4,jumpSpeed=4.5}={}){
  if(prop){
    if(!world)throw new TypeError('Borrowed prop needs its PhysioWorld');
    if(!prop.body)throw new TypeError('Borrowed prop entry has no body');
    this.type=prop.type;this.world=world;this.prop=prop;this.body=prop.body;this.borrowed=true;
    this.radius=prop.radiusM??prop.halfExtentsM?.[0]??radius;
  }else{
    if(!['sphere','box'].includes(type))throw new TypeError('PROP supports sphere and box');
    this.type=type;this.world=world??new PhysioWorld();this.borrowed=false;
    this.prop=this.world.createProp({type,positionM:position,radiusM:radius,halfExtentsM:[radius,radius,radius],mass});this.body=this.prop.body;
    this.radius=radius;
  }
  this.ownsWorld=!world;this.acceleration=acceleration;this.maxSpeed=maxSpeed;this.jumpSpeed=jumpSpeed;this.keys=new Set();this.yaw=0;this.disposed=false;this.grounded=false;
 }
 pressKey(code){if(this.disposed)return false;const fresh=!this.keys.has(code);this.keys.add(code);if(code==='Space')return fresh&&this.jump();return true}
 releaseKey(code){this.keys.delete(code)}
 clearKeys(){this.keys.clear()}
 jump(){if(!this.grounded||this.disposed)return false;this.body.wakeUp();this.body.velocity.y=Math.max(this.body.velocity.y,this.jumpSpeed);this.grounded=false;return true}
 preStep(dt){
  if(this.disposed||!(dt>0))return;const has=(...names)=>names.some(k=>this.keys.has(k));let x=Number(has('KeyD','ArrowRight','right'))-Number(has('KeyA','ArrowLeft','left')),z=Number(has('KeyS','ArrowDown','down'))-Number(has('KeyW','ArrowUp','up'));const n=Math.hypot(x,z);if(!n)return;x/=n;z/=n;
  const c=Math.cos(this.yaw),s=Math.sin(this.yaw),wx=x*c+z*s,wz=-x*s+z*c,b=this.body,v=b.velocity,along=v.x*wx+v.z*wz;
  if(along<this.maxSpeed){b.wakeUp();const force=b.mass*this.acceleration*Math.min(1,(this.maxSpeed-along)/.5);b.force.x+=wx*force;b.force.z+=wz*force;if(this.type==='box'){b.torque.x+=wz*force*this.radius*.65;b.torque.z-=wx*force*this.radius*.65}}
 }
 afterStep(){if(this.disposed)return;const b=this.body;// Cannon removes contacts after a supported body falls asleep. Preserve
  // grounded state for sleeping bodies so jump still works after resting.
  this.grounded=this.world.world.contacts.some(c=>(c.bi===b&&c.ni.y<-.45)||(c.bj===b&&c.ni.y>.45))||(b.sleepState===2&&this.grounded);}
 update(dt){if(!this.ownsWorld)throw new Error('Borrowed PhysioWorld is stepped by the host: use preStep/afterStep');let remaining=Math.min(Math.max(0,Number(dt)||0),.25);while(remaining>1e-8){const h=Math.min(remaining,1/120);this.preStep(h);this.world.step(h);this.afterStep();remaining-=h}}
 dispose(){if(this.disposed)return;this.disposed=true;this.clearKeys();if(this.borrowed)return;if(this.ownsWorld)this.world.dispose();else this.world.removeProp(this.prop)}
}
export const createPropController=options=>new PropController(options);
