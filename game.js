
(() => {
const canvas=document.getElementById("game"),ctx=canvas.getContext("2d"),$=s=>document.querySelector(s);
const ui={
  hud:$("#hud"),dockHud:$("#dockHud"),handled:$("#handled"),score:$("#score"),timeLabel:$("#timeLabel"),
  trafficLabel:$("#trafficLabel"),dockA:$("#dockA"),dockB:$("#dockB"),dockC:$("#dockC"),
  soundBtn:$("#soundBtn"),pauseBtn:$("#pauseBtn"),toast:$("#toast"),warning:$("#warning"),
  menu:$("#menu"),intro:$("#intro"),introStatus:$("#introStatus"),paused:$("#paused"),gameOver:$("#gameOver"),
  playBtn:$("#playBtn"),bestScore:$("#bestScore"),resumeBtn:$("#resumeBtn"),quitBtn:$("#quitBtn"),
  incidentText:$("#incidentText"),finalScore:$("#finalScore"),finalHandled:$("#finalHandled"),
  bestRun:$("#bestRun"),newBest:$("#newBest"),againBtn:$("#againBtn"),menuBtn:$("#menuBtn")
};

let W=innerWidth,H=innerHeight,dpr=Math.min(devicePixelRatio||1,2);
let running=false,paused=false,introMode=false,introT=0,last=0,worldT=0,spawnTimer=0,nextId=1;
let audioCtx=null,masterGain=null,soundOn=localStorage.getItem("garda_sound")!=="off";
let vessels=[],wakeParticles=[],ripples=[],selected=null,drawing=false,currentDraw=[],warningPair=null,shake=0;
let best=+localStorage.getItem("garda_best")||0;
const state={score:0,handled:0,gameMinutes:600,trafficLevel:0};

function resize(){
  W=innerWidth;H=innerHeight;dpr=Math.min(devicePixelRatio||1,2);
  canvas.width=W*dpr;canvas.height=H*dpr;canvas.style.width=W+"px";canvas.style.height=H+"px";
  ctx.setTransform(dpr,0,0,dpr,0,0);
  buildMap();
}
addEventListener("resize",resize);

function rnd(a,b){return a+Math.random()*(b-a)}
function clamp(v,a,b){return Math.max(a,Math.min(b,v))}
function lerp(a,b,t){return a+(b-a)*t}
function dist(a,b){return Math.hypot(a.x-b.x,a.y-b.y)}
function toast(t){ui.toast.textContent=t;ui.toast.classList.remove("pop");void ui.toast.offsetWidth;ui.toast.classList.add("pop")}

// ---------------- AUDIO ----------------
function initAudio(){
  if(!soundOn)return;
  if(!audioCtx){
    audioCtx=new(window.AudioContext||window.webkitAudioContext)();
    masterGain=audioCtx.createGain();masterGain.gain.value=.36;masterGain.connect(audioCtx.destination);
  }
  if(audioCtx.state==="suspended")audioCtx.resume()
}
function oneShot(freq,d=.08,type="sine",gain=.04,delay=0){
  if(!soundOn)return;initAudio();
  const t=audioCtx.currentTime+delay,o=audioCtx.createOscillator(),g=audioCtx.createGain();
  o.type=type;o.frequency.setValueAtTime(freq,t);g.gain.setValueAtTime(gain,t);
  g.gain.exponentialRampToValueAtTime(.0001,t+d);o.connect(g).connect(masterGain);o.start(t);o.stop(t+d)
}
function noiseShot(d=.18,gain=.05,cut=1500){
  if(!soundOn)return;initAudio();
  const sr=audioCtx.sampleRate,b=audioCtx.createBuffer(1,sr*d,sr),data=b.getChannelData(0);
  for(let i=0;i<data.length;i++)data[i]=(Math.random()*2-1)*(1-i/data.length);
  const src=audioCtx.createBufferSource(),g=audioCtx.createGain(),f=audioCtx.createBiquadFilter();
  src.buffer=b;g.gain.value=gain;f.type="lowpass";f.frequency.value=cut;src.connect(f).connect(g).connect(masterGain);src.start()
}
function sfxSelect(){oneShot(540,.045,"sine",.025);oneShot(790,.05,"sine",.018,.03)}
function sfxDock(){oneShot(460,.05,"square",.025);oneShot(700,.08,"sine",.03,.055)}
function sfxHorn(v){
  const f=v.type.key==="ferry"?120:v.type.key==="cruiser"?105:v.type.key==="taxi"?220:180;
  oneShot(f,.35,"sawtooth",.04);oneShot(f*1.5,.25,"sine",.018,.04)
}
function sfxCrash(){oneShot(72,.28,"sawtooth",.11);noiseShot(.42,.10,900);oneShot(190,.12,"square",.04,.03)}
function createEngine(v){
  if(!soundOn)return;initAudio();
  const osc=audioCtx.createOscillator(),g=audioCtx.createGain(),pan=audioCtx.createStereoPanner?audioCtx.createStereoPanner():null;
  osc.type=v.type.engineWave;
  osc.frequency.value=v.type.engineHz;
  g.gain.value=0;
  if(pan){osc.connect(g).connect(pan).connect(masterGain)}else{osc.connect(g).connect(masterGain)}
  osc.start();
  v.audio={osc,g,pan}
}
function destroyEngine(v){
  if(v.audio){try{v.audio.g.gain.setTargetAtTime(0,audioCtx.currentTime,.03);v.audio.osc.stop(audioCtx.currentTime+.12)}catch(e){}v.audio=null}
}
function updateEngine(v){
  if(!soundOn||!v.audio||!audioCtx)return;
  const screenPan=clamp((v.x/W)*2-1,-1,1);
  if(v.audio.pan)v.audio.pan.pan.setTargetAtTime(screenPan,audioCtx.currentTime,.08);
  const targetGain=(v.state==="docked"?0.004:v.type.engineGain)*(0.45+0.55*(v.speed/v.type.maxSpeed));
  v.audio.g.gain.setTargetAtTime(targetGain,audioCtx.currentTime,.09);
  v.audio.osc.frequency.setTargetAtTime(v.type.engineHz*(.78+.34*(v.speed/v.type.maxSpeed)),audioCtx.currentTime,.08)
}
function rebuildAudio(){
  for(const v of vessels){destroyEngine(v);if(soundOn)createEngine(v)}
}

// ---------------- MAP ----------------
let peninsula=[],mainland=[],landPath=null,docks={};
function P(nx,ny){return{x:nx*W,y:ny*H}}
function buildMap(){
  // More zoomed-out stylised Sirmione. The land occupies less of the screen,
  // leaving wider water lanes on both sides and more room south of the peninsula.
  peninsula=[
    P(.482,.215),P(.518,.215),P(.537,.232),P(.543,.268),P(.536,.310),P(.548,.352),
    P(.541,.400),P(.557,.448),P(.550,.498),P(.568,.548),P(.561,.598),P(.578,.648),
    P(.565,.698),P(.548,.742),P(.536,.792),P(.507,.842),P(.478,.828),P(.457,.790),
    P(.445,.742),P(.454,.692),P(.443,.642),P(.457,.590),P(.446,.540),P(.462,.490),
    P(.452,.440),P(.466,.390),P(.458,.342),P(.470,.294),P(.465,.250)
  ];

  // Mainland across the top, joined to the neck of the peninsula.
  mainland=[
    P(0,0),P(1,0),P(1,.115),P(.78,.122),P(.67,.132),P(.585,.143),
    P(.535,.158),P(.518,.218),P(.482,.218),P(.465,.158),
    P(.415,.143),P(.33,.132),P(.22,.122),P(0,.115)
  ];

  const scale=Math.min(W,H);
  docks={
    A:{id:"A",name:"FERRY TERMINAL",x:W*.407,y:H*.642,angle:Math.PI,capacity:1,occupied:null,queue:[],radius:scale*.038},
    B:{id:"B",name:"OLD PORT",x:W*.575,y:H*.525,angle:0,capacity:1,occupied:null,queue:[],radius:scale*.035},
    C:{id:"C",name:"MARINA",x:W*.435,y:H*.760,angle:Math.PI*.94,capacity:1,occupied:null,queue:[],radius:scale*.036}
  };
}
function pointInPolygon(poly,x,y){
  let inside=false;
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){
    const xi=poly[i].x,yi=poly[i].y,xj=poly[j].x,yj=poly[j].y;
    const intersect=((yi>y)!=(yj>y))&&(x<(xj-xi)*(y-yi)/(yj-yi+1e-9)+xi);
    if(intersect)inside=!inside;
  }
  return inside;
}
function pointInLand(x,y){
  return pointInPolygon(peninsula,x,y) || pointInPolygon(mainland,x,y);
}
function drawWater(){
  const g=ctx.createLinearGradient(0,0,W,H);g.addColorStop(0,"#0b5c7b");g.addColorStop(.55,"#0b7892");g.addColorStop(1,"#07556e");
  ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
  // soft moving wave texture
  ctx.lineWidth=1;
  for(let i=0;i<18;i++){
    const y=(i/18)*H+Math.sin(worldT*.25+i)*8;
    ctx.strokeStyle=`rgba(210,247,255,${0.018+(i%3)*.009})`;
    ctx.beginPath();
    for(let x=-20;x<W+20;x+=22){
      const yy=y+Math.sin(x*.018+worldT*.5+i)*3;
      if(x<0)ctx.moveTo(x,yy);else ctx.lineTo(x,yy)
    }
    ctx.stroke()
  }
}
function fillLandPolygon(poly,fill,strokeWidth=7){
  ctx.beginPath();ctx.moveTo(poly[0].x,poly[0].y);
  for(let i=1;i<poly.length;i++)ctx.lineTo(poly[i].x,poly[i].y);
  ctx.closePath();ctx.lineJoin="round";ctx.lineWidth=strokeWidth;
  ctx.strokeStyle="rgba(226,232,194,.42)";ctx.stroke();ctx.fillStyle=fill;ctx.fill();
}
function drawLand(){
  if(!peninsula.length || !mainland.length) buildMap();
  ctx.save();

  // Mainland first, then the peninsula/isthmus on top so they read as one land mass.
  fillLandPolygon(mainland,"#789768",8);
  fillLandPolygon(peninsula,"#6d8e5c",8);

  // Mainland details: road, buildings and shoreline greenery.
  ctx.fillStyle="#55784f";
  for(let i=0;i<18;i++){
    const x=(.06+(i%9)*.105)*W,y=(.055+Math.floor(i/9)*.055)*H;
    ctx.beginPath();ctx.arc(x,y,5+(i%3),0,Math.PI*2);ctx.fill();
  }
  ctx.strokeStyle="#d3c8aa";ctx.lineWidth=5;
  ctx.beginPath();ctx.moveTo(W*.08,H*.09);ctx.bezierCurveTo(W*.28,H*.10,W*.41,H*.12,W*.49,H*.19);ctx.stroke();

  // Vegetation down the peninsula.
  for(let i=0;i<30;i++){
    const t=i/29, x=W*(.49+.045*Math.sin(i*2.2)), y=H*(.22+t*.64);
    if(pointInPolygon(peninsula,x,y)){
      ctx.fillStyle=i%2?"#52794d":"#446d46";ctx.beginPath();ctx.arc(x,y,5+(i%3),0,Math.PI*2);ctx.fill();
    }
  }

  // Old town / castle.
  const town=P(.51,.61);
  for(let i=0;i<18;i++){
    const a=i*2.3,rad=8+(i%4)*5,x=town.x+Math.cos(a)*rad,y=town.y+Math.sin(a)*rad;
    ctx.save();ctx.translate(x,y);ctx.rotate((i%5)*.17);
    ctx.fillStyle=i%3===0?"#e8d1a1":"#d8b882";ctx.fillRect(-5,-4,10,8);
    ctx.fillStyle="#a85d42";ctx.fillRect(-5,-5,10,3);ctx.restore();
  }
  ctx.fillStyle="#b59a72";ctx.fillRect(town.x-11,town.y+10,22,16);
  ctx.fillRect(town.x-14,town.y+7,7,9);ctx.fillRect(town.x+7,town.y+7,7,9);

  // Road down the peninsula connects visibly to the mainland road.
  ctx.strokeStyle="#d0c8a8";ctx.lineWidth=4;
  ctx.beginPath();ctx.moveTo(W*.49,H*.18);
  ctx.bezierCurveTo(W*.50,H*.34,W*.49,H*.51,W*.51,H*.61);
  ctx.bezierCurveTo(W*.50,H*.70,W*.49,H*.80,W*.50,H*.91);ctx.stroke();

  ctx.restore();
}
function drawDock(d){
  ctx.save();ctx.translate(d.x,d.y);ctx.rotate(d.angle);
  ctx.fillStyle="#d3c3a4";ctx.fillRect(-4,-22,8,44);ctx.fillRect(-4,-22,27,6);ctx.fillRect(-4,16,27,6);
  ctx.fillStyle="#f4f1df";ctx.beginPath();ctx.arc(17,0,12,0,Math.PI*2);ctx.fill();
  ctx.fillStyle="#173e4c";ctx.font="1000 11px sans-serif";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText(d.id,17,0);ctx.restore()
}
function drawMap(){
  drawWater();drawLand();Object.values(docks).forEach(drawDock);
  // tiny Garda labels / ambience
  ctx.fillStyle="rgba(237,248,250,.34)";ctx.font="800 10px sans-serif";ctx.textAlign="left";
  ctx.fillText("LAKE GARDA",12,H*.52);
  ctx.fillStyle="rgba(255,245,218,.50)";ctx.fillText("SIRMIONE",W*.455,H*.50)
}

// ---------------- BOATS ----------------
const TYPES=[
  {key:"ferry",name:"PASSENGER FERRY",color:"#f5f2e4",accent:"#3d6f8d",length:34,width:12,maxSpeed:48,turnRate:.72,accel:22,collision:17,docks:["A"],passengers:[90,180],score:800,engineHz:82,engineWave:"sawtooth",engineGain:.025},
  {key:"cruiser",name:"LAKE CRUISER",color:"#fff7e4",accent:"#c65445",length:31,width:11,maxSpeed:55,turnRate:.85,accel:25,collision:16,docks:["A","B"],passengers:[60,140],score:700,engineHz:94,engineWave:"triangle",engineGain:.022},
  {key:"taxi",name:"WATER TAXI",color:"#202d32",accent:"#d9b55c",length:19,width:7,maxSpeed:84,turnRate:1.55,accel:45,collision:10,docks:["B","C"],passengers:[4,10],score:450,engineHz:155,engineWave:"sawtooth",engineGain:.018},
  {key:"speed",name:"SPEEDBOAT",color:"#eeeae0",accent:"#e44949",length:17,width:6,maxSpeed:105,turnRate:2.0,accel:60,collision:9,docks:["C"],passengers:[2,7],score:500,engineHz:220,engineWave:"sawtooth",engineGain:.018},
  {key:"yacht",name:"MOTOR YACHT",color:"#f4f1e9",accent:"#3a4f5e",length:23,width:8,maxSpeed:63,turnRate:1.15,accel:30,collision:12,docks:["C","B"],passengers:[4,14],score:520,engineHz:118,engineWave:"triangle",engineGain:.017},
  {key:"sail",name:"SAILING YACHT",color:"#f8f5e9",accent:"#eee4c0",length:21,width:6,maxSpeed:38,turnRate:1.3,accel:16,collision:11,docks:["C"],passengers:[2,8],score:550,engineHz:58,engineWave:"sine",engineGain:.006}
];
const vesselNames=["GARDA STAR","SIRENA","BENACO","SCALIGERO","LIMONE","VERONA","RIVA","BARDOLINO","MISTRAL","AZZURRA","LAGO UNO","CATULLO"];

function rawEntryPoint(){
  const options=["left","right","bottom","topLeft","topRight"];
  const edge=options[Math.floor(Math.random()*options.length)],m=34;
  if(edge==="topLeft")return{x:rnd(m,W*.35),y:-m,heading:Math.PI/2};
  if(edge==="topRight")return{x:rnd(W*.65,W-m),y:-m,heading:Math.PI/2};
  if(edge==="right")return{x:W+m,y:rnd(H*.19,H*.91),heading:Math.PI};
  if(edge==="bottom")return{x:rnd(m,W-m),y:H+m,heading:-Math.PI/2};
  return{x:-m,y:rnd(H*.19,H*.91),heading:0};
}
function entryPoint(){
  // Avoid putting a fresh boat directly beside another vessel.
  for(let tries=0;tries<28;tries++){
    const e=rawEntryPoint();
    let safe=true;
    for(const v of vessels){
      if(v.remove)continue;
      if(Math.hypot(e.x-v.x,e.y-v.y)<Math.max(120,Math.min(W,H)*.20)){safe=false;break}
    }
    if(safe)return e;
  }
  return rawEntryPoint();
}
function chooseType(){
  const lvl=state.trafficLevel;
  const weights=lvl<2?[.27,.18,.16,.12,.14,.13]:lvl<4?[.18,.19,.18,.18,.15,.12]:[.13,.18,.18,.24,.16,.11];
  let r=Math.random(),sum=0;for(let i=0;i<TYPES.length;i++){sum+=weights[i];if(r<=sum)return TYPES[i]}return TYPES[0]
}
function spawnVessel(){
  const type=chooseType(),e=entryPoint(),dock=type.docks[Math.floor(Math.random()*type.docks.length)];
  const v={
    id:nextId++,name:vesselNames[Math.floor(Math.random()*vesselNames.length)]+" "+Math.floor(rnd(1,99)),
    type,x:e.x,y:e.y,heading:e.heading,speed:type.maxSpeed*.72,targetSpeed:type.maxSpeed*.72,
    route:[],routeIndex:0,selected:false,destination:dock,state:"inbound",dockTimer:0,departing:false,
    passengers:Math.floor(rnd(type.passengers[0],type.passengers[1]+1)),audio:null,horned:false,perfect:true,
    spawnGrace:2.4,userRouted:false,shoreWarn:0
  };
  // Safe automatic entry lane. It only brings the vessel just inside the
  // playable water, then the boat slows down until the player gives it a route.
  let staging;
  if(v.y<0) staging={x:clamp(v.x,35,W-35),y:H*.19};
  else if(v.y>H) staging={x:clamp(v.x,35,W-35),y:H*.89};
  else if(v.x<0) staging={x:W*.10,y:clamp(v.y,H*.20,H*.88)};
  else staging={x:W*.90,y:clamp(v.y,H*.20,H*.88)};
  if(pointInLand(staging.x,staging.y)){
    staging = v.x<W/2 ? {x:W*.14,y:H*.40} : {x:W*.86,y:H*.40};
  }
  v.route=[{x:v.x,y:v.y},staging];
  v.routeIndex=1;
  vessels.push(v);if(soundOn)createEngine(v);
  if(Math.random()<.23){setTimeout(()=>{if(running&&!paused&&vessels.includes(v))sfxHorn(v)},350+rnd(0,900))}
  return v
}
function nearestPointIndex(route,x,y){
  let bi=0,bd=Infinity;for(let i=0;i<route.length;i++){const d=Math.hypot(route[i].x-x,route[i].y-y);if(d<bd){bd=d;bi=i}}return bi
}
function smoothPath(points){
  if(points.length<2)return points.slice();

  // Resample the finger stroke at a regular spacing. This keeps the route
  // faithful to what the player drew instead of heavily cutting corners.
  const filtered=[points[0]];
  for(let i=1;i<points.length;i++){
    if(dist(points[i],filtered[filtered.length-1])>=5)filtered.push(points[i]);
  }
  if(filtered.length<2)return filtered;

  const spacing=10;
  const out=[filtered[0]];
  let carry=0;
  for(let i=1;i<filtered.length;i++){
    let a={...filtered[i-1]}, b=filtered[i];
    let seg=Math.hypot(b.x-a.x,b.y-a.y);
    while(seg+carry>=spacing){
      const need=spacing-carry,t=need/seg;
      a={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};
      out.push({...a});
      seg=Math.hypot(b.x-a.x,b.y-a.y);
      carry=0;
      if(seg<.001)break;
    }
    carry+=seg;
  }
  const last=filtered[filtered.length-1];
  if(dist(out[out.length-1],last)>4)out.push(last);

  // One light moving-average pass removes finger jitter without changing
  // the overall geometry of the line.
  if(out.length>4){
    const sm=[out[0]];
    for(let i=1;i<out.length-1;i++){
      sm.push({
        x:(out[i-1].x+out[i].x*2+out[i+1].x)/4,
        y:(out[i-1].y+out[i].y*2+out[i+1].y)/4
      });
    }
    sm.push(out[out.length-1]);
    return sm;
  }
  return out;
}

function assignPath(v,path){
  if(!path.length)return;

  // Always begin at the actual vessel position, not at the finger's tap
  // coordinate. This removes the initial jump/cut that made courses feel wrong.
  const candidate=[{x:v.x,y:v.y},...path];

  // A route crossing the peninsula/mainland is invalid rather than silently
  // deleting those points (which previously changed the shape of the route).
  for(let i=1;i<candidate.length;i++){
    const a=candidate[i-1],b=candidate[i];
    const steps=Math.max(2,Math.ceil(dist(a,b)/6));
    for(let s=0;s<=steps;s++){
      const t=s/steps,x=lerp(a.x,b.x,t),y=lerp(a.y,b.y,t);
      if(pointInLand(x,y)){
        toast("ROUTE CROSSES LAND");
        return;
      }
    }
  }

  v.route=candidate;
  v.routeIndex=1;
  v.routeProgress=0;
  v.userRouted=true;
  v.state=v.departing?"departing":"inbound";
  sfxSelect();
}

function routeLookahead(v,lookahead){
  const route=v.route;
  if(!route||route.length<2)return null;

  // Move routeIndex forward when the boat has genuinely passed a waypoint.
  while(v.routeIndex<route.length){
    const p=route[v.routeIndex];
    if(Math.hypot(v.x-p.x,v.y-p.y)<Math.max(8,v.type.width*1.1))v.routeIndex++;
    else break;
  }
  if(v.routeIndex>=route.length)return null;

  // Find the nearest point on the next few route segments.
  let best={d:Infinity,x:route[v.routeIndex].x,y:route[v.routeIndex].y,seg:v.routeIndex-1,t:1};
  const from=Math.max(0,v.routeIndex-2),to=Math.min(route.length-2,v.routeIndex+8);
  for(let i=from;i<=to;i++){
    const a=route[i],b=route[i+1],abx=b.x-a.x,aby=b.y-a.y,len2=abx*abx+aby*aby||1;
    const t=clamp(((v.x-a.x)*abx+(v.y-a.y)*aby)/len2,0,1);
    const x=a.x+abx*t,y=a.y+aby*t,d=Math.hypot(v.x-x,v.y-y);
    if(d<best.d)best={d,x,y,seg:i,t};
  }

  // Walk forward along the polyline by the desired lookahead distance.
  let remaining=lookahead,seg=best.seg;
  let x=best.x,y=best.y;
  let next=route[seg+1];
  let dx=next.x-x,dy=next.y-y,len=Math.hypot(dx,dy);
  while(remaining>len && seg<route.length-2){
    remaining-=len;seg++;x=route[seg].x;y=route[seg].y;next=route[seg+1];
    dx=next.x-x;dy=next.y-y;len=Math.hypot(dx,dy);
  }
  if(len<.001)return {x,y,crossTrack:best.d};
  const t=clamp(remaining/len,0,1);
  return {x:x+dx*t,y:y+dy*t,crossTrack:best.d};
}
function updateVessel(v,dt){
  v.spawnGrace=Math.max(0,(v.spawnGrace||0)-dt);
  v.shoreWarn=Math.max(0,(v.shoreWarn||0)-dt);
  if(v.state==="docked"){
    v.speed=lerp(v.speed,0,1-Math.pow(.002,dt));v.dockTimer-=dt;
    if(v.dockTimer<=0){
      const d=docks[v.destination];if(d.occupied===v)d.occupied=null;
      v.departing=true;v.state="departing";v.targetSpeed=v.type.maxSpeed*.75;
      // default short departure vector out into open water; player can redraw.
      const outward=v.destination==="B"?{x:W*.85,y:H*.48}:v.destination==="A"?{x:W*.14,y:H*.66}:{x:W*.17,y:H*.87};
      v.route=[outward];v.routeIndex=0;toast(`${v.name} READY TO DEPART`);sfxHorn(v)
    }
    updateEngine(v);return
  }

  // Pure-pursuit style route following. The lookahead shrinks on smaller,
  // quicker craft and grows slightly with speed. Boats therefore stay on the
  // drawn curve instead of aiming at distant waypoints and cutting across it.
  const baseLook=v.type.key==="ferry"?18:v.type.key==="cruiser"?17:v.type.key==="sail"?14:12;
  let target=routeLookahead(v,baseLook+v.speed*.09);
  let headingError=0,crossTrack=0;
  if(target){
    const dx=target.x-v.x,dy=target.y-v.y;
    const desired=Math.atan2(dy,dx);
    headingError=Math.atan2(Math.sin(desired-v.heading),Math.cos(desired-v.heading));
    crossTrack=target.crossTrack||0;

    // Stronger course authority than V1, with more authority if the boat has
    // drifted off its route. Heavy vessels are still visibly slower to turn.
    const recovery=1+clamp(crossTrack/32,0,1.25);
    const maxTurn=v.type.turnRate*dt*recovery;
    v.heading+=clamp(headingError,-maxTurn,maxTurn);
    v.bank=lerp(v.bank||0,clamp(headingError*1.4,-.35,.35),.18);
  }

  // Slow for sharper bends and cross-track error so boats have time to make
  // the course instead of overshooting it.
  const turnSlow=target ? clamp(1-Math.abs(headingError)*.55-crossTrack*.008,.38,1) : .48;
  // Once the automatic entry lane is finished, a boat that the player has not
  // routed yet slows to a gentle crawl rather than charging blindly onward.
  const routeFinished=!target && (!v.route || v.routeIndex>=v.route.length);
  const idleFactor=routeFinished && !v.userRouted && !v.departing ? .10 : 1;
  const targetSpeed=v.type.maxSpeed*turnSlow*idleFactor;
  v.speed += clamp(targetSpeed-v.speed,-v.type.accel*2.0*dt,v.type.accel*dt);
  v.x+=Math.cos(v.heading)*v.speed*dt;v.y+=Math.sin(v.heading)*v.speed*dt;

  // wake
  if(v.speed>12 && Math.random()<dt*(v.type.key==="speed"?20:11)){
    const back=v.type.length*.55;
    wakeParticles.push({x:v.x-Math.cos(v.heading)*back,y:v.y-Math.sin(v.heading)*back,
      vx:-Math.cos(v.heading)*rnd(4,13)+rnd(-5,5),vy:-Math.sin(v.heading)*rnd(4,13)+rnd(-5,5),
      life:rnd(.75,1.35),max:1.35,size:rnd(1.5,v.type.key==="ferry"?4:3)})
  }

  // Shoreline contact is NOT game over. The rule is now exactly:
  // only a vessel-to-vessel collision ends the shift.
  // If a boat noses onto land, gently back it off, slow it and wait for a new route.
  const nose={x:v.x+Math.cos(v.heading)*v.type.length*.48,y:v.y+Math.sin(v.heading)*v.type.length*.48};
  if(pointInLand(v.x,v.y)||pointInLand(nose.x,nose.y)){
    v.x-=Math.cos(v.heading)*Math.max(4,v.speed*dt*1.7);
    v.y-=Math.sin(v.heading)*Math.max(4,v.speed*dt*1.7);
    v.speed=Math.min(v.speed,v.type.maxSpeed*.12);
    v.route=[];v.routeIndex=0;v.userRouted=false;
    if(v.shoreWarn<=0){
      v.shoreWarn=1.2;toast(`${v.name} · SHORELINE — REDRAW COURSE`);
      oneShot(310,.07,"square",.025);oneShot(220,.09,"sine",.02,.05);
    }
  }

  // Docking
  if(!v.departing){
    const d=docks[v.destination],dd=Math.hypot(v.x-d.x,v.y-d.y);
    if(dd<d.radius*1.1){
      if(d.occupied&&d.occupied!==v){
        v.perfect=false;v.speed=Math.min(v.speed,v.type.maxSpeed*.35)
      }else{
        d.occupied=v;v.state="docked";v.speed=0;v.x=d.x+Math.cos(d.angle)*5;v.y=d.y+Math.sin(d.angle)*5;v.heading=d.angle;
        v.dockTimer=4.8+rnd(0,2.1);state.handled++;state.score+=v.type.score+(v.perfect?180:0)+Math.floor(v.passengers*.7);
        ui.handled.textContent=state.handled;ui.score.textContent=Math.floor(state.score).toLocaleString();
        toast(`${d.id} · ${v.passengers} PASSENGERS`);sfxDock();
        if(state.handled%6===0)state.trafficLevel=Math.min(5,state.trafficLevel+1)
      }
    }
  }else{
    // departing successful once outside playfield
    if(v.x<-45||v.x>W+45||v.y<-45||v.y>H+45){
      state.score+=Math.floor(v.type.score*.35);destroyEngine(v);v.remove=true;toast("SAFE DEPARTURE +"+Math.floor(v.type.score*.35))
    }
  }
  updateEngine(v)
}
function drawVessel(v){
  ctx.save();ctx.translate(v.x,v.y);ctx.rotate(v.heading);
  const L=v.type.length,B=v.type.width;
  // wake fan
  if(v.speed>15){
    ctx.strokeStyle="rgba(239,251,255,.20)";ctx.lineWidth=1.2;
    ctx.beginPath();ctx.moveTo(-L*.45,-B*.25);ctx.lineTo(-L*.95,-B*.8);ctx.moveTo(-L*.45,B*.25);ctx.lineTo(-L*.95,B*.8);ctx.stroke()
  }
  // selection ring
  if(v===selected){
    ctx.strokeStyle="#ffd77c";ctx.lineWidth=2;ctx.setLineDash([5,5]);ctx.beginPath();ctx.ellipse(0,0,L*.75,B*1.35,0,0,Math.PI*2);ctx.stroke();ctx.setLineDash([])
  }
  // hull
  ctx.fillStyle=v.type.color;ctx.strokeStyle="rgba(7,28,36,.42)";ctx.lineWidth=1;
  ctx.beginPath();ctx.moveTo(L*.52,0);ctx.lineTo(L*.30,-B*.55);ctx.lineTo(-L*.42,-B*.5);ctx.quadraticCurveTo(-L*.56,0,-L*.42,B*.5);ctx.lineTo(L*.30,B*.55);ctx.closePath();ctx.fill();ctx.stroke();
  // coloured side
  ctx.fillStyle=v.type.accent;ctx.fillRect(-L*.18,-B*.46,L*.37,B*.18);
  // cabin / details
  if(v.type.key==="sail"){
    ctx.strokeStyle="#e9e6d9";ctx.lineWidth=1.3;ctx.beginPath();ctx.moveTo(-2,0);ctx.lineTo(-2,-L*.42);ctx.stroke();
    ctx.fillStyle="#f8f2dc";ctx.beginPath();ctx.moveTo(-1,-L*.4);ctx.lineTo(L*.12,-2);ctx.lineTo(-1,-2);ctx.closePath();ctx.fill()
  }else{
    ctx.fillStyle="#b9e1e9";ctx.fillRect(-L*.05,-B*.30,L*.25,B*.60);
    ctx.fillStyle="#284b5b";ctx.fillRect(L*.02,-B*.28,L*.13,B*.12)
  }
  // destination badge
  ctx.rotate(-v.heading);ctx.fillStyle=v.departing?"#a4f0cf":"#f7f1dd";ctx.beginPath();ctx.arc(0,-B-12,8,0,Math.PI*2);ctx.fill();
  ctx.fillStyle="#123b4a";ctx.font="1000 9px sans-serif";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText(v.departing?"↗":v.destination,0,-B-12);
  ctx.restore()
}
function drawRoute(){
  if(selected){
    const pts=drawing?currentDraw:selected.route.slice(Math.max(0,(selected.routeIndex||1)-1));
    if(pts&&pts.length>1){
      ctx.save();ctx.strokeStyle="rgba(255,220,132,.92)";ctx.lineWidth=3;ctx.lineCap="round";ctx.lineJoin="round";ctx.setLineDash([8,8]);
      ctx.beginPath();ctx.moveTo(selected.x,selected.y);for(const p of pts)ctx.lineTo(p.x,p.y);ctx.stroke();ctx.setLineDash([]);ctx.restore()
    }
  }
}
function drawWakes(dt){
  for(const p of wakeParticles){
    p.x+=p.vx*dt;p.y+=p.vy*dt;p.vx*=.99;p.vy*=.99;p.life-=dt;
    ctx.globalAlpha=Math.max(0,p.life/p.max)*.55;ctx.fillStyle="#e8fbff";ctx.beginPath();ctx.arc(p.x,p.y,p.size*(1+(1-p.life/p.max)*1.6),0,Math.PI*2);ctx.fill()
  }
  ctx.globalAlpha=1;wakeParticles=wakeParticles.filter(p=>p.life>0)
}
function vesselFullyActive(v){
  // Off-screen arrivals and boats in their short entry grace period cannot
  // unexpectedly end the shift before the player has had time to see them.
  if((v.spawnGrace||0)>0)return false;
  const margin=8;
  return v.x>margin && v.x<W-margin && v.y>margin && v.y<H-margin;
}
function collisionCheck(){
  warningPair=null;
  let minGap=Infinity;

  for(let i=0;i<vessels.length;i++){
    const a=vessels[i];
    if(a.remove||a.state==="docked"||!vesselFullyActive(a))continue;

    for(let j=i+1;j<vessels.length;j++){
      const b=vessels[j];
      if(b.remove||b.state==="docked"||!vesselFullyActive(b))continue;

      const d=dist(a,b);

      // V1/V2 used broad circular radii, which could report a crash while
      // boats merely passed close together. Use a much smaller "physical hull"
      // radius for game-over and a separate generous radius for warnings.
      const crashRadius=(Math.min(a.type.length,a.type.width*2)*.24) +
                        (Math.min(b.type.length,b.type.width*2)*.24) + 2.5;
      const warningRadius=(a.type.collision+b.type.collision)*1.75;

      if(d<crashRadius){
        triggerGameOver(`${a.name} collided with ${b.name}.`);
        return;
      }

      if(d<warningRadius && d<minGap){
        minGap=d;warningPair=[a,b];
      }
    }
  }
}
function triggerGameOver(text){
  if(!running)return;
  running=false;paused=false;shake=14;sfxCrash();
  for(const v of vessels)destroyEngine(v);
  ui.hud.classList.add("hidden");ui.dockHud.classList.add("hidden");ui.pauseBtn.classList.add("hidden");ui.warning.classList.add("hidden");
  const final=Math.floor(state.score),nb=final>best;if(nb){best=final;localStorage.setItem("garda_best",best)}
  ui.incidentText.textContent=text+" Only a genuine boat-to-boat collision ends the shift.";
  ui.finalScore.textContent=final.toLocaleString();ui.finalHandled.textContent=state.handled;ui.bestRun.textContent=best.toLocaleString();
  ui.newBest.classList.toggle("hidden",!nb);ui.gameOver.classList.add("show")
}
function trafficText(){
  return ["CALM WATER","STEADY TRAFFIC","BUSY HARBOUR","HIGH TRAFFIC","PEAK TRAFFIC","SUMMER CHAOS"][state.trafficLevel]
}
function updateDocks(){
  for(const id of ["A","B","C"]){
    const d=docks[id],el=ui["dock"+id],chip=el.closest(".dock-chip");
    if(d.occupied){el.textContent="BUSY";chip.classList.add("busy")}else{el.textContent="CLEAR";chip.classList.remove("busy")}
  }
}
function update(dt){
  if(introMode){
    introT+=dt;worldT+=dt;
    if(introT<1.4)ui.introStatus.textContent="HARBOUR OPENING";
    else if(introT<2.7)ui.introStatus.textContent="THREE DOCKS · ONE RULE";
    else if(introT<3.9)ui.introStatus.textContent="NO COLLISIONS";
    else{
      introMode=false;ui.intro.classList.remove("show");ui.hud.classList.remove("hidden");ui.dockHud.classList.remove("hidden");ui.pauseBtn.classList.remove("hidden");
      toast("10:00 · HARBOUR OPEN");spawnVessel();spawnTimer=3.2
    }
    return
  }
  if(paused)return;
  worldT+=dt;state.gameMinutes+=dt*1.35;
  const h=Math.floor(state.gameMinutes/60)%24,m=Math.floor(state.gameMinutes%60);
  ui.timeLabel.textContent=String(h).padStart(2,"0")+":"+String(m).padStart(2,"0");
  ui.trafficLabel.textContent=trafficText();

  spawnTimer-=dt;
  const base=[7.2,6.3,5.4,4.6,3.9,3.3][state.trafficLevel];
  if(spawnTimer<=0 && vessels.filter(v=>!v.remove).length<5+state.trafficLevel){
    spawnVessel();spawnTimer=base*rnd(.72,1.25)
  }
  for(const v of vessels)updateVessel(v,dt);
  vessels=vessels.filter(v=>!v.remove);
  collisionCheck();updateDocks();

  if(warningPair){
    ui.warning.textContent="⚠ COLLISION RISK";
    ui.warning.classList.remove("hidden");ui.warning.classList.add("pulse")
  }else{
    ui.warning.classList.add("hidden");ui.warning.classList.remove("pulse")
  }
}
function draw(dt){
  ctx.save();
  if(shake>0){ctx.translate(rnd(-shake,shake),rnd(-shake,shake));shake*=.82}
  drawMap();
  drawWakes(dt);
  for(const v of vessels)drawVessel(v);
  drawRoute();
  if(warningPair){
    const [a,b]=warningPair;ctx.strokeStyle="rgba(255,94,104,.65)";ctx.lineWidth=2;ctx.setLineDash([4,5]);
    ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.setLineDash([])
  }
  ctx.restore()
}
function loop(now){
  if(!running && !introMode)return;
  const dt=Math.min(.033,(now-last)/1000||.016);last=now;update(dt);draw(dt);requestAnimationFrame(loop)
}

// ---------------- INPUT ----------------
function pickVessel(x,y){
  let hit=null,bestD=34;
  for(const v of vessels){
    if(v.state==="docked")continue;
    const d=Math.hypot(x-v.x,y-v.y);
    if(d<bestD){bestD=d;hit=v}
  }
  return hit
}
canvas.addEventListener("pointerdown",e=>{
  if(!running||paused||introMode)return;
  initAudio();
  const x=e.clientX,y=e.clientY,hit=pickVessel(x,y);
  if(hit){
    selected=hit;drawing=true;currentDraw=[{x:hit.x,y:hit.y}];sfxSelect();canvas.setPointerCapture?.(e.pointerId)
  }else if(selected){
    drawing=true;currentDraw=[{x:selected.x,y:selected.y},{x,y}];canvas.setPointerCapture?.(e.pointerId)
  }
});
canvas.addEventListener("pointermove",e=>{
  if(!drawing||!selected)return;
  const p={x:e.clientX,y:e.clientY};
  if(!currentDraw.length||dist(p,currentDraw[currentDraw.length-1])>5)currentDraw.push(p)
});
function finishDraw(e){
  if(!drawing||!selected)return;
  drawing=false;
  const sm=smoothPath(currentDraw);
  assignPath(selected,sm);
  currentDraw=[]
}
canvas.addEventListener("pointerup",finishDraw);canvas.addEventListener("pointercancel",finishDraw);

// ---------------- UI ----------------
function resetGame(){
  if(!peninsula.length || !mainland.length || !Object.keys(docks).length) buildMap();
  for(const v of vessels)destroyEngine(v);
  vessels=[];wakeParticles=[];selected=null;drawing=false;currentDraw=[];warningPair=null;nextId=1;
  state.score=0;state.handled=0;state.gameMinutes=600;state.trafficLevel=0;
  Object.values(docks).forEach(d=>d.occupied=null);
  ui.score.textContent="0";ui.handled.textContent="0";ui.warning.classList.add("hidden");
}
function startGame(){
  initAudio();resetGame();
  ui.menu.classList.remove("show");ui.gameOver.classList.remove("show");ui.paused.classList.remove("show");
  ui.hud.classList.add("hidden");ui.dockHud.classList.add("hidden");ui.pauseBtn.classList.add("hidden");
  running=true;paused=false;introMode=true;introT=0;worldT=0;ui.intro.classList.add("show");last=performance.now();requestAnimationFrame(loop)
}
function goMenu(){
  running=false;paused=false;introMode=false;for(const v of vessels)destroyEngine(v);
  ui.paused.classList.remove("show");ui.gameOver.classList.remove("show");ui.intro.classList.remove("show");
  ui.hud.classList.add("hidden");ui.dockHud.classList.add("hidden");ui.pauseBtn.classList.add("hidden");
  ui.menu.classList.add("show");ui.bestScore.textContent=best.toLocaleString();draw(0)
}
ui.playBtn.onclick=startGame;ui.againBtn.onclick=startGame;ui.menuBtn.onclick=goMenu;
ui.pauseBtn.onclick=()=>{if(!running||introMode)return;paused=true;ui.paused.classList.add("show")};
ui.resumeBtn.onclick=()=>{paused=false;ui.paused.classList.remove("show");last=performance.now()};
ui.quitBtn.onclick=()=>triggerGameOver("The harbourmaster ended the shift early.");
ui.soundBtn.onclick=()=>{
  soundOn=!soundOn;localStorage.setItem("garda_sound",soundOn?"on":"off");ui.soundBtn.textContent=soundOn?"🔊":"🔇";
  if(soundOn){initAudio();rebuildAudio();oneShot(620,.06,"sine",.03)}else{for(const v of vessels)destroyEngine(v)}
};
ui.soundBtn.textContent=soundOn?"🔊":"🔇";ui.bestScore.textContent=best.toLocaleString();
draw(0);
})();
