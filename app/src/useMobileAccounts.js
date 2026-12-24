import {useEffect,useRef,useState} from 'react'
import {accountApi,authorizeUrl,playlistSongs} from './mobile-library.js'
import {PROVIDER_NAMES} from './cloud-music.js'

export function useMobileAccounts(onLost,onError,onSongs,likedPlaylist){
 const [accounts,setAccounts]=useState({})
 const live=useRef({}),callbacks=useRef({})
 callbacks.current={onLost,onError,onSongs}
 function update(provider,patch){
  const next={...live.current,[provider]:{...live.current[provider],...patch}}
  live.current=next;setAccounts(next)
 }
 async function run(provider,action,params={}){
  const prior=live.current[provider]
  if(action==='status'&&prior?.pending)return
  if(action==='login'){
   try{
    const {authorizationUrl}=await accountApi(provider,'web/start',{})
    location.assign(authorizeUrl(provider,authorizationUrl))
   }catch(e){update(provider,{error:e.message})}
   return
  }
  const token=action==='songs'?prior?.token:{}
  if(!token)return
  const valid=()=>live.current[provider]?.token===token
  const read=route=>accountApi(provider,route)
  if(action!=='songs')update(provider,{token,pending:true,error:'',phase:prior?.phase==='connected'?'connected':'syncing'})
  const clear=()=>{
   update(provider,{token:null,pending:false,phase:'closed',lists:[],importProgress:null})
   if(prior?.phase==='connected')callbacks.current.onLost(provider)
  }
  try{
   if(action==='disconnect'){
    await accountApi(provider,'logout',{})
    if(valid())clear()
    return
   }
   if(action==='songs'){
    const songs=await playlistSongs(read,params.id)
    if(valid())return {songs}
    return
   }
   const data=action==='sync'?await accountApi(provider,'sync',{}):await read('status')
   if(!valid())return
   if(!data.available||!data.loggedIn){clear();update(provider,{available:!!data.available});return}
   const lists=(data.library?.playlists||[]).map(item=>({...item,saved:item.owned===false,count:item.trackCount}))
   const favorite=likedPlaylist(lists)
   const revision=data.library?.updatedAt
   const failed=data.sync?.stage==='error'
   update(provider,{available:true,phase:'connected',lists,revision,syncState:failed?'failed':lists.length?'ready':'empty',error:data.sync?.error||''})
   if(failed||!favorite||(action==='status'&&revision!=null&&prior?.revision===revision&&prior?.importProgress?.state==='ready'))return
   update(provider,{importProgress:{state:'loading'}})
   try{
    const songs=await playlistSongs(read,favorite.id,20)
    if(!valid())return
    callbacks.current.onSongs(provider,favorite,songs)
    update(provider,{importProgress:{state:'ready',count:songs.length}})
   }catch(e){
    if(e.expired)throw e
    if(valid())update(provider,{importProgress:{state:'failed'}})
   }
  }catch(e){
   if(!valid())return
   if(e.expired)clear()
   if(action==='songs')throw e
   update(provider,{...(prior?.phase!=='connected'?{token:null,pending:false,phase:'closed'}:{}),error:e.message})
  }finally{
   if(action!=='songs'&&valid())update(provider,{pending:false})
  }
 }
 useEffect(()=>{
  if(!import.meta.env.VITE_MOBILE_ACCOUNTS)return
  const providers=import.meta.env.VITE_MOBILE_ACCOUNTS.split(',').filter(p=>Object.hasOwn(PROVIDER_NAMES,p))
  const refresh=()=>{
   if(document.hidden||!navigator.onLine)return
   for(const provider of providers)void run(provider,'status')
  }
  refresh()
  const timer=setInterval(refresh,15*60*1000)
  window.addEventListener('online',refresh)
  window.addEventListener('pageshow',refresh)
  document.addEventListener('visibilitychange',refresh)
  return ()=>{
   clearInterval(timer)
   live.current={}
   window.removeEventListener('online',refresh)
   window.removeEventListener('pageshow',refresh)
   document.removeEventListener('visibilitychange',refresh)
  }
 },[])
 return {accounts,run,local:false,mobile:true}
}
