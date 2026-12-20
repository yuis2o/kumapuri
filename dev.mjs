import worker from './dist/server/index.js';
import http from 'node:http';
const option=name=>process.argv.includes(name)?process.argv[process.argv.indexOf(name)+1]:undefined;
const port=Number(option('--port')||process.env.PORT||4174);
const host=option('--host')||'127.0.0.1';
const map=new Map();
const BUCKET={list:async({prefix})=>({objects:[...map.values()].filter(i=>i.key.startsWith(prefix))}),get:async k=>map.get(k),put:async(key,body,o)=>map.set(key,{key,body,...o}),delete:async k=>map.delete(k),head:async k=>map.get(k)};
http.createServer(async(req,res)=>{
 try{
 const body=[];for await(const chunk of req)body.push(chunk);
 const r=await worker.fetch(new Request('http://'+req.headers.host+req.url,{method:req.method,headers:req.headers,body:body.length?Buffer.concat(body):undefined}),{BUCKET});
 res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
 }catch(e){console.error(e);res.writeHead(500);res.end()}
}).listen(port,host,()=>console.log('kumapuri on http://'+host+':'+port));
