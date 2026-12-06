import {SignalProcessor, demoSample} from './signal.mjs';

const $=id=>document.getElementById(id);
const stage=$('stage'), frame=$('slide-frame'), picture=$('slide-image'), monitor=$('monitor');
const canvas=$('wave'),ctx=canvas.getContext('2d');
const processor=new SignalProcessor();
const STALE_MS=1500;
let deck=[],index=0,points=[],session=null,lastSequence=null,lastArrival=0,lastT=0,forceGap=true;
let serverConnected=false,sensorPhase='waiting',activity=null,activityArrival=0;
let demo=false,demoStart=0,nextDemoT=0,lastFrame=0,waveWidth=1,waveHeight=1;
const fileMode=location.protocol==='file:';
// Assets stay relative to monitor.html; APIs use the origin root even when
// the page is served under /activity-monitor/ or another directory.
const endpointRoot=fileMode?null:new URL('/',location.href);

function resetSignal(){points=[];processor.reset();lastSequence=null;lastArrival=0;lastT=0;forceGap=true;}
function fit(){
 const box=stage.getBoundingClientRect();
 const width=Math.max(1,Math.min(box.width,box.height*16/9));
 const height=width*9/16;
 frame.style.width=width+'px';frame.style.height=height+'px';
 if(deck[index]?.kind==='slide-monitor'){
  Object.assign(monitor.style,{left:((box.width-width)/2+width*.05)+'px',top:((box.height-height)/2+height*397/720)+'px',width:(width*.9)+'px',height:(height*241/720)+'px'});
 }
}
function show(next,{hash=true}={}){
 index=Math.max(0,Math.min(deck.length-1,next));
 const slide=deck[index];if(!slide)return;
 const full=slide.kind==='monitor',embedded=slide.kind==='slide-monitor';
 if(!full){picture.src=slide.image;picture.alt=slide.title;}
 frame.hidden=full;
 monitor.hidden=!full&&!embedded;
 monitor.classList.toggle('embedded',embedded);
 monitor.removeAttribute('style');
 document.body.classList.toggle('monitor-page',full);
 $('previous').disabled=index===0;$('next').disabled=index===deck.length-1;
 $('page-count').textContent=`${index+1} / ${deck.length}`;
 $('page-title').textContent=full?'ライブモニター':slide.title;
 $('progress').style.width=((index+1)/deck.length*100)+'%';
 stage.setAttribute('aria-label',`${index+1}枚目 ${full?'ライブモニター':slide.title}`);
 if(hash){try{history.replaceState(null,'',`#${index+1}`);}catch{location.hash=String(index+1);}}
 fit();updateState(performance.now());
}
function fromHash(){const number=Number(location.hash.slice(1));return Number.isInteger(number)&&number>0?number-1:0;}
stage.addEventListener('click',e=>{if(!e.target.closest('button,a,input,select'))show(index+1);});
$('previous').addEventListener('click',()=>show(index-1));
$('next').addEventListener('click',()=>show(index+1));
async function fullscreen(){try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{$('fullscreen').title='ブラウザのF11でも全画面にできます';}}
$('fullscreen').addEventListener('click',fullscreen);
document.addEventListener('fullscreenchange',()=>{$('fullscreen').textContent=document.fullscreenElement?'戻す':'全画面';fit();});
document.addEventListener('keydown',e=>{
 if(e.altKey||e.ctrlKey||e.metaKey||e.target.closest('input,textarea,select'))return;
 if(e.target.closest('button')&&(e.key===' '||e.key==='Enter'))return;
 if(['ArrowRight','ArrowDown','PageDown',' ','Enter'].includes(e.key)){e.preventDefault();show(index+1);}
 if(['ArrowLeft','ArrowUp','PageUp','Backspace'].includes(e.key)){e.preventDefault();show(index-1);}
 if(e.key==='Home'){e.preventDefault();show(0);}
 if(e.key==='End'){e.preventDefault();show(deck.length-1);}
 if(e.key.toLowerCase()==='f'){e.preventDefault();fullscreen();}
});
window.addEventListener('resize',fit);window.addEventListener('hashchange',()=>show(fromHash(),{hash:false}));

function addSample(sample){
 if(!sample||!['t','x','y','z'].every(k=>Number.isFinite(sample[k])))return;
 if(lastT&&sample.t<=lastT)return;
 const point=processor.push(sample);
 point.gap||=forceGap||(lastSequence!==null&&sample.seq!==undefined&&sample.seq!==lastSequence+1);
 forceGap=false;if(sample.seq!==undefined)lastSequence=sample.seq;
 points.push(point);lastT=sample.t;
 points=points.filter(p=>p.t>lastT-12000).slice(-2400);
 lastArrival=performance.now();
}
const stream=fileMode?{close(){},addEventListener(){}}:new EventSource(new URL('api/events',endpointRoot));
stream.onopen=()=>{serverConnected=true;forceGap=true;};
stream.onerror=()=>{serverConnected=false;forceGap=true;};
function dataOf(e){try{return JSON.parse(e.data);}catch{return null;}}
stream.addEventListener('status',e=>{
 const data=dataOf(e);if(!data)return;
 sensorPhase=data.phase;
 if(sensorPhase!=='live')forceGap=true;
});
stream.addEventListener('reset',e=>{const data=dataOf(e);if(!data)return;session=data.session;if(!demo)resetSignal();});
stream.addEventListener('samples',e=>{
 const data=dataOf(e);if(!data||demo||data.source!=='real'||!Array.isArray(data.samples))return;
 if(session!==data.session){session=data.session;resetSignal();}
 for(const sample of data.samples)addSample(sample);
 sensorPhase='live';
});
function readActivity(data){
 if(data?.valid===false||data?.state==='unknown')return null;
 if(data?.event===1||data?.state==='walking')return true;
 if(data?.event===0||data?.state==='stopped')return false;
 return null;
}
stream.addEventListener('activity',e=>{activity=readActivity(dataOf(e));activityArrival=performance.now();});
let activityTimer;
async function pollActivity(){
 if(fileMode)return;
 try{
  const response=await fetch(new URL('event',endpointRoot),{cache:'no-store',signal:AbortSignal.timeout(1500)});
  if(!response.ok)throw new Error('Activity unavailable');
  activity=readActivity(await response.json());activityArrival=performance.now();
 }catch{activity=null;}
 activityTimer=setTimeout(pollActivity,1000);
}
pollActivity();
$('demo').addEventListener('click',()=>{
 demo=!demo;resetSignal();demoStart=performance.now();nextDemoT=0;
 $('demo').setAttribute('aria-pressed',String(demo));
 $('demo').textContent=demo?'実データへ':'デモ';
 monitor.classList.toggle('demo',demo);
});
function state(now){
 const fresh=lastArrival>0&&now-lastArrival<STALE_MS;
 const live=demo||(serverConnected&&sensorPhase==='live'&&fresh);
 const walking=demo?((now-demoStart)/1000%16>=4&&(now-demoStart)/1000%16<12):live&&now-activityArrival<3000?activity:null;
 return {live,walking};
}
function updateState(now){
 const {live,walking}=state(now);
 $('empty-wave').hidden=live&&points.length>0;
 let label='スマホ未接続';
 if(!serverConnected)label='サーバー未接続';
 if(fileMode)label='ローカル表示';
 else if(sensorPhase==='paused')label='スマホ一時停止';
 else if(sensorPhase==='stopped')label='計測停止';
 else if(lastArrival&&!live)label='受信が途切れています';
 if(live)label='実データ受信中';if(demo)label='人工データ / DEMO';
 $('connection').textContent=label;
 $('connection').className='connection'+(demo?' demo':live?' live':'');
 $('source-label').textContent=demo?'DEMO':'LIVE';
 $('human-state').textContent=walking===true?'歩行中':walking===false?'停止中':'判定不可';
 monitor.classList.toggle('unknown',walking===null);
 $('dog').className='dog '+(walking===true?'walking':walking===false?'stopped':'unknown');
 if(!live){
  $('empty-title').textContent=lastArrival?'データの受信が途切れています':'スマホからの信号を待っています';
  $('empty-detail').textContent=fileMode?'実データはサーバー経由で表示してください':sensorPhase==='paused'?'スマホの取得ページを前面に戻してください':'データが届くと波形を表示します';
 }
}
new ResizeObserver(()=>{
 const rect=canvas.getBoundingClientRect();if(rect.width<1||rect.height<1)return;
 waveWidth=rect.width;waveHeight=rect.height;
 const dpr=Math.min(window.devicePixelRatio||1,2);
 canvas.width=Math.round(waveWidth*dpr);canvas.height=Math.round(waveHeight*dpr);
 ctx.setTransform(dpr,0,0,dpr,0,0);
}).observe(canvas);
function draw(now){
 ctx.clearRect(0,0,waveWidth,waveHeight);
 const small=monitor.classList.contains('embedded');
 const pad={l:small?27:40,r:12,t:12,b:small?17:27};
 const w=waveWidth-pad.l-pad.r,h=waveHeight-pad.t-pad.b;if(w<1||h<1)return;
 const yOf=v=>pad.t+(6-v)/12*h;
 ctx.font=`${small?9:12}px "Meiryo UI",sans-serif`;ctx.textAlign='right';ctx.textBaseline='middle';ctx.lineWidth=1;
 for(const v of [-6,-3,0,3,6]){
  const y=yOf(v);ctx.strokeStyle=v===0?'#426259':'#243e43';ctx.beginPath();ctx.moveTo(pad.l,y);ctx.lineTo(waveWidth-pad.r,y);ctx.stroke();ctx.fillStyle='#86a39f';ctx.fillText(String(v),pad.l-8,y);
 }
 for(let i=0;i<=10;i++){
  const x=pad.l+i*w/10;ctx.strokeStyle='#20353b';ctx.beginPath();ctx.moveTo(x,pad.t);ctx.lineTo(x,waveHeight-pad.b);ctx.stroke();
  if(i%2===0){ctx.textAlign=i===0?'left':i===10?'right':'center';ctx.textBaseline='top';ctx.fillText(i===10?'NOW':`${i-10}s`,x,waveHeight-pad.b+7);}
 }
 const end=demo?now-demoStart:lastT+(lastArrival?now-lastArrival:0);const start=end-10000;
 ctx.save();ctx.beginPath();ctx.rect(pad.l,pad.t,w,h);ctx.clip();ctx.beginPath();
 let prev=null;
 for(const point of points){
  if(point.t<start-400||point.t>end)continue;
  const x=pad.l+(point.t-start)/10000*w,y=yOf(point.centered);
  if(!prev||point.gap||point.t-prev.t>400)ctx.moveTo(x,y);else ctx.lineTo(x,y);prev=point;
 }
 ctx.strokeStyle=demo?'#eaba7e':'#8ce7be';ctx.lineWidth=small?1.7:2.4;ctx.lineJoin='round';ctx.stroke();ctx.restore();
}
function animate(now){
 if(now-lastFrame>=1000/30){
  lastFrame=now;
  if(demo){
   const elapsed=now-demoStart;
   if(elapsed-nextDemoT>400){nextDemoT=elapsed;forceGap=true;}
   while(nextDemoT<=elapsed){addSample(demoSample(nextDemoT));nextDemoT+=20;}
  }
  if(!monitor.hidden){updateState(now);draw(now);}
 }
 requestAnimationFrame(animate);
}
requestAnimationFrame(animate);
try{
 const data=globalThis.INNU_SLIDES;
 deck=data.slides;if(!Array.isArray(deck)||!deck.length)throw new Error('Empty deck');
 // Preload images so a presentation click does not wait for a network request.
 for(const slide of deck){const img=new Image();img.src=slide.image;}
 show(fromHash(),{hash:false});
}catch{$('load-error').hidden=false;}
window.addEventListener('pagehide',()=>{clearTimeout(activityTimer);stream.close();},{once:true});
