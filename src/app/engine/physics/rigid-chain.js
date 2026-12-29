import {World,Body,Box,Plane,Vec3,PointToPointConstraint,HingeConstraint,SAPBroadphase} from 'cannon-es';
import {Quaternion,Vector3,Euler,Matrix3} from 'three';
// Y-up metres. Descriptors in topological order. Body origins at segment COM,
// joint anchors in the local frame of the respective rigid body.
export function rigidChain(spec,ground,{hz=120,iterations=12}={}){
 if(!Number.isFinite(ground)||!Number.isInteger(hz)||hz<30||hz>480||!Number.isInteger(iterations)||iterations<1||iterations>128)throw RangeError("solver configuration");
 const world=new World({gravity:new Vec3(0,-9.81,0)}), links=[], byName=Object.create(null);
 world.broadphase=new SAPBroadphase(world);world.solver.iterations=iterations;
 Object.assign(world.defaultContactMaterial,{friction:.62,restitution:0,contactEquationStiffness:2e6,contactEquationRelaxation:4});
 const floor=new Body({shape:new Plane(),collisionFilterGroup:2});floor.position.y=ground;floor.quaternion.setFromEuler(-Math.PI/2,0,0);world.addBody(floor);
 const v=new Vector3(),u=new Vector3(),inv=new Quaternion(),error=new Quaternion(),angles=new Euler();
 for(const d of spec){
  if(!(d.mass>0)||byName[d.name]||d.parent&&!byName[d.parent])throw RangeError(d.name);
  const parent=byName[d.parent],center=new Vector3(...d.center),q=d.rotation.clone();
  const body=new Body({mass:d.mass,shape:new Box(new Vec3(...d.half)),angularDamping:.63,linearDamping:.13,collisionFilterMask:d.mask??2,collisionFilterGroup:d.group??1});
  body.quaternion.copy(q);body.position.copy(v.copy(center).applyQuaternion(q).add(d.origin));world.addBody(body);
  const l={...d,body,parent,center,q,local:new Quaternion(),target:new Quaternion(),contact:0,peak:0,load:0,hit:0,pre:new Vector3(),normal:new Vector3(),origin:d.origin.clone()};
  links.push(l);byName[d.name]=l;body.link=l;
  if(!parent)continue;
  const a=parent.body,pa=new Vec3(),pb=new Vec3();a.pointToLocalFrame(new Vec3().copy(d.origin),pa);body.pointToLocalFrame(new Vec3().copy(d.origin),pb);
  l.anchor=pa;
  const axis=d.axis&&new Vec3(...d.axis);
  const joint=axis?new HingeConstraint(a,body,{pivotA:pa,pivotB:pb,axisA:axis,axisB:axis,collideConnected:false}):new PointToPointConstraint(a,pa,body,pb);
  joint.collideConnected=false;world.addConstraint(joint);
  l.omega=new Vector3();l.inertia=new Vector3();
  for(const k of ['x','y','z'])l.inertia[k]=1/(a.invInertia[k]+body.invInertia[k]);
 }
 function block(center,half,rotation){const b=new Body({shape:new Box(new Vec3(...half)),collisionFilterGroup:2});b.position.copy(center);if(rotation)b.quaternion.copy(rotation);world.addBody(b);return b}
 function read(){for(const l of links){l.q.copy(l.body.quaternion);l.origin.copy(l.center).applyQuaternion(l.q).negate().add(l.body.position);
  if(l.parent)l.local.copy(l.parent.q).invert().multiply(l.q);else l.local.copy(l.q);
 }}
 read();let debt=0;const h=1/hz;
 const tensor=new Matrix3();
 function drive(l,tone){
  const a=l.parent.body,b=l.body;
  inv.copy(l.parent.q).invert();l.omega.subVectors(b.angularVelocity,a.angularVelocity).applyQuaternion(inv);
  error.copy(l.target).multiply(inv.copy(l.local).invert());
  const w=(l.frequency??32)*Math.sqrt(tone),gain=2*w*w*(error.w<0?-1:1);
  v.set(error.x,error.y,error.z).multiplyScalar(gain).addScaledVector(l.omega,-(2+1.65*w));
  // Passive end stops still work when all voluntary torque disappears.
  angles.setFromQuaternion(l.rest?inv.copy(l.local).multiply(l.rest):l.local,l.order??'XYZ');
  for(let i=0;i<3;i++){const k='xyz'[i],x=angles[k],lo=l.bounds[2*i],hi=l.bounds[2*i+1];
   const delta=Math.max(lo,Math.min(hi,x))-x;
   if(delta)v[k]+=delta*6400-l.omega[k]*95;
  }
  // Sum world inverse inertias before solving for the equal/opposite torque.
  // A thin forearm's axial inertia can be orders smaller than its bend inertia.
  const ae=a.invInertiaWorld.elements,be=b.invInertiaWorld.elements;
  for(let i=0;i<9;i++)tensor.elements[i]=ae[i]+be[i];
  v.clampLength(0,1800).applyQuaternion(l.parent.q).applyMatrix3(tensor.invert()).clampLength(0,l.maxTorque??90);
  b.torque.vadd(v,b.torque);a.torque.vsub(v,a.torque);
 }
 function step(dt,tone,control,after){
  if(!(dt>=0&&dt<=.101&&tone>=0&&tone<=1))throw RangeError('dt / tone');
  debt+=dt;
  while(debt+1e-10>=h){debt-=h;control(byName,h);
   for(const l of links){l.pre.copy(l.body.velocity);if(l.parent)drive(l,tone);l.load=l.hit=l.contact=0}
   world.step(h);
   for(const {body} of links){const w=body.angularVelocity,speed=w.length();if(speed>15)w.scale(15/speed,w)}
   for(const c of world.contacts){const l=c.bi.link||c.bj.link;if(!l||c.bi.link&&c.bj.link)continue;
    u.copy(c.ni).multiplyScalar(c.bi===l.body?-1:1);if(u.y<.5)continue;
    const f=Math.max(0,c.multiplier);l.load+=f;l.contact++;l.normal.copy(u);l.hit=Math.max(l.hit,-l.pre.dot(u));l.peak=Math.max(l.peak,l.load);
   }
   read();
   // Hard anatomical stops after contact resolution. Reconstruct around the
   // proximal anchor, never rotate a long bone around its centre in place.
   for(const l of links){if(!l.parent)continue;
    const p=l.parent,b=l.body;
    angles.setFromQuaternion(l.rest?inv.copy(l.local).multiply(l.rest):l.local,l.order??'XYZ');
    for(let i=0;i<3;i++){
     const k='xyz'[i];angles[k]=Math.max(l.bounds[2*i],Math.min(l.bounds[2*i+1],angles[k]));
    }
    l.local.setFromEuler(angles);if(l.rest)l.local.multiply(inv.copy(l.rest).invert());
    error.multiplyQuaternions(p.q,l.local);
    if(Math.abs(error.dot(l.q))>.999999)continue;
    l.q.slerp(error,.42);b.quaternion.copy(l.q);
    b.angularVelocity.scale(.86,b.angularVelocity);
    u.copy(l.center).applyQuaternion(l.q).add(l.origin);
    b.position.copy(v.copy(b.position).lerp(u,.28));
    l.origin.copy(l.center).applyQuaternion(l.q).negate().add(b.position);
    b.aabbNeedsUpdate=true;b.updateInertiaWorld(true);
   }
   after?.(byName,h);
  }
 }
 return {world,links,byName,step,block};
}
