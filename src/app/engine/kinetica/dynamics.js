/** Mutable xyz vectors, independent of DOM, rendering and world axes. */
export function advanceSpring(position,velocity,target,k,damping,dt) {
  for(const axis of ['x','y','z']) {
    const force=(target[axis]-position[axis])*k-velocity[axis]*damping;
    velocity[axis]+=force*dt;
    position[axis]+=velocity[axis]*dt;
  }
  return position;
}
export function contactDepth(radius,distance,baseline=0){return radius-distance-baseline;}
export function createStepper(step,{hz=120,maxSteps=8}={}){
  if(typeof step!=='function'||!Number.isFinite(hz)||hz<=0||!Number.isSafeInteger(maxSteps)||maxSteps<1)throw new RangeError('Invalid fixed-step settings');
  const h=1/hz;let carry=0;
  return {reset(){carry=0},advance(dt){
    if(!Number.isFinite(dt)||dt<0)throw new RangeError('Expected non-negative seconds');
    carry=Math.min(carry+dt,h*maxSteps);
    const count=Math.min(maxSteps,Math.floor(carry/h+1e-10));
    for(let i=0;i<count;i++)step(h);
    carry=Math.max(0,carry-count*h);return count;
  }};
}
