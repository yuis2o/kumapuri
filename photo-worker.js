'use strict';

// Serve the current tab's PNG as an inline image. No server request, cache,
// persistent store, list of clients or cross-tab lookup is needed.
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('message',event=>{
  // An existing registration can be active before a newly opened tab
  // is controlled (for example when the page was restored).
  if(event.data==='attach-photo-tab'&&event.source?.type==='window')
    event.waitUntil(self.clients.claim());
});
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(url.origin!==self.location.origin||!url.pathname.startsWith('/kumapuri/__local-png/'))return;
  event.respondWith(localPNG(event,url).catch(missing));
});

function missing(){
  return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
}

async function localPNG(event,url){
  const match=/^\/kumapuri\/__local-png\/[a-f0-9]{32}\/((?:01|main|tab|kumapuri)(?:-large)?\.png)$/.exec(url.pathname);
  if(!match||url.search||!event.clientId||event.request.method!=='GET'||
      !['image',''].includes(event.request.destination))return missing();
  const page=await self.clients.get(event.clientId);
  if(!page||page.type!=='window')return missing();
  const {port1,port2}=new MessageChannel();
  const image=await new Promise(resolve=>{
    const done=file=>{clearTimeout(timer);port1.close();resolve(file)};
    const timer=setTimeout(()=>done(null),1800);
    port1.onmessage=e=>done(e.data);
    port1.onmessageerror=()=>done(null);
    page.postMessage({type:'local-png',path:url.pathname},[port2]);
  });
  if(!(image instanceof Blob)||image.type!=='image/png')return missing();
  return new Response(image,{headers:{
    'Content-Type':'image/png',
    'Content-Disposition':'inline; filename="'+match[1]+'"',
    'Content-Length':String(image.size),
    'Cache-Control':'private, no-store',
    'Cross-Origin-Resource-Policy':'same-origin',
    'X-Content-Type-Options':'nosniff'
  }});
}
