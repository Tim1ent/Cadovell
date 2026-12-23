// Classify explicit legal notices, never generic lyric words such as "版权"
// or "任何人" on their own. Raw source text is retained separately by callers.
export function lyricLineContent(line){
  return String(line).replace(/\[[^\]]*\]/g,'').replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g,'').replace(/\(\d+,\d+,\d+\)/g,'');
}
const compact=text=>text.normalize('NFKC').replace(/[\s\u200b-\u200d\ufeff]/gu,'').toLowerCase().replace(/^[（(【「『“‘"'—–·*]+/u,'');
const declaration=/^(?:(?:版权声明|版權聲明|版权提示|版權提示|版权说明|版權說明)(?:[:：]|$)|(?:版权所有|版權所有)(?:[:：]|$)|[©℗](?:\d{4}|copyright)|allrightsreserved[.!。]*$|copyright(?:notice|statement)[:：])/u;
const restriction=/^(?:(?:未经|未經)(?:(?:著作权|著作權|版权|版權)(?:人|方|所有人|所有者)?|权利人|權利人|本公司|本作品).{0,30}(?:许可|許可|授权|授權)|(?:未经|未經)(?:书面|書面)?(?:许可|許可|授权|授權)[，,:：]?(?:不得|禁止)(?:翻唱|翻录|翻錄|复制|複製|使用|传播|傳播|商业|商業))/u;
const continuation=/^(?:(?:任何(?:人|单位|單位|组织|組織)|任何第三方)(?:均|都)?(?:不得|禁止)(?:以任何(?:方式|形式)|以任何[，,。]*$|使用|复制|複製|翻唱|翻录|翻錄|传播|傳播|擅自)|不得(?:以任何(?:方式|形式)|以任何[，,。]*$|翻唱|翻录|翻錄|复制|複製|使用|传播|傳播|擅自)|以任何(?:方式|形式)(?:使用|复制|複製|传播|傳播|翻唱|翻录|翻錄)|(?:方式|形式)(?:使用|复制|複製|传播|傳播|对本|對本)|(?:对本|對本|本)(?:作品|歌曲|录音|錄音).{0,24}(?:复制|複製|使用|全部|部分|内容|內容|传播|傳播)|(?:进行|進行)(?:复制|複製|翻唱|翻录|翻錄|传播|傳播)|(?:复制|複製|翻唱|翻录|翻錄|传播|傳播)[、，,及和或]|(?:否则|否則|违者|違者|本公司保留|保留追究).{0,30}(?:必究|法律|责任|責任|权利|權利)|without(?:prior)?written(?:permission|consent)|(?:unauthori[sz]ed|nopartofthis(?:recording|work)).{0,80}(?:copy|copi|reproduc|distribut|broadcast))/u;

export function nonLyricLineMask(lines){
  const text=lines.map(compact),removed=new Set();let legal=false;
  for(let i=0;i<text.length;i++){
    if(!text[i])continue;
    if(declaration.test(text[i])||restriction.test(text[i])){removed.add(i);legal=true;continue;}
    // Some providers split even the formal permission clause across timestamps.
    // Join only a bounded prefix; stop as soon as an explicit notice is proven.
    let joined=text[i],through=-1;
    if(/^(?:未经|未經|版权声|版權聲)/u.test(joined)){
      for(let j=i+1;j<Math.min(text.length,i+4)&&joined.length<180;j++){
        joined+=text[j];
        if(declaration.test(joined)||restriction.test(joined)){through=j;break;}
      }
    }
    if(through>=0){for(;i<=through;i++)removed.add(i);i--;legal=true;continue;}
    if(legal&&continuation.test(text[i])){removed.add(i);continue;}
    // A normal sung line ends the block. Never truncate everything after a
    // copyright marker: genuine verses can follow metadata at the beginning.
    legal=false;
  }
  return removed;
}
export function cleanTimedLyricText(text){
  const lines=text.split(/\r?\n/),removed=nonLyricLineMask(lines.map(lyricLineContent));
  return removed.size?lines.filter((_,i)=>!removed.has(i)).join('\n'):text;
}
export function cleanLyricRows(rows,textOf=row=>row.text,breakOf=row=>row.breakBefore){
  const groups=[];
  for(const row of rows){if(!groups.length||breakOf(row))groups.push([]);groups.at(-1).push(row);}
  const removed=nonLyricLineMask(groups.map(group=>group.map(textOf).join(' ')));
  return removed.size?groups.flatMap((group,i)=>removed.has(i)?[]:group):rows;
}
