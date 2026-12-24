import {handleNeteaseH5Request} from '../worker/netease-h5.js'
export {NeteaseH5Sessions} from '../worker/netease-h5-session-object.js'

// Serve the PWA at the origin root. Authorization callbacks and HttpOnly sessions
// must stay on this same origin. No desktop API or generic proxy is exposed.
export default {
 async fetch(request,env){
   const url=new URL(request.url)
   if(!url.pathname.startsWith('/api/'))return env.ASSETS.fetch(request)
   const missing=()=>Response.json({available:false},{status:404,headers:{'Cache-Control':'no-store'}})
   if(url.protocol!=='https:'||url.origin!==env.MOBILE_ORIGIN)return missing()
   if(url.pathname.startsWith('/api/netease/'))return await handleNeteaseH5Request(request,env)||missing()
   const match=url.pathname.match(/^\/api\/(qq|kugou)\/(status|web\/(?:start|callback|play|lyrics)|logout|sync|playlists\/[a-zA-Z0-9_-]{1,100})$/)
   if(!match)return missing()
   const binding=match[1]==='qq'?env.QQ_ACCOUNT:env.KUGOU_ACCOUNT
   if(!binding)return missing()
   const route=match[2],callback=route==='web/callback'
   const post=['web/start','web/play','web/lyrics','logout','sync'].includes(route)
   if(request.method!==(post?'POST':'GET')||(!callback&&(
     (post&&request.headers.get('Origin')!==url.origin)||
     (request.headers.has('Sec-Fetch-Site')&&request.headers.get('Sec-Fetch-Site')!=='same-origin')
   )))return missing()
   const headers=new Headers({'Content-Type':'application/json','Origin':url.origin})
   const prefix='__Host-cadovell-'+match[1]+'-'
   headers.set('Cookie',(request.headers.get('Cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(prefix)).join('; '))
   const response=await binding.fetch(new Request(request,{headers,redirect:'manual'}))
   const out=new Response(response.body,response)
   out.headers.set('Cache-Control','no-store')
   return out
 }
}
