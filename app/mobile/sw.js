const prefix='cadovell-mobile-'
const cacheName=prefix+'__VERSION__'
const core=__CORE__
const scope=self.registration.scope
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName)
 await cache.addAll(core.map(file=>new Request(new URL(file,scope),{cache:'reload'})))
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cacheName)await caches.delete(key)
 await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
 const r=event.request
 if(r.method!=='GET'||!r.url.startsWith(scope)||r.headers.has('Range'))return
 const url=new URL(r.url)
 if(r.mode==='navigate'&&(url.pathname===new URL(scope).pathname||url.pathname===new URL('index.html',scope).pathname)){
   event.respondWith(caches.open(cacheName).then(c=>c.match(new URL('index.html',scope))).then(hit=>hit||fetch(r)))
   return
 }
 event.respondWith((async()=>{
   const cache=await caches.open(cacheName)
   const hit=await cache.match(r)
   if(hit)return hit
   const res=await fetch(r)
   if(res.ok&&res.type==='basic'&&!url.search&&/\.(?:woff2|ttf|png|webp|js|css)$/.test(url.pathname)){
     try{await cache.put(r,res.clone())}catch{}
   }
   return res
 })())
})
