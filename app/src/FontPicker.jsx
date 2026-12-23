import {Heart} from '@phosphor-icons/react';
import {useId} from 'react';
import {ALL_FONTS,LYRIC_FONTS,normalizeFontFavorites} from './preferences.js';
export function FontPicker({label,ariaLabel,value,onChange,prefs,setPrefs,allowAuto=false}){
 const id=useId();
 const favorites=normalizeFontFavorites(prefs.fontFavorites);
 const starred=ALL_FONTS.filter(f=>favorites.includes(f.id));
 const covers=ALL_FONTS.filter(f=>!favorites.includes(f.id)&&prefs.coverFonts?.includes(f.id));
 const handwritten=ALL_FONTS.filter(f=>['cover-mansalva','cover-gochi-hand'].includes(f.id)&&!starred.includes(f)&&!covers.includes(f));
 const rest=ALL_FONTS.filter(f=>!favorites.includes(f.id)&&!covers.includes(f)&&!handwritten.includes(f)&&(LYRIC_FONTS.includes(f)||value===f.id));
 const actual=value==='auto'?prefs.lyricsFont:value,chosen=ALL_FONTS.find(f=>f.id===actual),saved=favorites.includes(actual);
 const options=fonts=>fonts.map(f=><option key={f.id} value={f.id}>{f.name}</option>);
 return <div className="lyric-font-picker font-favorites-picker"><label htmlFor={id}>{label}</label><div>
  <select id={id} aria-label={ariaLabel} value={value} onChange={e=>onChange(e.target.value)}>
   {allowAuto&&<option value="auto">跟随普通样式</option>}
   {starred.length>0&&<optgroup label="我的收藏">{options(starred)}</optgroup>}
   {covers.length>0&&<optgroup label="封面字体">{options(covers)}</optgroup>}
   {handwritten.length>0&&<optgroup label="英文手写">{options(handwritten)}</optgroup>}
   {starred.length||covers.length||handwritten.length?<optgroup label="其他字体">{options(rest)}</optgroup>:options(rest)}
  </select>
  <button type="button" className="font-favorite" aria-label={`${saved?'取消收藏':'收藏'}${label} ${chosen?.name||''}`} aria-pressed={saved} title={saved?'取消收藏此字体':'收藏此字体，优先显示'} onClick={()=>setPrefs(v=>{const list=normalizeFontFavorites(v.fontFavorites);return {...v,fontFavorites:list.includes(actual)?list.filter(id=>id!==actual):[...list,actual]};})}><Heart size={17} weight={saved?'fill':'regular'}/></button>
 </div></div>;
}
