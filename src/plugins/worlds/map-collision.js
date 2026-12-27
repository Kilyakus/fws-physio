/** Kinematic capsule support and obstacles for metre-based map descriptors.
 * The dynamic prop controller uses Cannon's actual static bodies instead. */
export function createMapCollision({boxes=[],ramps=[],cylinders=[]}={}) {
 return (position,radius=.28,falling=true)=>{
  const r=Number.isFinite(radius)?Math.max(0,radius):.28;let support=0;
  for(const ramp of ramps){
   if(position.x<ramp.minXM||position.x>ramp.maxXM||position.z<ramp.minZM||position.z>ramp.maxZM)continue;
   const isX=ramp.axis==='x',lo=isX?ramp.minXM:ramp.minZM,hi=isX?ramp.maxXM:ramp.maxZM;
   const t=Math.max(0,Math.min(1,((isX?position.x:position.z)-lo)/(hi-lo||1)));
   const height=ramp.hStartM+(ramp.hEndM-ramp.hStartM)*t;
   if(height<=position.y+.5)support=Math.max(support,height);
  }
  for(const box of boxes){
   const [x,y,z]=box.position??[],[hx,hy,hz]=box.halfExtents??[];
   if(![x,y,z,hx,hy,hz].every(Number.isFinite))continue;
   // Optional yaw: work in the box's local frame so a rotated collider
   // matches its visible mesh instead of protruding as an axis-aligned square.
   const rot=Number.isFinite(box.rotationY)?box.rotationY:0,cos=Math.cos(rot),sin=Math.sin(rot);
   const wx=position.x-x,wz=position.z-z;
   const dx=wx*cos-wz*sin,dz=wx*sin+wz*cos,ax=Math.abs(dx),az=Math.abs(dz),top=y+hy;
   if(ax>hx+r||az>hz+r||position.y>top+.04||position.y+1.7<y-hy)continue;
   if(!box.isWall && top<=position.y+.5 && ax<=hx+r*.5&&az<=hz+r*.5){support=Math.max(support,top);continue;}
   const overlapX=hx+r-ax,overlapZ=hz+r-az;
   let lx=dx,lz=dz;
   if(overlapX<overlapZ)lx=(dx<0?-1:1)*(hx+r);else lz=(dz<0?-1:1)*(hz+r);
   position.x=x+lx*cos+lz*sin;
   position.z=z-lx*sin+lz*cos;
  }
  for(const c of cylinders){
   const x=c.xM,z=c.zM,rr=c.radiusM+r,dx=position.x-x,dz=position.z-z,d=Math.hypot(dx,dz);
   if(![x,z,rr].every(Number.isFinite)||position.y>=(c.heightM??2)||d>=rr)continue;
   if(d>1e-6){position.x=x+dx/d*rr;position.z=z+dz/d*rr;}else position.x=x+rr;
  }
  return support;
 };
}
