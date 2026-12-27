import { PhysicsBridge } from './mechanics/bridge.js';
import {shortestAngle} from '../math/scalar.js';

const finite = (n, fallback = 0) => Number.isFinite(n) ? n : fallback;
const movement = keys => ({
  x: Number(keys.has('KeyD') || keys.has('ArrowRight') || keys.has('right')) - Number(keys.has('KeyA') || keys.has('ArrowLeft') || keys.has('left')),
  z: Number(keys.has('KeyS') || keys.has('ArrowDown') || keys.has('down')) - Number(keys.has('KeyW') || keys.has('ArrowUp') || keys.has('up')),
});

/**
 * A lightweight, renderer-independent character controller built on the same
 * movement bridge used by hosts. A host owns the root and advances update().
 * Rig/animation can listen to its snapshot; no DOM or Three is required.
 */
export function createCharacterController({root, bounds = null, baseY = 0, speed = 0.6, physicsConfig, emit = () => {}} = {}) {
  if (!root?.position || typeof emit !== 'function') throw new TypeError('Character controller requires a position and an event callback');
  const keys = new Set();
  const adapter = {get movementBounds() {return typeof bounds === 'function' ? bounds() : bounds;}, physicsConfig};
  const bridge = new PhysicsBridge(adapter, emit);
  let crouching = false, prone = false, yaw = 0, disposed = false;
  // Backwards-compatible default: a camera yaw alone changes movement axes,
  // not the body's facing. The preview explicitly supplies its camera mode.
  let cameraReticleLocked = false, cameraFirstPerson = false, cameraAimRay = null;
  let reticleWasLocked = false, reticleTurnBlend = 0;
  const assertLive = () => {if (disposed) throw new Error('Character controller disposed');};
  const faceCameraImmediately = () => {
    if (!root.rotation) return;
    const current=finite(root.rotation.y);
    // CineCam yaw points from focus toward the camera; the mannequin's +Z
    // points forward, hence its facing is the camera yaw plus PI.
    root.rotation.y=current+shortestAngle(yaw+Math.PI,current);
  };
  const setPosture = (next, name) => {
    assertLive();
    if (next && !bridge.state.grounded) return false;
    if (name === 'crouch') {crouching=next; if (next) prone=false;}
    else {prone=next; if (next) crouching=false;}
    emit('posture',{crouching,prone}); return true;
  };
  function frame() {
    const move=movement(keys), cos=Math.cos(yaw), sin=Math.sin(yaw);
    return bridge.frame({x:move.x*cos+move.z*sin,z:-move.x*sin+move.z*cos},keys,yaw);
  }
  const api = {
    get physics() {return bridge;},
    get crouching() {return crouching;}, get prone() {return prone;},
    get keys() {return new Set(keys);},
    get disposed() {return disposed;},
    get cameraCoupled() {return cameraReticleLocked;},
    get cameraFirstPerson() {return cameraFirstPerson;},
    get cameraAimRay() {return cameraAimRay;},
    setCameraYaw(value) {assertLive();yaw=finite(value);},
    /** Camera mode and yaw must come from the same view: first person always
     * faces the view, third person only does so while its reticle is visible.
     * Supplying yaw alone through the legacy setCameraYaw keeps free facing. */
    setCameraView(view = {}) {
      assertLive();
      if (!view || typeof view!=='object') throw new TypeError('camera view must be an object');
      cameraFirstPerson=!!view.firstPerson;
      cameraReticleLocked=cameraFirstPerson||!!view.reticleVisible;
      const origin=view.aimOrigin,target=view.aimPoint;
      if(cameraReticleLocked&&origin&&target&&[origin.x,origin.y,origin.z,target.x,target.y,target.z].every(Number.isFinite)){
        const dx=target.x-origin.x,dy=target.y-origin.y,dz=target.z-origin.z,length=Math.hypot(dx,dy,dz);
        if(length>1e-5){
          const o=Object.freeze([origin.x,origin.y,origin.z]),p=Object.freeze([target.x,target.y,target.z]);
          const direction=Object.freeze([dx/length,dy/length,dz/length]);
          cameraAimRay=Object.freeze({origin:o,target:p,direction});
          if(Math.hypot(dx,dz)>1e-5)yaw=Math.atan2(-dx,-dz);
          else yaw=finite(view.yaw,yaw);
        }else cameraAimRay=null;
      }else {cameraAimRay=null;yaw=finite(view.yaw,yaw);}
      if (!cameraReticleLocked) {reticleWasLocked=false;reticleTurnBlend=0;}
      if (cameraFirstPerson) {
        // FPS view is rigid even with no movement, including a paused world.
        faceCameraImmediately();reticleWasLocked=true;reticleTurnBlend=0;
      }
    },
    pressKey(code) {assertLive();if(typeof code==='string')keys.add(code);},
    releaseKey(code) {if(!disposed)keys.delete(code);},
    clearKeys() {
      if(disposed)return;
      keys.clear();
      const s=bridge.state;s.moveVel.x=s.moveVel.z=s.vel.x=s.vel.z=0;s.slideT=0;
    },
    toggleCrouch() {return setPosture(!crouching,'crouch');},
    toggleProne() {return setPosture(!prone,'prone');},
    jump() {
      assertLive();bridge.ensure(root,baseY);
      const result=bridge.jump(frame(),{});
      if(result){crouching=false;prone=false;emit('posture',{crouching,prone});}
      return result;
    },
    update(dt) {
      assertLive();
      const safe=Math.max(0,Math.min(finite(dt),1/15));
      bridge.ensure(root,baseY);
      const input=frame();
      const posture=prone ? .18 : crouching ? .55 : 1;
      bridge.step(safe,input,Math.max(0,finite(speed,.6))*posture,{
        preservePosture:crouching||prone,pivotAllowed:!cameraReticleLocked,
      });
      bridge.publish(root);root.position.y=bridge.state.position.y;
      const v=bridge.state.moveVel;
      if(root.rotation) {
        const current=finite(root.rotation.y);
        if(cameraReticleLocked) {
          const diff=shortestAngle(yaw+Math.PI,current);
          // Use a short handover when the reticle reappears after a
          // freely orbiting view; afterwards the body tracks yaw immediately.
          if(cameraFirstPerson) {root.rotation.y=current+diff;reticleTurnBlend=0;}
          else {
            if(!reticleWasLocked&&Math.abs(diff)>.04)reticleTurnBlend=.16;
            if(reticleTurnBlend>0){
              reticleTurnBlend=Math.max(0,reticleTurnBlend-safe);
              root.rotation.y=current+diff*(1-Math.exp(-26*safe));
              if(Math.abs(diff)<.025)reticleTurnBlend=0;
            }else root.rotation.y=current+diff;
          }
          reticleWasLocked=true;
        } else {
          reticleWasLocked=false;reticleTurnBlend=0;
          // Preserve the pre-existing free-facing behaviour for other hosts.
          if(Math.hypot(v.x,v.z)>.12){
            const diff=shortestAngle(Math.atan2(v.x,v.z),current);
            root.rotation.y=current+diff*(1-Math.exp(-11*safe));
          }
        }
      }
      return api.snapshot();
    },
    teleport(position = [0,baseY,0]) {
      assertLive();
      if(!Array.isArray(position)||position.length!==3||!position.every(Number.isFinite)) throw new TypeError('position must be [x,y,z]');
      api.clearKeys();
      root.position.x=position[0];root.position.y=position[1];root.position.z=position[2];
      if(root.rotation)root.rotation.y=0;
      crouching=prone=false;
      // The ground plane (baseY) belongs to the world, not to the teleport
      // target: adopting position[1] as the floor makes an airborne
      // teleport (drag-drop re-possess, mid-air morph to mannequin) walk
      // on air forever. Keep the plane, place the integrator at the
      // target, and start airborne when the target is above it so
      // gravity lands the character normally.
      bridge.root=null;bridge.ensure(root,baseY);
      const s=bridge.state;
      s.position.x=position[0];s.position.z=position[2];s.position.y=position[1];
      s.vy=0;s.grounded=position[1]<=baseY+1e-6;
      if(s.grounded)s.groundY=baseY;
      emit('posture',{crouching,prone});
    },
    snapshot() {
      const s=bridge.state;
      return Object.freeze({position:Object.freeze([finite(root.position.x),finite(root.position.y),finite(root.position.z)]),
        velocity:Object.freeze([finite(s.moveVel.x+s.vel.x),finite(s.vy),finite(s.moveVel.z+s.vel.z)]),
        rotationY:finite(root.rotation?.y),grounded:!!s.grounded,crouching,prone,
        speed:Math.hypot(finite(s.moveVel.x+s.vel.x),finite(s.moveVel.z+s.vel.z))});
    },
    dispose() {if(disposed)return false;api.clearKeys();disposed=true;return true;},
  };
  bridge.ensure(root,baseY);
  return Object.freeze(api);
}
