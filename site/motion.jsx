const lerp=mix,smooth=x=>unit(x)**2*(3-2*unit(x));

let animations=[],openingToken=0;
function cancelEntrance(){
 openingToken++;animations.forEach(a=>a.cancel());animations=[];
 main.classList.remove('preparing');
}
async function enter(){
 cancelEntrance();if(reduced)return;
 const token=openingToken;
 main.classList.add('preparing');
 await Promise.allSettled([skin.decode(),front.firstElementChild.decode(),document.fonts.load('700 100px dm')]);
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 if(token!==openingToken||target!==0)return;
 main.classList.remove('preparing');
 const opts={duration:1720,easing:'cubic-bezier(.22,.68,.24,1)',fill:'backwards'};
 animations=[
 shell.animate([{transform:pose(-360,617,244,-69,-207,21)},{transform:tall?pose(800,613,312,15,-16,4):pose(...frames[0].slice(4))}],opts),
 title.animate([{transform:'translate3d(115px,0,0)',opacity:0},{transform:'translate3d(0,0,0)',opacity:1}],{...opts,duration:1000,delay:480}),
 ];

}
function dissolveEntrance(){
 if(main.classList.contains('preparing')){cancelEntrance();return}
 if(!animations.length)return;
 // Hand off the current composite pose to the scroll camera without jumping.
 for(const a of animations){
 if(a.playState==='running'||a.playState==='pending'){
 const el=a.effect.target,s=getComputedStyle(el);
 const from={transform:s.transform,opacity:s.opacity};a.cancel();
 el.animate([from,{}],{duration:270,easing:'ease-out'});
 }else a.cancel()
 }
 animations=[];
}
const wheel=card(6,'.waves'),desktopView=card(7,'.desktop'),mini=$('#float'),lib=card(8,'.library'),songPod=card(8,'.pod'),sleeve=card(9,'.album'),wordsPanel=$('#type');
const layoutPod=card(11,'.pod'),albumTitle=card(4,'.place'),paletteTitle=card(9,'.place');
const laterContent=[...panels[12].querySelectorAll('#huge,.place,#digit')];
const voiceContent=card(6,'section'),deskTitle=card(7,'.place'),libraryContent=card(8,'section');
function switchScreen(t){
 flowWindow.style.opacity=t===0?'0':'1';
 flowWindow.style.clipPath=t===1?'none':'inset(0 '+(1-t)*100+'% 0 0)';
 front.firstElementChild.style.opacity=t===1?'0':'1';
}
function choreograph(i,t,a,b){
 // Every transform is a function of scroll position, including the reverse trip.
 const p=smooth(t),out=panels[a],inc=b?panels[b]:null;
 carrier.style.visibility=i<=5?'visible':'hidden';
 if(i<=3){
 openingPose(i===1?0:560+y-positions[2],1);switchScreen(0);graphite.style.opacity=0;
 }
 if(i===3&&t>0){
 // Unmask the macro shot and rotate the same player into Cover Flow.
 stage.style.opacity=1-smooth(p*2.75);endTitle.style.opacity=1-smooth(p*2.2);
 carrier.style.transform='none';
 const crop=1-smooth(p*2.8);
 carrier.style.clipPath='inset('+120*crop+'px '+857*crop+'px '+120*crop+'px '+78*crop+'px round '+43*crop+'px)';
 shell.style.transform=pose(lerp(403,800,p),lerp(69,516,1-(1-p)**3),lerp(702,308,1-(1-p)**3),-90*p,-26*Math.sin(p*Math.PI),10*Math.sin(p*Math.PI));
 switchScreen(smooth((p-.34)*3));
 inc.style.opacity=smooth((p-.28)/.68);
 endTitle.style.opacity=1-smooth(p*3.3);
 }else stage.style.opacity=1;
 if(i===1||i===5){
  const r=i===1?p:1-p;
  carrier.style.transform='none';carrier.style.clipPath='none';
  shell.style.transform=i===1?pose(lerp(455,1230,p),lerp(440,450,p),lerp(310,278,p),23*(1-p),-25*(1-p),7*(1-p)):
   pose(lerp(1230,606,p),lerp(450,219,p),lerp(278,553,p),15*p,-16*p,4*p);
  graphite.style.opacity=r;switchScreen(0);
  if(i===5&&b){openingPose(560,1);carrier.style.transform='none';carrier.style.clipPath='inset('+106*p+'px '+361*p+'px '+83*p+'px '+61*p+'px round '+43*p+'px)';
   shell.style.transform=pose(lerp(1230,606,p),lerp(450,219,p),lerp(278,553,p),15*p,-16*p,4*p)}
  card(5,'section').style.opacity=smooth((r-.48)*2);
  if(b)panels[5].style.clipPath='inset(0 '+(100-100*r)+'% 0 0)';
 }
 if(i===4){carrier.style.transform='none';carrier.style.clipPath='none';shell.style.transform=pose(800,516,308,-90);graphite.style.opacity=0;switchScreen(1)}
 if(activeSet.includes(4)){
 const f=i===3?1-p:i===4?p:0;
 albumTitle.style.opacity=1-smooth(f*2.6);deck.style.opacity=1-smooth(f*1.86);deck.style.transform='scale('+(1-.45*f)+')';
 tabs.style.opacity=albumStep.style.opacity=1-smooth(f*2.65);
 }
 if(i!==11||!b){layoutPod.style.opacity='';panels[11].style.opacity=1;laterContent.forEach(el=>el.style.opacity='')}
 if(i!==8||!b)paletteTitle.style.opacity='';
 if(i!==7||!b){mini.style.translate='';songPod.style.opacity='';}
 if(!b)return;
 if(reduced&&i!==5){inc.style.opacity=t;return}
 if(i===1||i===5)return;
 if(i===4){
 // Expand from the metal click wheel into the waveform.
 const radius=p*Math.hypot(990+panels[6].offsetWidth/2-800,516+panels[6].offsetHeight/2-450);
 inc.style.clipPath='circle('+radius+'px at calc(50% + 190px) calc(50% + 66px))';
 carrier.style.opacity=1-smooth(t*2.7);
 wheel.style.transform='scaleX('+(0.25+.75*p)+')';
 }else if(i===6){
 inc.style.opacity=smooth(p*1.35);
 voiceContent.style.opacity=1-smooth(p*2.5);
 deskTitle.style.opacity=smooth((p-.36)/.55);
 desktopView.style.transform='scale('+(1+.045*(1-p))+')';
 mini.style.translate='0 '+(66*(1-p))+'px';
 mini.style.opacity=smooth((p-.32)/.64);
 wheel.style.transform='translateY('+(-48*p)+'px)';
 }else if(i===7){
 inc.style.opacity=smooth((p-.32)/.68);
 mini.style.opacity=1-smooth(p/.46);
 deskTitle.style.opacity=1-smooth(p/.4);
 libraryContent.style.opacity=smooth((p-.46)/.48);
 lib.style.translate=85*(1-p)+'px 0';
 songPod.style.translate='0 '+48*(1-p)+'px';
 mini.style.translate='0 '+(-50*p)+'px';
 desktopView.style.transform='scale('+(1+.035*p)+')';
 }else if(i===8){
 inc.style.clipPath='circle('+(p*Math.hypot(main.offsetWidth,main.offsetHeight))+'px at 75% 42%)';
 card(8,'.place').style.opacity=1-smooth(p*2.15);paletteTitle.style.opacity=smooth((p-.62)*2.7);sleeve.style.transform='translate3d('+(1-p)*860+'px,'+(-62*(1-p))+'px,0) rotate('+(-7*p)+'deg) scale('+(.34+.66*p)+')';
 }else if(i===9){
 inc.style.clipPath='polygon(0 0,'+(120*p)+'% 0,'+(-20+120*p)+'% 100%,0 100%)';
 wordsPanel.style.translate=(1-p)*160+'px 0';
 }else if(i===10){
 inc.style.clipPath='inset('+(50-50*p)+'% 0 round '+(1-p)*90+'px)';
 }else if(i===11){
 // Move one body across the color field, with no doubled text or shell.
 const internal=$('#internal');
 const from=internal?800:parseFloat(layoutPod.style.left);
 const fromWidth=internal?268:parseFloat(layoutPod.style.width);
 const x=lerp(from,940,p),cy=lerp(428,450,p),width=lerp(fromWidth,304,p);
 const prior=internal||layoutPod;
 if(tall){
  out.style.opacity=1-smooth(p/.57);inc.style.opacity=smooth((p-.29)/.71);
  chassis.style.transform='translate(-50%,-50%) translateY('+((1-p)*90)+'px)';
  return;
 }
 prior.style.transform=(internal?'':'translate(-50%,-50%) ')+'translate3d('+(x-from)+'px,'+(cy-428)+'px,0) scale('+width/fromWidth+')';
 chassis.style.transform='translate(-50%,-50%) translate3d('+(x-940)+'px,'+(cy-450)+'px,0) scale('+width/304+')';
 inc.style.opacity=smooth(p);
 for(const el of laterContent)el.style.opacity=smooth((p-.5)*2);
 for(const el of panels[11].querySelectorAll('#purewords,#layouts,#lock'))el.style.opacity=1-smooth(p*2);
 }
}
function resetPoses(i){
 voiceContent.style.opacity=deskTitle.style.opacity=libraryContent.style.opacity='';
 if(i!==4){carrier.style.opacity=1;wheel.style.transform=''}
 if(i!==6)mini.style.opacity='';
 if(i!==6&&i!==7)desktopView.style.transform='';
 if(i!==7){lib.style.translate='';songPod.style.translate=''}
 if(i!==8){sleeve.style.transform='';card(8,'.place').style.opacity=''}
 if(i!==9)wordsPanel.style.translate='';
 if(i!==11){layoutPod.style.opacity='';chassis.style.transform='';layoutPod.style.transform='';for(const el of panels[11].querySelectorAll('#internal,#purewords,#layouts,#lock')){if(el.id==='internal')el.style.transform='';el.style.opacity=''}}
}

