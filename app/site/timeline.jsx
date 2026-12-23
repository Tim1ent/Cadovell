const nav=all('nav button'),meter=$('.track div'),next=$('.count button:last-child');
let active=0,activeSet=[],address='',raf=0,stamp=0;
function route(){const [a,b]=location.hash.slice(1).split('-').map(Number);return positions[sequence[clamp(a||1,1,12)]]+(a===12?160*clamp(b||0,0,5):0)}
let phaseKey=-1;
let target=route(),y=target;
function paintFrame(){
 let slot=1;while(slot<12&&y>=positions[sequence[slot+1]])slot++;
 const i=sequence[slot],to=sequence[slot+1];
 const t=i===12?0:unit((y-ends[i])/(positions[to]-ends[i]));
 const n=t>.5?to:i;
 const a=i<=3?1:i,b=i!==2&&i<12&&t>0?(to===2?1:to):0;
 const visible=b?[a,b]:[a];
 const phase=10000*i+100*b+n;
 const changed=phase!==phaseKey;phaseKey=phase;
 if(changed){
 for(const old of activeSet)if(!visible.includes(old)){panels[old].classList.remove('onstage');panels[old].style.visibility='hidden';panels[old].inert=true}
 activeSet=visible;
 for(const key of visible){
 const panel=panels[key];
 panel.classList.add('onstage');warmScene(key);panel.style.visibility='visible';panel.inert=key!==(n<=3?1:n);
 }
 if(slot>1)warmScene(sequence[slot+1]);
 if(slot===2)warmScene(4);
 resetPoses(b?i:0);
 for(const key of visible){const s=panels[key].style;s.opacity='1';s.transform='none';s.clipPath='none'}
 }
 if(changed||b||i<3){
  choreograph(i,t,a,b,changed);
  opening.classList.toggle('wide-intro',i===1);
  if(tall&&i<=5)portraitPose(i,smooth(t));
 }
 if(visible.includes(5))$('#wordCount').style.setProperty('--reveal',unit((y-positions[5])/990));
 if(visible.includes(9))paletteProgress(y-positions[9]);
 if(visible.includes(4))albumProgress(y-positions[4]);
 if(visible.includes(5))reveal(clamp(Math.floor((y-positions[5]+50)/110),0,excerpt.length-1));
 if(a===12||b===12)dye(y-positions[12]);
 if(n!==active){
 active=n;main.classList.toggle("windows",n===7);$('#num').textContent=String(sequence.indexOf(n)).padStart(2,'0');$('#label').setAttribute('aria-label',names[n-1]);
 nav.forEach((el,j)=>el.classList.toggle('on',j===[0,0,0,1,2,3,0,1,4,2,2,4][n-1]));
 }
 main.classList.toggle('dark',n===1?true:panels[n].classList.contains('dark'));
 meter.style.transform='scaleX('+(.025+.975*y/last)+')';
 const hash='#'+sequence.indexOf(active)+(active===12?'-'+lastColor:'');
 if(address!==hash){address=hash;history.replaceState(null,'',hash)}
 const arrow=y>=last-.5?'↺':'→';if(next.textContent!==arrow)next.textContent=arrow;
}
function tick(ms){
 raf=0;
 const dt=ms-stamp>90?16:clamp(ms-stamp,1,48);stamp=ms;

 const delta=target-y;
 y=reduced||Math.abs(delta)<.35?target:y+delta*(1-Math.exp(-dt/74));
 paintFrame();if(y!==target)wake();
}
function wake(){if(!raf)raf=requestAnimationFrame(tick)}
function go(v){dissolveEntrance();target=clamp(v,0,last);wake()}
function jump(n){clearGate();pure(false);cancelEntrance();target=y=positions[n];paintFrame()}
const stops=[0,...excerpt.map((_,i)=>positions[5]+i*110),positions[2],positions[3],...albumStops(4),...positions.slice(6,9),...albumStops(9),...positions.slice(10,12),...colors.map((_,i)=>positions[12]+i*160)];
function step(d){clearGate();if(clean){pure(false);return}
 const v=d>0?stops.find(x=>x>target+.5):stops.findLast(x=>x<target-.5);if(v!==undefined)go(v)}
// Landing gates consume momentum only at chapter boundaries. Reverse immediately.
const gates=[...new Set([...positions.slice(1),...albumStops(4),...albumStops(9),ends[5],last])].sort((a,b)=>a-b);
function visitCover(scene,index){
 clearGate();
 go(albumStops(scene)[index]);
}
let gateDir=0,gateTime=0,previousEvent=0,previousForce=0,settle;
function clearGate(){gateDir=0;clearTimeout(settle)}
function scrollByInput(delta){
 if(!delta)return;
 if(clean)pure(false);
 const now=performance.now(),pause=now-previousEvent,dir=Math.sign(delta);
 const fresh=pause>120||(pause>42&&Math.abs(delta)>=80&&Math.abs(Math.abs(delta)-previousForce)<1)||(pause>47&&Math.abs(delta)>Math.max(45,previousForce*1.8));
 previousEvent=now;previousForce=Math.abs(delta);
 if(dir===gateDir&&!fresh&&([4,9].includes(active)||now-gateTime<200))return;
 if(dir===gateDir&&!fresh&&Math.abs(delta)<20)return;
 clearGate();
 if((target-y)*delta<0)target=y;
 const edge=dir>0?gates.find(x=>x>target+.01):gates.findLast(x=>x<target-.01);
 if(edge==null)return;
 const held=[5].some(n=>dir>0?target>=positions[n]&&target<ends[n]:target>positions[n]&&target<=ends[n]);
 const browsing=[4,9].some(n=>dir>0?target>=positions[n]&&target<ends[n]:target>positions[n]&&target<=ends[n]);
 const limit=held?300:560;
 let v=clamp(target+clamp(delta,held?-110:-300,held?110:300),y-limit,y+limit);
 if(dir*(edge-v)<=(browsing?48:0)){v=edge;gateDir=dir;gateTime=now}
 go(v);
 settle=setTimeout(()=>{
  const near=stops.reduce((a,b)=>Math.abs(b-target)<Math.abs(a-target)?b:a);
  const d=Math.abs(target-near);if(d<(browsing?65:gates.includes(near)?90:65)&&d>0)go(near);
 },210)
}
$('.brand').onclick=()=>{jump(1);enter()};
nav.forEach((el,i)=>el.onclick=()=>jump([1,8,5,6,12][i]));
$('.count button').onclick=()=>step(-1);next.onclick=()=>target===last?$('.brand').click():step(1);
$('#again').onclick=()=>{if(byLine)$('#syncMode').click();go(positions[5])};
addEventListener('wheel',e=>{
 if(e.ctrlKey||document.querySelector('#cinema').open)return;
 const list=e.target.closest?.('#songs');if(list&&(e.deltaY<0?list.scrollTop>0:list.scrollTop+list.clientHeight<list.scrollHeight-1))return;
 e.preventDefault();scrollByInput(e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?550:1))
},{passive:false});
addEventListener('keydown',e=>{if(e.target.matches('input')||document.querySelector('#cinema').open)return;if(e.key==='Escape')pure(false);if(['ArrowDown','ArrowRight','PageDown'].includes(e.key))step(1);if(['ArrowUp','ArrowLeft','PageUp'].includes(e.key))step(-1)});
let touch;
main.addEventListener('pointerdown',e=>{if(e.target.closest('#float,input,#songs,button,a'))return;clearGate();touch=[e.clientX,e.clientY]});
main.addEventListener('pointermove',e=>{if(!touch||!e.buttons)return;const dx=touch[0]-e.clientX,dy=touch[1]-e.clientY;scrollByInput((Math.abs(dy)>Math.abs(dx)?dy:dx)/scale);touch=[e.clientX,e.clientY]});
for(const event of ['pointerup','pointercancel','blur'])addEventListener(event,()=>touch=null);
addEventListener('hashchange',()=>{clearGate();pure(false);cancelEntrance();y=target=route();paintFrame()});
new MutationObserver(()=>{if(active===9)wake()}).observe(panels[9],{attributes:true,attributeFilter:['class']});
function portraitPose(i,p){
 const heroPose=[800,613,312,15,-16,4],lyricsPose=[800,740,203,0,0,0],macro=[800,280,406,12,-14,4],wheelPose=[800,34,526,0,0,0],flowPose=[800,500,278,-90,0,0];
 const [a,b]=({1:[heroPose,lyricsPose],5:[lyricsPose,macro],2:[macro,wheelPose],3:[wheelPose,flowPose],4:[flowPose,flowPose]})[i];
 carrier.style.transform='none';
 const crop=i===5?p:i===2?1:i===3?1-p:0;
 carrier.style.clipPath=crop?'inset('+62*crop+'px '+436*crop+'px '+222*crop+'px '+436*crop+'px round 38px)':'none';
 shell.style.transform=pose(...a.map((v,k)=>mix(v,b[k],p)));
}
addEventListener('resize',()=>{cancelEntrance();phaseKey=-1;paintFrame()});
paintFrame();if(target===0)enter();
