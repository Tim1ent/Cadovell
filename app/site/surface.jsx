const panels=[null],$=s=>main.querySelector(s),all=s=>[...main.querySelectorAll(s)];
const positions=[0,0,2110,2670,3230,560,4660,5220,5780,6340,7910,8470,9030];
const sequence=[0,1,5,2,3,4,6,7,8,9,10,11,12];
const albumStops=n=>Array.from({length:n===9?8:6},(_,i)=>positions[n]+126*i+(i>5?(i-5)*64:0));
const ends=positions.map((p,i)=>p+({4:630,5:990,9:1010,12:800}[i]||0));
const last=ends[12],mix=(a,b,t)=>a+(b-a)*t,unit=x=>clamp(x,0,1);
const ref={current:null},focus=[2],empty=[];
for(let n=1;n<=12;n++){
 const panel=document.createElement('article');panel.className='frame '+({1:'hero',2:'hero',4:'dark',6:'dark',7:'float',10:'dark'})[n];
 panel.inert=true;panel.dataset.scene=n;panel.innerHTML='<section>'+scenes[n-1]().replaceAll('<img ',n===1?'<img ':'<img loading="lazy" ' )+'</section>';
 if(n>1)panel.querySelectorAll('img').forEach(el=>{el.decoding='async';el.fetchPriority='low'});main.append(panel);panels.push(panel);mount(panel,n);
}
main.insertAdjacentHTML('beforeend','<header><button class="brand">Cadovell</button><nav>'+['随身听','曲库','歌词','声音','外观'].map(s=>'<button>'+s+'</button>').join('')+'</nav><div class="heroActions"><button id="filmLink" aria-label="播放宣传片">▶　宣传片</button><span class="downloadOptions"><a class="open" href="https://pan.quark.cn/s/5399efe9ecca" target="_blank" rel="noopener noreferrer" title="Windows x64 · Beta 16 · 838 MB">夸克网盘下载 ↓</a><small class="directDownload"><a href="./Cadovell-Download-beta16-x64.exe" download>续传下载器</a> · <a href="__INSTALLER__" title="原版 · 1.17 GB">GitHub 直链</a></small></span></div></header><footer><div id="label" role="status"></div><div class="count"><button aria-label="上一屏">←</button><span id="num"></span><div class="track"><div></div></div><span class="muted">12</span><button aria-label="下一屏">→</button></div></footer>');
const card=(n,selector)=>panels[n].querySelector(selector);
function lyricView(host,words=excerpt){
 const root=createRoot(host);
 return (i,{w,h,size,font='Arial',accent='#c83245',marks=focus,ink=focus,align='left',flow=false,stroke=0,weight=400,boost=1.5})=>{
 root.render(createElement(LyricsSurface,{weight:stroke,scaleX:1.32,words,audioRef:ref,time:words[i].time+.001,playing:false,emphasis:true,emphasisSelection:'manual',colorSelection:'manual',emphasisIndices:marks,colorIndices:ink,accent,emphasisScale:boost,emphasisBaseSize:size,flow,alignEdges:true,className:'page-lyrics',style:{left:0,top:0,width:w,height:h,fontFamily:font,fontWeight:weight,fontSize:size,lineHeight:size*1.2+'px',textAlign:align}}))
 }
}
const lyrics=lyricView($('#liveLyrics')),studio=lyricView($('#type'),words),layoutText=lyricView($('#purewords'),words);
const paletteButtons=all('#covers button');
const paletteActions=paletteButtons.map(el=>el.onclick);
let hueIndex=-1;
function paletteProgress(p){
 const i=p>=915?7:p>=725?6:clamp(Math.round(p/126),0,5);
 if(hueIndex===i)return;
 hueIndex=i;
 const scan=i>5;
 panels[9].classList.toggle('reading',scan);
 $('#tones').hidden=scan;$('#inkDemo').hidden=!scan;
 paletteActions[scan?(i===6?5:2):i]();
 if(scan){
   showMatch(i===6);
   return;
 }
 $('#cover-count').textContent='0'+(i+1)+' / 06    '+albums[i];
 const art=$('#art');
 if(!reduced)art.animate([{opacity:.45,transform:'scale(1.035)'},{opacity:1,transform:'scale(1)'}],{duration:245,easing:'ease-out'});
}
paletteButtons.forEach((el,i)=>el.onclick=()=>visitCover(9,i));
const anchors=[2,6,9];let lastWord=-1,byLine=false;
$('#syncMode').onclick=()=>{
 byLine=!byLine;$('#syncMode').setAttribute('aria-pressed',byLine);
 $('#syncMode').textContent=byLine?'切回逐词':'逐行预览';
 const i=lastWord;lastWord=-1;reveal(Math.max(i,0));
};
function reveal(i){
 if(lastWord===i)return;lastWord=i;
 lyrics(byLine?(i<4?3:i<8?7:9):i,{w:922,h:624,size:122,boost:1.85,marks:anchors,ink:anchors});
 if(byLine){$('#wordCount').textContent=(i<4?'01':i<8?'02':'03')+' / 03';return}
 $('#wordCount').textContent=String(i+1).padStart(2,'0')+' / 10';
}
let font=0,effect=0,selected=focus;
function paint(){
 const size=Number($('.size input').value)*[.91,.82,.89,.55,.88,.83,.8][font];
 $('#type').classList.toggle('outline',effect===2);
 studio(3,{stroke:Number($("#inkWeight").value),w:792,h:650,size,font:['Anton','Georgia','pixel','Goldman','Caveat','Mansalva','Arial'][font],weight:font===6?700:400,marks:effect===1?empty:selected,ink:selected,accent:effect===2?'#151515':'#ff483b',boost:1.48});
}
function group(id,labels,action,first=0){
 const row=$(id);row.innerHTML=labels.map(x=>'<button>'+x+'</button>').join('');
 const set=i=>{[...row.children].forEach((el,k)=>el.setAttribute('aria-pressed',k===i));action(i)};
 [...row.children].forEach((el,i)=>el.onclick=()=>set(i));set(first)
}
group('#fonts',['海报','衬线','像素','霓虹','手写','随笔','粗黑'],i=>{font=i;paint()});group('#effects',['放大变色','变色','描边'],i=>{effect=i;paint()});$('.size input').oninput=paint;
$('#inkWeight').oninput=()=>{
 const v=Number($('#inkWeight').value);
 $('#type').style.setProperty('--inkStroke',(Math.abs(v)*(v<0?.00022:.00047))+'em');
 paint();
 card(10,'output').textContent=v?(v>0?'+':'')+v+'%':'默认';
};

$('#type').onclick=e=>{const el=e.target.closest('[data-time]');if(!el)return;const i=words.findIndex(w=>w.time===Number(el.dataset.time));if(i>=0){selected=selected.includes(i)?selected.filter(x=>x!==i):[...selected,i];paint()}};
group('#layouts',['居左','居中','居右','屏内'],i=>{
 const host=$('#purewords'),pod=card(11,'.pod'),mode=['left','center','right','inside'][i];
 const L=lyricLayout(1600,660,mode,false);pod.style.left=L.x+'px';pod.style.top='428px';pod.style.width=300*L.scale+'px';pod.style.height=676*L.scale+'px';pod.style.transition='left .42s';
 host.hidden=i===3;pod.hidden=i===3;
 $('#internal')?.remove();
 if(i===3){card(11,'section').insertAdjacentHTML('beforeend',at(666,127,'<img id="internal" src="media/portrait.webp" width="268">'));return}
 const a=L.area;Object.assign(host.style,{left:a.left+'px',top:(a.top+98)+'px',width:a.width+'px',height:a.height+'px'});
 layoutText(3,{w:a.width,h:a.height,size:i===1?136:120,align:a.align,flow:i===1,boost:1.55});
},1);
function pure(value){clean=value;main.classList.toggle('clean',value)}
$('#lock').onclick=e=>{e.stopPropagation();pure(true)};main.addEventListener('click',()=>{if(clean)pure(false)});

// The opening and wheel detail share one rigid body throughout the camera move.
const opening=panels[1],stage=card(1,'.stage'),hero=card(1,'.pod'),title=card(1,'.place'),mid=card(2,'.place'),endTitle=card(3,'.chapter');
card(1,'section').append(mid,endTitle);card(1,'section').prepend(stage);
const shell=document.createElement('div');shell.className='housing';hero.before(shell);
shell.append(hero);shell.insertAdjacentHTML('beforeend','<div class="back">Cadovell</div><div class="side left"></div><div class="side right"></div>');
hero.onclick=()=>{if(active===3)$('#sounds button[aria-pressed=true]').click();else if(active===4)step(1)};
const carrier=document.createElement('div');
carrier.className='carrier';main.append(carrier);carrier.append(shell);
const front=hero.querySelector('.display'),skin=hero.firstElementChild;
const graphite=skin.cloneNode();graphite.fetchPriority='low';graphite.src='media/device-black.webp';graphite.style.opacity=0;skin.after(graphite);
const frames=[[0,0,1600,900,455,440,310,23,-25,7],[61,106,1178,711,545,113,553,15,-16,4],[78,120,665,660,325,-51,702,0,0,0]];
function openingPose(y,intro){
 const part=clamp(y/560,0,2),k=part>=1?1:0,t=part-k;
 const [l,top,w,h,x,v,size,z,ry,rx]=frames[k].map((a,i)=>mix(a,frames[k+1][i],t));
 stage.style.transform=carrier.style.transform='translate3d('+l+'px,'+top+'px,0)';
 stage.style.clipPath=carrier.style.clipPath='inset(0 '+(1600-w)+'px '+(900-h)+'px 0 round '+Math.min(part,1)*43+'px)';
 
 shell.style.transform=pose(x,v,size,z,ry,rx);

 title.style.opacity=unit(1-part*1.7)*1;
 title.style.transform='translate3d('+(part*245)+'px,0,0)';
 mid.style.opacity=unit(1-Math.abs(part-1)*2.8);mid.style.transform='translateX('+(1-part)*260+'px)';
 endTitle.style.opacity=unit((part-1.23)*1.3);endTitle.style.transform='translateX('+(2-part)*580+'px)';
}
function pose(x,y,width,roll=0,yaw=0,pitch=0){
 return 'translate3d('+x+'px,'+y+'px,0) perspective(1650px) rotateZ('+roll+'deg) rotateY('+yaw+'deg) rotateX('+pitch+'deg) scale('+width/320+')';
}
const deck=card(4,'.deck'),display=card(4,'.display');
display.innerHTML='<div class="flow-display"><div class="screen-bar">↻　　　　7:28 PM　　　 ▰</div><div class="flow-row"></div><strong></strong><small>Kanye West</small></div>';
const albums=['The College Dropout','Graduation','The Life of Pablo','My Beautiful Dark Twisted Fantasy','Yeezus','ye'];
const order=[0,1,2,4,5,3];
const covers=[...deck.children];const row=card(4,'.flow-row');
row.innerHTML=order.map(i=>'<img loading="lazy" src="media/art'+i+'.webp">').join('');
const little=[...row.children];const caption=card(4,'.flow-display strong');
card(4,'section').insertAdjacentHTML('beforeend','<div class="album-step"></div>');
const albumStep=$('.album-step');
covers.forEach((el,i)=>{el.loading="lazy";el.src=film+'art'+order[i]+'.webp';el.onclick=()=>visitCover(4,i)});
card(4,'.pod').onclick=()=>step(1);
let lastAlbum=-1;
const hues=['#e1a339','#d254bb','#ff783c','#a5dbec','#689bc4','#f4314c'];
const aura=document.createElement('div');aura.className='aura';panels[4].prepend(aura);
const glows=order.map(i=>{const el=document.createElement('div');el.style.background='radial-gradient(ellipse 55% 82% at 50% 60%,'+hues[i]+'b3,transparent)';aura.append(el);return el});
const tabs=document.createElement('div');tabs.className='album-tabs';card(4,'section').append(tabs);
const albumButtons=order.map((j,i)=>{const el=document.createElement('button');el.innerText=titles[j];el.style.setProperty('--hue',hues[j]);el.onclick=()=>visitCover(4,i);tabs.append(el);return el});
const mono=covers.map(el=>{const gray=el.cloneNode();gray.className='mono';gray.style.filter='grayscale(1) brightness(.48)';gray.style.pointerEvents='none';el.before(gray);return gray});
let priorAlbum=-1;
function albumProgress(p){
 const a=clamp(p/126,0,5),index=Math.round(a);if(priorAlbum===a)return;priorAlbum=a;
 if(index!==lastAlbum){albumButtons.forEach((el,j)=>el.setAttribute('aria-pressed',j===index));lastAlbum=index;caption.textContent=albums[order[index]];albumStep.textContent='0'+(index+1)+'　/　06　　'+titles[order[index]]}
 covers.forEach((el,i)=>{
 let d=i-a;if(d>3)d-=6;if(d< -3)d+=6;
 const abs=Math.abs(d),sign=Math.sign(d),ease=clamp(d,-1,1);
 const focus=unit(1-Math.abs(i-a));
 glows[i].style.opacity=focus*.87;
 const saturation=smooth(1.91-abs);
 little[i].style.filter='grayscale('+(1-focus)+')';
 const alpha=unit((3-abs)*2.5)*smooth((abs-.43)/.4);mono[i].style.opacity=alpha;el.style.opacity=alpha*saturation;el.style.pointerEvents=alpha<.15?"none":"auto";
 mono[i].style.transform=el.style.transform='translate(-50%,-50%) translate3d('+(ease*320+d*197)+'px,'+(91-abs*45)+'px,'+(-120-abs*44)+'px) rotateY('+(-ease*33)+'deg) rotateZ('+d*3+'deg)';
 little[i].style.opacity=unit((3-abs)*2);
 little[i].style.transform='translate(-50%,-50%) translate3d('+(ease*74+d*32)+'px,0,'+(-abs*12)+'px) rotateY('+(-ease*64)+'deg)';
 })
}
const flowWindow=display.firstElementChild;
flowWindow.hidden=true;
front.append(flowWindow);
card(4,'.pod').remove();card(5,'.pod').remove();
const chassis=card(12,'.pod'),first=chassis.firstElementChild;
const layers=colors.map(([name],i)=>{const el=i?first.cloneNode():first;el.loading="lazy";el.removeAttribute('src');el.dataset.src='media/device-'+name+'.webp';if(i)chassis.insertBefore(el,card(12,'.display'));return el});
$('#dots').innerHTML=colors.map(([,name,c])=>'<button style="background:'+c+'" aria-label="'+name+'"></button>').join('');
const dots=all('#dots button');dots.forEach((el,i)=>el.onclick=()=>go(positions[12]+160*i));
let lastColor=-1;
function dye(x){const value=clamp(x/160,0,5),i=Math.round(value);
 layers.forEach((el,j)=>el.style.opacity=unit(1+value-j));
 if(i===lastColor)return;lastColor=i;
 const [name,label,color]=colors[i];
 $('#wash').style.backgroundColor='color-mix(in srgb,'+color+' 27%,#fafafa)';$('#huge').style.color=color;$('#huge').textContent=name.toUpperCase();$('#huge').style.fontSize=(name.length>4?432:530)+'px';$('#finish').textContent=label;$('#digit').textContent='0'+(i+1)+'  /  06';dots.forEach((el,j)=>el.setAttribute('aria-pressed',i===j));
}
const scanBox=$('#pickInk'),outline=scanBox.querySelector('i');
let area,firstCorner;
function showMatch(hand){
 area=hand?[.36,.36,.30,.212]:[.595,.017,.35,.102];
 $('#inkSample').style.font=hand?'500 133px Caveat':'700 94px Arial';
 $('#inkSample').textContent=hand?'Runaway':'RUNAWAY';
 syncSavedFace();
 $('#matchName').textContent=hand?'相近字体   Caveat':'相近字体   Arial Bold';
 $('#useInk').disabled=bookmark.disabled=false;
 drawSelection(area);
 animate(outline,[{clipPath:'inset(0 100% 100% 0)'},{clipPath:'inset(0)'}],460);
 animate($('#inkSample'),[{opacity:0,transform:'translateY(24px)'},{opacity:1,transform:'none'}],570);
}
function drawSelection([x,y,w,h]){
 Object.assign(outline.style,{left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%'});
}
function coord(e){
 const b=scanBox.getBoundingClientRect();
 return [unit((e.clientX-b.left)/b.width),unit((e.clientY-b.top)/b.height)];
}
scanBox.onpointerdown=e=>{
 if(!e.isPrimary)return;
 scanBox.setPointerCapture(e.pointerId);firstCorner=coord(e);
};
function selection(e){
 const [x,y]=firstCorner,[u,v]=coord(e);
 return [Math.min(x,u),Math.min(y,v),Math.abs(x-u),Math.abs(y-v)];
}
scanBox.onpointermove=e=>{if(firstCorner&&e.isPrimary)drawSelection(selection(e))};
scanBox.onpointercancel=()=>{firstCorner=null;drawSelection(area)};
scanBox.onpointerup=e=>{
 if(!firstCorner||!e.isPrimary)return;
 const [x,y,w,h]=selection(e),[l,t,a,b]=area;firstCorner=null;
 if((w<.02&&h<.02)|| (x<l+a&&x+w>l&&y<t+b&&y+h>t)){
   showMatch(hueIndex===6);
 }else{
   $('#matchName').textContent='请框选示例中的标题文字';
   $('#useInk').disabled=bookmark.disabled=true;drawSelection(area);
 }
};
scanBox.onclick=e=>{if(!e.detail)showMatch(hueIndex===6)};
$('#readArt').onclick=()=>visitCover(9,6);
$('#anotherInk').onclick=()=>visitCover(9,hueIndex===6?7:6);
$('#useInk').onclick=()=>{
 all('#fonts button')[hueIndex===6?4:6].click();clearGate();go(positions[10]);
};
const bookmark=$('#keepInk');
const savedFaces=new Set();
try{for(const face of JSON.parse(localStorage.getItem('cadovell:story-fonts')||'[]'))savedFaces.add(face)}catch{}
function syncSavedFace(){
 const stored=savedFaces.has(hueIndex);
 bookmark.textContent=stored?'已收藏 ✓':'收藏字体';
 bookmark.setAttribute('aria-pressed',stored);
 [4,6].forEach((i,j)=>all('#fonts button')[i].textContent=['手写','粗黑'][j]+(savedFaces.has(6+j)?' ★':''));
}
bookmark.onclick=()=>{
 if(savedFaces.has(hueIndex))savedFaces.delete(hueIndex);else savedFaces.add(hueIndex);
 try{localStorage.setItem('cadovell:story-fonts',JSON.stringify([...savedFaces]))}catch{}
 syncSavedFace()
};
syncSavedFace();
// Warm only the next chapter. Keep the dormant screens out of layout and paint.
const warmed=new Set();
function warmScene(id){
 if(!id||warmed.has(id))return;
 warmed.add(id);
 const panel=panels[id];
 if(id===7)panel.classList.add('with-wallpaper');
 if(id===4){flowWindow.hidden=false;little.forEach(el=>el.loading='eager')}
 for(const el of panel.querySelectorAll('img')){
  if(el.dataset.src){el.src=el.dataset.src;delete el.dataset.src}
  el.loading='eager';
  el.decode().catch(()=>{});
 }
 if(id===7){const wall=new Image();wall.src='media/bliss.webp';wall.decode().catch(()=>{})}
}
const cinema=document.querySelector('#cinema'),movie=cinema.querySelector('video');
$('#filmLink').onclick=()=>{cinema.showModal();movie.play().catch(()=>{})};
cinema.querySelector('button').onclick=()=>cinema.close();
cinema.onclose=()=>movie.pause();
cinema.onclick=e=>{if(e.target===cinema)cinema.close()};
