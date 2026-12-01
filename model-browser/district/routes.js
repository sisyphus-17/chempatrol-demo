import {roadCoordinate} from './land.js';

export const mod=(n,d)=>(n%d+d)%d;
export const clamp=(n,a=0,b=1)=>Math.min(b,Math.max(a,n));
export function smooth(n){const u=clamp(n);return u*u*(3-2*u)}

export function curve(THREE,points){
  const clean=points.filter((p,i)=>!i||Math.hypot(p[0]-points[i-1][0],p[1]-points[i-1][1])>.025);
  const spline=new THREE.CatmullRomCurve3(clean.map(([x,z])=>new THREE.Vector3(x,0,z)),false,'centripetal');
  spline.arcLengthDivisions=Math.max(180,clean.length*14);
  const length=spline.getLength(),steps=Math.max(10,Math.ceil(length/.56)),positions=spline.getSpacedPoints(steps);
  return {length,at(distance){
    const u=clamp(distance/length)*steps,i=Math.min(steps-1,Math.floor(u)),t=u-i,a=positions[i],b=positions[i+1];
    return {x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,yaw:Math.atan2(a.z-b.z,b.x-a.x)};
  }};
}
export function journey(legs){
  let seconds=0,wheels=0;
  for(const leg of legs){
    leg.start=seconds;leg.wheelStart=wheels;
    if(leg.path){
      const L=leg.path.length,V=leg.speed;
      leg.ramp=Math.min(V/1.55,L/V);leg.duration=L/V+leg.ramp;
      wheels+=L*(leg.gear??1);
    }
    seconds+=leg.duration;leg.end=seconds;
  }
  return {seconds,legs,at(time){
    const q=mod(time,seconds),leg=legs.find(l=>q<l.end)||legs.at(-1),t=q-leg.start;
    if(!leg.path)return {...leg.pose,leg:leg.name,elapsed:t,duration:leg.duration,speed:0,roll:leg.wheelStart};
    const {duration:T,ramp:r,speed:v}=leg,acc=v/r;
    const dist=t<r?.5*acc*t*t:t>T-r?leg.path.length-.5*acc*(T-t)**2:v*(t-r*.5);
    const pose=leg.path.at(dist),gear=leg.gear??1;
    if(gear<0)pose.yaw+=Math.PI;
    return {...pose,leg:leg.name,elapsed:t,duration:T,speed:Math.min(v,acc*t,acc*(T-t))*gear,roll:leg.wheelStart+dist*gear};
  }};
}
function line(start,end,every,fn){
  const count=Math.ceil(Math.abs(end-start)/every);return Array.from({length:count+1},(_,i)=>fn(start+(end-start)*i/count));
}
export function frontageRoute(api) {
  const {frontage,roadLine,ribbon,finish}=api;
  const at=x=>roadCoordinate(frontage,x,'x').z;
  const west=-354,east=303,lane=3.16,radius=12.4;
  const stopX=-78.6,stopZ=at(stopX)-8.19;
  const inbound=x=>[x,at(x)-lane-(8.19-lane)*smooth(Math.min((x+123)/30,(-34-x)/29))];
  const straight=x=>[x,at(x)+lane];
  // Two swept return pockets on the far shoulder allow a full-sized bus to turn without reversing.
  function turn(westEnd){
    const cx=westEnd?west:east,sign=westEnd?-1:1;
    const points=Array.from({length:19},(_,i)=>{
      const t=Math.PI*i/18,x=cx+sign*radius*Math.sin(t);
      return [x,at(cx)+sign*lane+radius*(1-Math.cos(t))];
    });
    for(let i=1;i<=10;i++){
      const u=i/10,x=cx-sign*u*44;
      points.push([x,at(x)-sign*lane+(2*radius+2*sign*lane)*(1-smooth(u))]);
    }
    const strip=roadLine(points);
    const road=ribbon(strip,5.9,0,-.236,finish('#505452'));
    road.name=westEnd?'West turning pocket':'East turning pocket';
    for(const side of [-1,1])ribbon(strip,.13,side*2.65,-.208,api.offwhite,(x,z)=>Math.abs(z-at(x))>7.4);
    return points;
  }
  const left=turn(true),right=turn(false);
  function tour(bus){
    const westbound=bus?inbound:x=>[x,at(x)-lane];
    const coords=[...line(stopX,west,7,westbound),...left.slice(1),
      ...line(west+44,east,9,straight).slice(1),...right.slice(1),
      ...line(east-44,stopX,6,westbound).slice(1)];
    return curve(api.T,coords);
  }
  const outbound=tour(true),plain=tour(false),pose=outbound.at(0);
  const bus=journey([{name:'boarding',pose,duration:16},{name:'route',path:outbound,speed:6.3}]);
  let vanStart=0,nearest=Infinity;
  for(let d=0;d<plain.length;d+=1){
    const v=plain.at(d);if(Math.cos(v.yaw)<.85)continue;
    const gap=Math.hypot(v.x+114,v.z-at(-114)-lane);
    if(gap<nearest){nearest=gap;vanStart=d}
  }
  return {bus,plain,stopX,stopZ,busTime:t=>t-5.6,vanDistance:t=>mod(vanStart+t*plain.length/bus.seconds,plain.length),at};
}
export function freightRoute(api,west){
  const drive=(name,points,speed,gear=1)=>({name,path:curve(api.T,points),speed,gear});
  const roadX=x=>roadCoordinate(api.back,x,'x').z;
  const A=west?{x:71,gate:57,neck:57,face:-346}:{x:116,gate:105,neck:105,face:-346};
  const B=west?{x:-257.3,gate:-270,neck:-272,face:-337.5}:{x:214.6,gate:259,neck:257,face:-365};
  const length=west?10.7:10.1, direction=Math.sign(B.gate-A.gate);
  const dock=n=>({x:n.x,z:n.face+length*.5+.87,yaw:-Math.PI/2});
  const longitudinal=(x,sign)=>[x,roadX(x)+sign*2.10];
  function trip(a,b,sign,label){
    const start=dock(a),s=Math.sign(b.x-b.neck),staging=b.x+s*14,neckZ=b.face+17.4;
    const side=Math.sign(a.neck-a.x);
    const gateZ=roadX(a.gate),entry=roadX(b.gate),terminal=[staging,neckZ];
    const points=[[start.x,start.z],[a.x,start.z+2.75],[a.x+side*2.2,a.face+14.1],
      [a.x+side*Math.min(6.2,Math.abs(a.neck-a.x)*.38),a.face+16.3],[a.neck-side*Math.min(5.7,Math.abs(a.neck-a.x)*.35),a.face+16.65],[a.neck-side*1.7,a.face+18.3],
      [a.neck,a.face+21],[a.gate,gateZ-8.4],[a.gate+sign*1.4,gateZ-4.4],
      ...line(a.gate+sign*8,b.gate-sign*8,14,x=>longitudinal(x,sign)),
      [b.gate-sign*2.3,entry+sign*2.1-2.6],[b.gate,entry-7.1],
      [b.neck,Math.min(entry-9.7,neckZ+6.0)],[b.neck+s*2.3,neckZ+2.4],[b.neck+s*7.1,neckZ],
      [staging-s*3.4,neckZ],terminal];
    const high=drive(label+'-road',points,5.1);
    const reverse=drive(label+'-reverse',[terminal,[staging-s*3.1,neckZ],[b.x+s*4.0,neckZ-2.5],
      [b.x+.27*s,b.face+10],[b.x,b.face+8],[b.x,dock(b).z]],1.65,-1);
    return [high,{name:'shift',pose:high.path.at(high.path.length),duration:1.0},reverse];
  }
  const legs=[{name:'central',pose:dock(A),duration:25},...trip(A,B,direction,'outer'),
    {name:'outer',pose:dock(B),duration:17},...trip(B,A,-direction,'central')];
  const route=journey(legs);
  const outerStop=legs.find(l=>l.name==='outer').start;
  return {route,length,outerStop};
}
export function roadHeight(x,z){
  if(z>80)return -.221;
  if(x>27&&x<178)return -.22-.057*smooth((-z-304)/9);
  const apron= x<0?-315.5:-342.5;
  return -.218+.118*smooth((apron+5-z)/6.5);
}
