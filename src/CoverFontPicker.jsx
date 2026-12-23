import {useState,useRef,useEffect} from 'react';
import {ALL_FONTS} from './preferences.js';
import {Plus,Check} from '@phosphor-icons/react';

export function CoverFontPicker({analysis,prefs,setPrefs}){
  const [index,setIndex]=useState(0);
  const [region,setRegion]=useState(0);
  const [focused,setFocused]=useState(null);
  const [selecting,setSelecting]=useState(false);
  const [rect,setRect]=useState(null);
  const job=useRef(null),anchor=useRef(null);
  useEffect(()=>()=>job.current?.abort(),[]);
  const {match:primary,status}=focused||analysis||{};
  function reset(){
    job.current?.abort();
    setFocused(null);setRect(null);setRegion(0);setIndex(0);
  }
  function point(e){
    const b=e.currentTarget.getBoundingClientRect();
    const clamp=n=>Math.max(0,Math.min(1,n));
    return [clamp((e.clientX-b.left)/b.width),clamp((e.clientY-b.top)/b.height)];
  }
  function drag(e){
    if(anchor.current?.id!==e.pointerId)return;
    const {x,y}=anchor.current,[u,v]=point(e);
    const box=[Math.min(x,u),Math.min(y,v),Math.abs(x-u),Math.abs(y-v)];
    setRect(box);
    return box;
  }
  async function rescan(e){
    const box=drag(e);
    if(!box)return;
    anchor.current=null;
    if(box[2]<.025||box[3]<.015){setRect(null);return;}
    job.current?.abort();
    const controller=job.current=new AbortController();
    setRegion(0);setIndex(0);setFocused({status:'loading'});
    try{
      const {detectCoverFont}=await import('./cover-match.js');
      const match=await detectCoverFont(analysis.cover,AbortSignal.any([controller.signal,AbortSignal.timeout(60000)]),[],box);
      if(!controller.signal.aborted)setFocused({status:match?'ready':'empty',match});
    }catch{if(!controller.signal.aborted)setFocused({status:'error'});}
  }
  const parts=primary?[primary,...primary.alternatives]:[];
  const match=parts[region];
  const font=ALL_FONTS.find(f=>f.id===match?.ids[index]);
  const saved=font&&prefs.coverFonts.includes(font.id);
  const auto=prefs.followCoverFont;
  function save(){
    setPrefs(v=>({...v,coverFonts:saved?v.coverFonts.filter(id=>id!==font.id):[...new Set([...v.coverFonts,font.id])]}));
  }
  return <section className="cover-match" aria-label="封面字体">
    <div className="cover-match-heading"><span>封面字体</span>
      <button type="button" aria-pressed={auto} onClick={()=>setPrefs(v=>({...v,followCoverFont:!v.followCoverFont}))}>
        {auto&&<Check size={12}/>}跟随封面
      </button>
    </div>
    {analysis?.cover&&<div className="cover-scan">
      <button type="button" aria-pressed={selecting} onClick={()=>{reset();setSelecting(!selecting)}}>{selecting?'返回整张封面':'框选识别'}</button>
      {parts.length>2&&<select aria-label="全部文字区域" value={region} onChange={e=>{setRegion(Number(e.target.value));setIndex(0)}}>
        {parts.map((part,i)=><option key={i} value={i}>{i+1} · {part.text}</option>)}
      </select>}
    </div>}
    {selecting&&<div className="cover-crop"
      onPointerDown={e=>{if(e.button!==0||!e.isPrimary)return;e.currentTarget.setPointerCapture(e.pointerId);const [x,y]=point(e);anchor.current={id:e.pointerId,x,y};setRect(null)}}
      onPointerMove={drag} onPointerCancel={()=>{anchor.current=null;setRect(null)}} onPointerUp={rescan}>
      <img src={analysis.cover} referrerPolicy="no-referrer" alt="拖动框选需要识别的文字"/>
      {rect&&<span style={{left:rect[0]*100+'%',top:rect[1]*100+'%',width:rect[2]*100+'%',height:rect[3]*100+'%'}}/>}
    </div>}
    {!font?<div role="status">{!analysis?'暂无封面':status==='loading'?'正在识别封面文字…':focused?'请重新框选文字':status==='error'?
      <button type="button" onClick={analysis.retry}>未能读取 · 重试</button>:'未读出文字，可框选重试'}</div>:
      <>
        <div className="cover-detail">
          <img src={match.sample} alt="封面原字局部"/>
          {parts.length>1&&<button type="button" aria-label="切换封面文字区域" onClick={()=>{setRegion(i=>(i+1)%parts.length);setIndex(0)}}>换区域 {region+1}/{parts.length}</button>}
        </div>
        <div className="cover-match-sample">
          <img alt="" src={analysis.cover} referrerPolicy="no-referrer"/>
          <div><strong title={match.text} dir="auto" style={{fontFamily:font.family,fontWeight:font.weight||400,fontSize:match.text.length>10?21:29}}>{match.text}</strong>
            <small>{match.textReview?'文字待确认 · ':''}{match.fontReview?'字形待确认':'相近字体'} · {font.name}</small>
          </div>
        </div>
        <div className="cover-match-actions">
          {match.ids.length>1&&<button type="button" onClick={()=>setIndex(i=>(i+1)%match.ids.length)}>换一个 {index+1}/{match.ids.length}</button>}
          <button type="button" onClick={()=>setPrefs(v=>({...v,lyricsFont:font.id,followCoverFont:false}))} disabled={prefs.lyricsFont===font.id&&!auto}>{prefs.lyricsFont===font.id&&!auto?'已应用':'应用'}</button>
          <button type="button" aria-pressed={saved} onClick={save} title={saved?'从封面字体列表移除':'保存到普通与放大字体列表'}>
            {saved?<Check size={13}/>:<Plus size={13}/>}{saved?'已保存':'保存到列表'}
          </button>
        </div>
      </>}
  </section>;
}
