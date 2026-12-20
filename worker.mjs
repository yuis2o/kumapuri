const reply=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),n=>n.toString(16).padStart(2,'0')).join('');
async function gallery(req,b,url){
 const h=req.headers,m=req.method;
 const route=url.pathname.match(/^\/api\/stamps(?:\/(\d{13}-[a-f0-9-]{36})(\/report)?)?$/);
 if(!route)return reply({},404);
 if(!b)return reply({error:'storage unavailable'},503);
 const [,id,report]=route;
 const key='gallery/'+id;
 if(m==='GET'){
  if(!id){
   const page=await b.list({prefix:'gallery/',limit:12,cursor:url.searchParams.get('cursor')||undefined});
   return reply({ids:page.objects.map(o=>o.key.slice(8)),cursor:page.truncated?page.cursor:null});
  }
  const obj=await b.get(key);
  return obj?new Response(obj.body,{headers:{'content-type':'application/octet-stream','cache-control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}}):reply({},404);
 }
 if(h.get('Origin')!==url.origin)return reply({},403);
 const ip=h.get('cf-connecting-ip'),token=h.get('x-stamp-token')||'';
 if(report&&m==='POST'){
  if(!await b.head(key))return reply({},404);
  const prefix='reports/'+id+'/';
  await b.put(prefix+await hash(id+(ip||h.get('user-agent'))),'1');
  if((await b.list({prefix,limit:3})).objects.length>=3)await b.delete(key);
  return reply({});
 }
 if(!/^[0-9a-f]{64}$/.test(token))return reply({},403);
 const owner=await hash(token);
 if(!id&&m==='POST'){
  if(h.get('content-type')!=='application/octet-stream'||Number(h.get('content-length'))!==262144)return reply({},400);
  const data=new Uint8Array(await req.arrayBuffer());
  if(data.length!==262144||!data.some((v,i)=>i%4===3&&v))return reply({},400);
  if(ip){
   const rate='quota/'+await hash('kumapuri'+ip);
   const last=await b.head(rate);
   if(last&&Date.now()-last.uploaded.getTime()<8000)return reply({},429);
   await b.put(rate,'1');
  }
  const id=(9999999999999-Date.now())+'-'+crypto.randomUUID();
  await b.put('gallery/'+id,data,{customMetadata:{owner}});
  return reply({id});
 }
 if(id&&m==='DELETE'){
  const obj=await b.head(key);
  if(obj&&obj.customMetadata.owner!==owner)return reply({},403);
  await b.delete(key);return reply({});
 }
 return reply({},405);
}
export default {async fetch(req,env){
 const url=new URL(req.url);
 if(url.pathname.startsWith('/api/'))return gallery(req,env.BUCKET,url);
 const file=files[url.pathname==='/'?'/index.html':url.pathname];
 if(!Array.isArray(file))return reply({},404);
 return new Response(req.method==='HEAD'?null:Uint8Array.from(atob(file[1]),c=>c.charCodeAt(0)),{headers:{'content-type':file[0],'cache-control':'no-cache','x-content-type-options':'nosniff'}});
}};
