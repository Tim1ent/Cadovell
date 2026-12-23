import {createRoot} from 'react-dom/client';
import {createElement} from 'react';
import {LyricsSurface} from '../src/LyricsSurface.jsx';
import {lyricLayout} from '../src/lyrics.js';
const words=[{"text":"And","time":63.129999999999995,"end":63.3},{"text":"I","time":63.3,"end":63.67999999999999},{"text":"always","time":63.67999999999999,"end":64.14999999999999},{"text":"find","time":64.14999999999999,"end":64.53}];
const excerpt=[{"text":"And","time":63.129999999999995,"end":63.3},{"text":"I","time":63.3,"end":63.67999999999999},{"text":"always","time":63.67999999999999,"end":64.14999999999999},{"text":"find","time":64.14999999999999,"end":64.53},{"text":"yeah","time":64.53,"end":64.88},{"text":"I","time":64.88,"end":65.03},{"text":"always","time":65.03,"end":65.47},{"text":"find","time":65.47,"end":65.85},{"text":"something","time":65.85,"end":66.39},{"text":"wrong","time":66.39,"end":67.05999999999999}];
const main=rootNode;
main.querySelector(".boot")?.remove();
let audio,scale=1,clean=false;
const names=['滚动探索','转轮特写','转轮音效','专辑浏览','逐词歌词','人声分离 · 波形示意','桌面悬浮窗','歌单同步 · 示例曲库','封面取色','重点词样式','歌词布局','机身配色'];
const colors=[['silver','银色','#b5bbc0'],['blue','钴蓝','#1853ac'],['green','青苹果绿','#70a827'],['pink','玫瑰粉','#df4286'],['purple','紫色','#8861bb'],['black','石墨黑','#33363c']];
const titles=['Family Business','Everything I Am','Ultralight Beam','Runaway','Bound 2','Violent Crimes'];
const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
const clamp=(x,l,h)=>Math.max(l,Math.min(h,x));
let tall=false,viewW,viewH;
function resize(){
 tall=innerWidth/innerHeight<1.06;
 scale=Math.min(innerWidth/(tall?800:1600),innerHeight/(tall?1440:900));
 main.classList.toggle('tall',tall);
 const w=innerWidth/scale,h=innerHeight/scale;
 main.style.setProperty('--s',scale);
 viewW=w;viewH=h;
 main.style.width=w+'px';main.style.height=h+'px';
 main.style.setProperty('--dx',(w-1600)/2+'px');main.style.setProperty('--dy',(h-900)/2+'px');
}
resize();addEventListener('resize',resize);
function animate(el,keys,duration=640){if(!reduced&&el)el.animate(keys,{duration,easing:'cubic-bezier(.22,.75,.24,1)'})}

function mount(main,current){
 const $=s=>main.querySelector(s),all=s=>[...main.querySelectorAll(s)];
function choices(id,labels,select,first=0){
 const row=$(id);row.innerHTML=labels.map(x=>'<button>'+x+'</button>').join('');
 const pick=i=>{[...row.children].forEach((el,k)=>el.setAttribute('aria-pressed',k===i));select(i)};
 [...row.children].forEach((el,i)=>el.onclick=()=>pick(i));pick(first);
}
 if(current===3){
 let user=false;
 choices('#sounds',['经典','轻柔','木质','电子'],i=>{
 if(!user)return;
 audio??=new AudioContext();audio.resume();const t=audio.currentTime;
 for(let k=0;k<(i===3?2:1);k++){const osc=audio.createOscillator(),g=audio.createGain(),start=t+k*.047;
 osc.type=['triangle','sine','triangle','sine'][i];osc.frequency.value=[2350,1130,580,1600][i]+k*660;
 g.gain.setValueAtTime(.17,start);g.gain.exponentialRampToValueAtTime(.0001,start+[.034,.052,.08,.06][i]);osc.connect(g).connect(audio.destination);osc.start(start);osc.stop(start+.1)}
 animate($('.pod'),[{scale:1},{scale:.985},{scale:1}],160)
 });user=true;$('.pod').style.cursor='pointer';$('.pod').onclick=()=>$('#sounds button[aria-pressed=true]').click();
 }
 if(current===6){
 all('.waves i').forEach((el,i)=>el.style.animationDelay=-i*.061+'s');
 all('.rail span').forEach((el,i)=>{el.setAttribute('role','button');el.tabIndex=0;el.onkeydown=e=>{if(e.key==='Enter')el.click()};el.onclick=()=>{all('.rail span').forEach(s=>s.classList.toggle('live',s===el));$('.voice h2').textContent=['回到原曲','只听人声','留下伴奏'][i];all('.waves i').forEach((bar,k)=>{bar.style.background=k<[201,105,56][i]?'#ff483b':'#555559';bar.style.scale='1 '+[1.1,.96,.58][i]})}})
 }
 if(current===7){
 const box=$('#float');let drag,wide=false,size=224;
 const desk=$('.desktop');let lastTall=tall;
 addEventListener('resize',()=>{
  if(lastTall!==tall){box.style.left=box.style.top='';lastTall=tall;drag=null}
  fit()
 });
 function place(x,y){
  box.style.left=clamp(x,desk.offsetLeft+12,desk.offsetLeft+desk.offsetWidth-box.offsetWidth-32)+'px';
  box.style.top=clamp(y,desk.offsetTop+96,desk.offsetTop+desk.offsetHeight-box.offsetHeight-86)+'px';
 }
 function fit(){
  const img=$('#float img'),cx=box.offsetLeft+box.offsetWidth/2,cy=box.offsetTop+box.offsetHeight/2;
  size=Math.min(size,Math.floor((desk.offsetHeight-182)/2.253));
  const src=film+(wide?'landscape':'portrait')+'.webp';if(img.getAttribute('src')!==src)img.src=src;
  img.style.width=(wide?size*2.253:size)+'px';
  img.style.height=(wide?size:size*2.253)+'px';
  place(cx-box.offsetWidth/2,cy-box.offsetHeight/2)
 }
 box.onpointerdown=e=>{e.stopPropagation();box.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,box.offsetLeft,box.offsetTop]};
 box.onpointermove=e=>{if(drag)place(drag[2]+(e.clientX-drag[0])/scale,drag[3]+(e.clientY-drag[1])/scale)};
 box.onpointerup=box.onpointercancel=()=>drag=null;
 $('#floating').innerHTML='<button>横放 ↻</button><button aria-label="缩小">−</button><button aria-label="放大">＋</button>';
 all('#floating button').forEach((el,i)=>el.onclick=()=>{if(i===0){wide=!wide;el.textContent=wide?'竖放 ↻':'横放 ↻'}else size=clamp(size+(i===1?-35:35),119,294);fit()})
 }
 if(current===8){
 let provider=0,selected=3;
 function list(){
 const query=$('input').value.toLowerCase();$('#songs').innerHTML=arr(6,k=>{const i=(k+provider*2+3)%6;return (titles[i]+' Kanye West').toLowerCase().includes(query)?'<button data-id="'+i+'" aria-pressed="'+(selected===i)+'"><img loading="lazy" src="media/art'+i+'.webp"><span>'+titles[i]+'<small>Kanye West</small></span></button>':''})||'未找到歌曲';
 all('#songs button').forEach(el=>el.onclick=()=>{selected=+el.dataset.id;$('.display img').src=film+'now'+selected+'.webp';list()})}
 choices('#sources',['网易云音乐','QQ 音乐','酷狗音乐'],i=>{provider=i;list()});$('input').oninput=list;
 }
 if(current===9){
 const swatches=[['#f8f5ed','#a97319','#40241a'],['#924685','#ffc475','#35203e'],['#f38e4b','#242222','#e9baa0'],['#ef273a','#d5a175','#711426'],['#d7dbdf','#ee3015','#27292b'],['#162941','#a0b2c4','#394958']];
 choices('#covers',titles.map((s,i)=>'<img data-src="media/art'+i+'.webp" alt="'+s+'">'),k=>{
 $('#art').src=film+'art'+k+'.webp';const colors=swatches[k];choices('#palette',['','',''],i=>{let h=colors[i];main.style.backgroundColor=h;main.style.setProperty('--sleeve-tone',h);const rgb=h.match(/[0-9a-f]{2}/gi).map(v=>parseInt(v,16));main.classList.toggle('dark',rgb[0]*.299+rgb[1]*.587+rgb[2]*.114<135)});
 all('#palette button').forEach((el,i)=>{el.style.background=colors[i];el.setAttribute('aria-label',colors[i])})},0)
 }

}

