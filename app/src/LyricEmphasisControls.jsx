import {useState} from 'react';
import {FontPicker} from './FontPicker.jsx';

export function LyricEmphasisControls({words,choice,onChange,prefs,setPrefs,granularity}){
  const [search,setSearch]=useState('');
  const [editing,setEditing]=useState(choice.mode==='manual'?'size':'color');
  const manual=choice.mode==='manual',manualColor=choice.colorMode==='manual';
  const color=manualColor&&(!manual||editing==='color'),kind=color?'变色':'放大';
  const field=color?'colorIndices':'indices',indices=choice[field]||[],selected=new Set(indices);
  const valid=granularity==='word'&&words.length>0;
  const matches=words.map((word,index)=>({word,index})).filter(({word})=>word.text.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const largeFont=!prefs.lyricsEmphasisFont||prefs.lyricsEmphasisFont==='auto'?prefs.lyricsFont:prefs.lyricsEmphasisFont;
  const scale=prefs.lyricsEmphasisScale??(largeFont==='neon'?3:1.5);
  function selectMode(mode){
    onChange({...choice,mode});
    if(mode==='manual')setEditing('size');
    if(mode==='manual'&&prefs.lyricsEmphasisMode==='color')setPrefs(v=>({...v,lyricsEmphasisMode:'mixed'}));
  }
  function toggle(index){const next=new Set(indices);if(next.has(index))next.delete(index);else next.add(index);onChange({...choice,[field]:[...next]});}
  return <div className="lyric-word-controls">
    <label className="lyric-font-picker"><span>放大词选择</span><select aria-label="放大词选择" value={choice.mode} onChange={e=>selectMode(e.target.value)}><option value="auto">自动选词</option><option value="manual">自选放大词</option></select></label>
    <label className="lyric-font-picker"><span>变色词选择</span><select aria-label="变色词选择" value={choice.colorMode||'auto'} onChange={e=>{onChange({...choice,colorMode:e.target.value});if(e.target.value==='manual')setEditing('color');}}><option value="auto">自动选词</option><option value="manual">自选变色词</option></select></label>
    <FontPicker label="放大词字体" ariaLabel="放大词字体" value={prefs.lyricsEmphasisFont||'auto'} onChange={value=>setPrefs(v=>({...v,lyricsEmphasisFont:value}))} prefs={prefs} setPrefs={setPrefs} allowAuto/>
    <label className="lyric-scale-control" htmlFor="lyric-emphasis-scale"><span>放大大小</span><output>{scale.toFixed(1)}×</output><input id="lyric-emphasis-scale" aria-label="放大倍数" type="range" min="1.1" max="5" step=".1" value={scale} onChange={e=>setPrefs(v=>({...v,lyricsEmphasisScale:Number(e.target.value)}))}/></label>
    {(manual||manualColor)&&<>
      {manual&&manualColor&&<div className="lyric-choice-tabs" role="group" aria-label="编辑重点词"><button type="button" aria-pressed={!color} onClick={()=>setEditing('size')}>放大词 · {choice.indices.length}</button><button type="button" aria-pressed={color} onClick={()=>setEditing('color')}>变色词 · {choice.colorIndices.length}</button></div>}
      <div className="lyric-word-summary"><span>{kind}已选 {indices.filter(i=>i<words.length).length} 个词</span><button type="button" onClick={()=>onChange({...choice,[field]:[]})} disabled={!indices.length}>清空选择</button></div>
      {valid?<>
        <input className="lyric-word-search" type="search" aria-label={`搜索${kind}词`} placeholder="搜索歌词中的词" value={search} onChange={e=>setSearch(e.target.value)}/>
        <div className="lyric-word-options" role="group" aria-label={`选择要${kind}的歌词词语`}>
          {matches.slice(0,300).map(({word,index})=><button key={index} type="button" aria-label={`${kind}第${index+1}个词：${word.text}`} aria-pressed={selected.has(index)} disabled={!Number.isFinite(word.time)||!/[\p{L}\p{N}]/u.test(word.text)} onClick={()=>toggle(index)}><span>{word.text}</span><small>{Number.isFinite(word.time)?`${Math.floor(word.time/60)}:${(word.time%60).toFixed(1).padStart(4,'0')}`:'待对齐'}</small></button>)}
          {!matches.length&&<p className="panel-footnote">没有匹配的歌词词语。</p>}
        </div>
        {matches.length>300&&<p className="panel-footnote">显示前 300 个匹配词，可搜索定位其他词。</p>}
      </>:<p className="panel-footnote">逐词歌词准备好后即可选择。</p>}
      <p className="panel-footnote">按本首歌保存，重复词可分别选择。自选变色只影响所选词，与放大选择独立；颜色使用下方强调颜色。</p>
    </>}
  </div>;
}
