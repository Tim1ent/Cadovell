const hosts={netease:['music.163.com'],qq:['y.qq.com','graph.qq.com'],kugou:['www.kugou.com','open.kugou.com']}
export function authorizeUrl(provider,raw){
 const url=new URL(raw)
 if(url.protocol!=='https:'||url.port||url.username||url.password||!hosts[provider]?.includes(url.hostname))throw Error('平台未返回有效授权页')
 return url.href
}
export async function accountApi(provider,route,body,signal){
 if(!Object.hasOwn(hosts,provider))throw Error('未知音乐平台')
 const response=await fetch('/api/'+provider+'/'+route,{
  cache:'no-store',credentials:'same-origin',redirect:'error',signal:signal||AbortSignal.timeout(20000),
  ...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 })
 if(response.status===401)throw Object.assign(Error('登录已过期，请重新登录'),{expired:true})
 if(response.status===404&&route==='status')return {available:false}
 const value=await response.json()
 if(!response.ok)throw Error(value.error||'平台连接失败')
 return value
}
export async function playlistSongs(read,id,limit=Infinity){
 if(!/^[a-zA-Z0-9_-]{1,100}$/.test(id))throw Error('歌单编号无效')
 const songs=[],seen=new Set()
 let offset=0
 for(let page=0;page<500;page++){
  const data=await read('playlists/'+id+'?offset='+offset)
  if(!Array.isArray(data.songs))throw Error('歌单返回格式异常')
  for(const song of data.songs){
   if(!song.remoteId||seen.has(song.remoteId))continue
   seen.add(song.remoteId);songs.push(song)
   if(songs.length>=limit)return songs
  }
  const size=Number(data.pageSize)||data.songs.length
  if(!Number.isSafeInteger(size)||size<1||offset+size>=Number(data.total)||data.total==null)return songs
  offset+=size
 }
 throw Error('歌单过大，请分批同步')
}
