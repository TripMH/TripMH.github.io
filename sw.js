/* TripMH offline app shell. Firebase APIs and authentication are never cached here. */
const CACHE_NAME = 'tripmh-offline-v54';
const CORE = ['index.html','manifest.json','cloud-config.js','tripmh-firebase-v1.js','icon-192x192.png','icon-512x512.png'];
const scope = new URL(self.registration.scope);
const urls = new Map(CORE.map(asset=>[new URL(asset,scope).pathname, new URL(asset,scope).href]));
const home = new URL('index.html',scope).href;
const config = new URL('cloud-config.js',scope).href;
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE_NAME).then(cache=>cache.addAll(CORE.map(asset=>new Request(new URL(asset,scope),{cache:'reload'})))));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('tripmh-offline-')&&k!==CACHE_NAME).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
async function networkFirst(cache,request,key) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),2500);
  try {
    const response=await fetch(request,{signal:controller.signal,cache:'no-cache'});
    if (response.ok) return response;
    if (response.status===404 && key===config) return new Response('window.TRIPMH_FIREBASE_CONFIG=null;',{headers:{'Content-Type':'text/javascript'}});
    return (await cache.match(key)) || response;
  } catch { return (await cache.match(key)) || Response.error(); }
  finally { clearTimeout(timer); }
}
self.addEventListener('fetch',event=>{
  if (event.request.method!=='GET') return;
  const url=new URL(event.request.url);
  if (url.origin!==scope.origin) return;
  const navigation=event.request.mode==='navigate' && [scope.pathname,new URL(home).pathname].includes(url.pathname);
  const key=navigation ? home : urls.get(url.pathname);
  if (!key) return;
  event.respondWith(caches.open(CACHE_NAME).then(async cache=>{
    if (navigation || key===config) {
      const response = await networkFirst(cache,event.request,key);
      if (response.ok) { try { await cache.put(key,response.clone()); } catch {} }
      return response;
    }
    return (await cache.match(key)) || fetch(event.request);
  }));
});
