import {useEffect,useRef,useState} from 'react';
import {X,DotsSix,MinusCircle,MusicNote} from '@phosphor-icons/react';
import Shredder from './components/Shredder.jsx';
import './song-import.css';

const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export function SongImport({items,open,onClose,onReorder,onRemove,onConfirm,error}){
 const root=useRef(null),scroll=useRef(null),moving=useRef(null);
 const [position,setPosition]=useState(null),[movingPaper,setMovingPaper]=useState(false);
 useEffect(()=>{if(!open||!root.current)return;const update=()=>setMovingPaper(!!root.current?.querySelector('.shredder__slot[data-active]'));const observer=new MutationObserver(update);observer.observe(root.current,{subtree:true,childList:true,attributes:true,attributeFilter:['data-active']});update();return()=>observer.disconnect();},[open]);
 function fit(p){return {x:clamp(p.x,12,innerWidth-Math.min(390,innerWidth-24)-12),y:clamp(p.y,12,Math.max(12,innerHeight-Math.min(430,innerHeight-24)-12))};}
 useEffect(()=>{const resize=()=>{moving.current=null;setPosition(p=>p?fit(p):p);};addEventListener('resize',resize);return()=>removeEventListener('resize',resize);},[]);
 if(!open)return null;
 function moveStart(e){if(e.button!==0||!e.isPrimary||e.target.closest('.queue-close'))return;e.preventDefault();const r=root.current.getBoundingClientRect();moving.current={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.x,top:r.y};e.currentTarget.setPointerCapture(e.pointerId);}
 function move(e){const m=moving.current;if(m?.id!==e.pointerId)return;setPosition(fit({x:m.left+e.clientX-m.x,y:m.top+e.clientY-m.y}));}
 function stop(){moving.current=null;}
 function shred(song){onRemove(song);requestAnimationFrame(()=>{if(!root.current?.contains(document.activeElement))root.current?.querySelector('.queue-close')?.focus({preventScroll:true});});}
 return <aside ref={root} className="song-import" aria-label="导入歌曲" style={position?{left:position.x,top:position.y,right:'auto',bottom:'auto'}:undefined} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose();}}}>
  <header className="queue-heading" tabIndex={0} aria-label="移动导入面板" onKeyDown={e=>{const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!delta||e.target!==e.currentTarget)return;e.preventDefault();const r=root.current.getBoundingClientRect(),step=e.shiftKey?40:10;setPosition(fit({x:r.x+delta[0]*step,y:r.y+delta[1]*step}));}} onPointerDown={moveStart} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}>
   <h2>导入歌曲 <small>{items.length} 首</small></h2>
   <button className="queue-close" onClick={onClose} aria-label="收起导入面板"><X size={18}/></button>
  </header>
  {items.length?<>
   <div className="queue-scroll" ref={scroll} onPointerMoveCapture={e=>{if(e.buttons!==1||!e.target.closest('.shredder__item'))return;const r=scroll.current.getBoundingClientRect();if(e.clientY>r.bottom-30)scroll.current.scrollTop+=12;else if(e.clientY<r.top+30)scroll.current.scrollTop-=12;}}>
    <Shredder items={items} onShred={shred} onReorder={onReorder} width={390} height={Math.max(300,items.length*58+126)} inset={16} gap={8} feedSpeed={180} bite={18} stripWidth={10} curl={1} stripBackColor="#d9dce0" autoAnimate={false} loop={false} loopAfterDelete={false} fallHeight={100} color="#eeeeee" slitColor="#090a0b"
     renderItem={(song,index,actions)=><div className="queue-song" data-song-id={song.id}>
      <span className="queue-grip" title="拖动排序；Alt＋上下键调整顺序"><DotsSix size={15}/></span>
      <span className="queue-song-label"><strong>{song.title}</strong><small>{song.artist}</small></span>
      <button className="queue-delete" onClick={actions.shred} aria-label={`取消导入 ${song.title}`} title="碎纸移除"><MinusCircle size={17}/></button>
     </div>}/>
   </div>
  </>:<div className="queue-empty"><MusicNote size={24} weight="light"/><p>没有待导入的歌曲</p></div>}
  {error&&<p className="import-draft-error" role="alert">{error}</p>}
  <footer className="song-import-footer"><button className="song-import-confirm" onClick={()=>{if(!root.current?.querySelector('.shredder__slot[data-active]'))onConfirm();}} disabled={!items.length||movingPaper}>确认导入</button></footer>
 </aside>;
}
