import {createStepper,contactDepth} from './dynamics.js';
const xyz=v=>{if(v?.length!==3||!Array.from(v).every(Number.isFinite))throw new TypeError('Expected finite xyz');return Array.from(v)};
const nonnegative=x=>{if(!Number.isFinite(x)||x<0)throw new RangeError('Expected non-negative value');return x};
const sub=(a,b)=>a.map((v,k)=>v-b[k]);
const dot=(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0);
/** XPBD distance constraints. World-space metres, seconds, fixed root, unit particle masses. */
export function createChain({points,gravity=[0,-9.81,0],radius=0,damping=4,compliance=0,iterations=8,...clock}={}){
  if(!Array.isArray(points)||points.length<2||!Number.isSafeInteger(iterations)||iterations<1)throw new RangeError('Invalid chain');
  [radius,damping,compliance].forEach(nonnegative);
  const rest=points.map(xyz),p=rest.map(xyz),v=p.map(()=>[0,0,0]);
  const links=p.slice(1).map((b,i)=>{const d=sub(b,p[i]),length=Math.hypot(...d);if(!length)throw new RangeError('Zero-length link');return {length,dir:d.map(x=>x/length),lambda:0}});
  let g=xyz(gravity),colliders=[],grab=null;
  function step(h){
    const old=p.map(xyz),alpha=compliance/(h*h);
    for(let i=1;i<p.length;i++)for(let k=0;k<3;k++)p[i][k]+=h*(v[i][k]*Math.exp(-h*damping)+h*g[k]);
    for(const link of links)link.lambda=0;
    const pull=[0,0,0];
    for(let pass=0;pass<iterations;pass++){
      if(grab)for(let k=0;k<3;k++){
        const a=grab.compliance/(h*h),q=p[grab.index],dl=(grab.target[k]-q[k]-a*pull[k])/(1+a);
        q[k]+=dl;pull[k]+=dl;
      }
      for(const [i,l] of links.entries()){
        const a=p[i],b=p[i+1],d=sub(b,a),len=Math.hypot(...d),dl=(l.length-len-alpha*l.lambda)/((i?2:1)+alpha);
        l.lambda+=dl;
        for(let k=0;k<3;k++){const t=dl*(len>1e-10?d[k]/len:l.dir[k]);if(i)a[k]-=t;b[k]+=t;}
      }
      for(let i=1;i<p.length;i++)for(const c of colliders){
        const ab=sub(c.b,c.a),t=Math.max(0,Math.min(1,dot(sub(p[i],c.a),ab)/(dot(ab,ab)||1)));
        const d=sub(p[i],c.a.map((x,k)=>x+t*ab[k])),len=Math.hypot(...d),depth=contactDepth(radius+c.radius,len,c.baseline);
        if(depth>0){let n=d;if(len<1e-10)n=Math.abs(ab[0])>Math.abs(ab[2])?[-ab[1],ab[0],0]:[0,-ab[2],ab[1]];
          const size=Math.hypot(...n);for(let k=0;k<3;k++)p[i][k]+=depth*(size?n[k]/size:Number(k===0));}
      }
    }
    for(let i=1;i<p.length;i++)for(let k=0;k<3;k++)v[i][k]=(p[i][k]-old[i][k])/h;
  }
  const timer=createStepper(step,clock);
  return {advance:timer.advance,positions:()=>p.map(xyz),setGravity(value){g=xyz(value)},setRoot(value){p[0]=xyz(value)},
    setColliders(items){colliders=items.map(c=>({a:xyz(c.a),b:xyz(c.b??c.a),radius:nonnegative(c.radius),baseline:nonnegative(c.baseline??0)}))},
    grab(index,target,softness=.0001){if(!Number.isInteger(index)||index<1||index>=p.length)throw new RangeError('Invalid grab');grab={index,target:xyz(target),compliance:nonnegative(softness)}},
    release(){grab=null},reset(){timer.reset();grab=null;rest.forEach((q,i)=>{p[i]=xyz(q);v[i].fill(0)})}};
}
