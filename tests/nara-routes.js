// Adapted from Nara Motion src/app/routes.js (Apache-2.0, licenses/nara).
// Physio world axes, normalized diagonals, no weapon actions.
const eight=[[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1],[1,0],[1,1]];
const routes=[
 ['crouch','Присед и старт',10.5,t=>[t>=1&&t<8.8,t>=3&&t<6?1.05:0]],
 ['crouch-eight-ways','Восемь направлений',17.5,t=>[t<17,t>=1&&t<17?1.05:0,0,eight[Math.floor((t-1)/2)]]],
 ['crouch-walking','Присед на ходу',8,t=>[t>=1.5&&t<4,t<6.5?1.36:0]],
 ['crouch-running','Из бега в присед',8,t=>[t>=1.8&&t<4.2,t<1.8?4.6:t<4.2?1.8:t<6.5?4.6:0]],
 ['crouch-turn','Разворот и возврат',7,t=>[true,0,t<1.2?0:t<3.2?1.35*(t-1.2):t<4?2.7:t<5.8?2.7-1.5*(t-4):0]],
 ['kneel','Доворот на колене',8,t=>[t>=2,0,.13*(1-Math.cos(Math.PI*Math.max(0,Math.min(1,(t-4.9)/.85))))]]
];
export default routes.map(([id,name,duration,command])=>({id,name,duration,command}));
export function advance(f,route,t,dt){
 const [crouching,speed,yaw=0,[x,z]=[0,1]]=route.command(t),v=speed/Math.hypot(x,z);
 f.root.rotation.y=yaw;f.root.position.x+=x*v*dt;f.root.position.z+=z*v*dt;
 Object.assign(f.state.position,{x:f.root.position.x,z:f.root.position.z});Object.assign(f.state.moveVel,{x:x*v,z:z*v});
 f.animator.update(dt,f.state,{crouching,running:speed>2});
}
