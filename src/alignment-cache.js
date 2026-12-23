const VERSION=5,DB='pocket-word-alignment',LIMIT=40;
const memory=new Map();
async function database(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(DB,1);
    request.onupgradeneeded=()=>request.result.createObjectStore('results',{keyPath:'key'});
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
}
export async function alignmentCacheKey(bytes,words,engine='browser'){
  const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
  return `${VERSION}:${engine}:${await digest(bytes)}:${await digest(new TextEncoder().encode(JSON.stringify(words.map(w=>w.spaceBefore===undefined?[w.text,w.time,!!w.breakBefore]:[w.text,w.time,!!w.breakBefore,w.spaceBefore]))))}`;
}
function valid(result,words){
  let last=-1;
  return result?.words?.length===words.length && result.words.every((w,i)=>{
    if(w.text!==words[i].text)return false;
    if(result.method==='tifa-native-v1'&&w.time===null)return true;
    if(!Number.isFinite(w.time)||w.time<0||w.time<last)return false;
    last=w.time;return true;
  });
}
export async function readAlignmentCache(key,words){
  if(!key)return null;
  let result=memory.get(key);
  if(!result){let db;try{db=await database();result=await new Promise((resolve,reject)=>{const r=db.transaction('results').objectStore('results').get(key);r.onsuccess=()=>resolve(r.result?.result);r.onerror=()=>reject(r.error);});}catch{}finally{db?.close();}}
  if(!valid(result,words))return null;
  return structuredClone({...result,cached:true});
}
export async function writeAlignmentCache(key,result){
  if(!key)return;
  memory.set(key,structuredClone(result));if(memory.size>LIMIT)memory.delete(memory.keys().next().value);
  let db;try{
    db=await database();
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('results','readwrite'),store=tx.objectStore('results');store.put({key,result,created:Date.now()});
      const all=store.getAll();all.onsuccess=()=>{const records=all.result.sort((a,b)=>b.created-a.created);records.slice(LIMIT).forEach(r=>store.delete(r.key));};
      tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });
  }catch{}finally{db?.close();}
}
