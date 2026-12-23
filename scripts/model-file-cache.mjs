import {createReadStream,createWriteStream} from 'node:fs';
import {mkdir,stat,rename,rm} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import path from 'node:path';

// Called only after worker/models.js has validated the fixed model allowlist.
// Stream to disk separately, and expose a file only after the download completes.
export function createModelFileFetcher({directory,fetcher=fetch,ttl=86400000}){
 const writing=new Map();
 return async(url,options)=>{
  const key=createHash('sha256').update(String(url)).digest('hex'),file=path.join(directory,key);
  const cached=async()=>{
   try{const info=await stat(file);if(Date.now()-info.mtimeMs>ttl)return null;
    return new Response(Readable.toWeb(createReadStream(file)),{headers:{'Content-Length':String(info.size),'Content-Type':String(url).endsWith('.json')?'application/json':'application/octet-stream'}});
   }catch{return null;}
  };
  let hit=await cached();if(hit)return hit;
  if(writing.has(key)){await writing.get(key);hit=await cached();if(hit)return hit;}
  const response=await fetcher(url,options);
  if(response.ok && response.body){
   try{await mkdir(directory,{recursive:true});}catch{return response;}
   const temporary=file+'.part-'+randomUUID();
   const copy=response.clone();
   const task=pipeline(Readable.fromWeb(copy.body),createWriteStream(temporary))
    .then(()=>rename(temporary,file)).catch(()=>rm(temporary,{force:true}).catch(()=>{})).finally(()=>writing.delete(key));
   writing.set(key,task);
  }
  return response;
 };
}
