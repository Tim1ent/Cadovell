import React,{useEffect,useState} from 'react'
const desktop=/Electron\//.test(navigator.userAgent)
const endpoint='/api/engines/'
export function EngineSetup(){
 const [data,set]=useState(null)
 const [show,open]=useState(false)
 async function request(action='status'){
  try{
   const res=await fetch(endpoint+action,{method:action==='status'?'GET':'POST'})
   if(!res.ok)throw Error()
   set(await res.json())
  }catch{set({status:'无法连接本机组件服务，请重试'})}
 }
 useEffect(()=>{
   if(!desktop)return
   const handler=async e=>{
    if(e.type==='loadedmetadata'&&e.target.tagName!=='AUDIO')return
    if(e.type==='click'&&!e.target.closest?.('.vocal-tool'))return
    try{
     const r=await fetch(endpoint+'status')
     if(!r.ok)return
     const info=await r.json()
     if(info.ready&&e.type!=='cadovell-engines')return
     if(e.type==='loadedmetadata'){
      if((!info.online&&!info.included)||localStorage.getItem('cadovell-engine-prompt-v2'))return
      localStorage.setItem('cadovell-engine-prompt-v2','seen')
     }
     set(info);open(true)
     if(info.included&&!info.ready&&!info.busy&&!info.status&&e.type!=='cadovell-engines'){request('install');return}
     if(!info.ready&&!info.busy&&info.online&&!info.status&&localStorage.getItem('cadovell-auto-engines')==='yes')request('install')
    }catch{}
   }
   window.addEventListener('loadedmetadata',handler,true);window.addEventListener('click',handler);window.addEventListener('cadovell-engines',handler)
   return ()=>{window.removeEventListener('loadedmetadata',handler,true);window.removeEventListener('click',handler);window.removeEventListener('cadovell-engines',handler)}
 },[])
 useEffect(()=>{if(!show||!data?.busy)return;const id=setInterval(()=>request(),850);return()=>clearInterval(id)},[show,data?.busy])
 if(!show||!data)return null
 return <div style={{position:'fixed',inset:0,zIndex:99999,display:'grid',placeItems:'center',background:'#14151855'}} onClick={()=>open(false)}>
 <div role="dialog" aria-label="本机音频组件" style={{width:'min(360px,92vw)',background:'#212224',color:'#fff',padding:24,borderRadius:20,boxShadow:'0 10px 40px #0003',fontSize:14}} onClick={e=>e.stopPropagation()}>
 <strong style={{fontSize:19}}>本机音频组件</strong>
 <p style={{lineHeight:1.7,margin:'16px 0',color:'#dededc'}}>{data.status||(data.ready?'已安装 · 人声分离与逐词对齐':'用于人声分离与逐词对齐，约 '+data.gb+' GB，建议预留 4 GB 空间。'+(data.included?'安装包已包含组件。':data.online?'':'请选择离线组件包所在文件夹。'))}</p>
 {data.busy&&<progress aria-label="安装进度" value={data.percent} max={100} style={{width:'100%'}}/>}
 <div style={{display:'flex',gap:12,alignItems:'center',marginTop:15,flexWrap:'wrap'}}>
 {!data.busy&&(data.included||data.online)&&<button style={{color:'white'}} onClick={()=>{localStorage.setItem('cadovell-auto-engines','yes');request('install')}}>{data.included?'安装内置组件':data.ready?'重新下载':data.status?'重试':'下载并安装'}</button>}
 {!data.busy&&<button style={{color:'#c2defb'}} onClick={()=>request('offline')}>{data.ready?'更换组件包':'选择离线包'}</button>}
 <button style={{marginLeft:'auto',color:'#ddd'}} onClick={()=>open(false)}>{data.busy?'后台继续':'关闭'}</button>
 </div></div></div>
}
