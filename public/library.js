'use strict';
(()=>{
const lib=$('#library'),detail=$('#stamp-detail'),maker=$('#maker'),pad=$('#pad'),grid=$('#library-grid'),msg=$('#lib-message');
const db=()=>new Promise((resolve,reject)=>{
  const req=indexedDB.open('kumapuri',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('mine',{keyPath:'key'});
  req.onsuccess=()=>resolve(req.result);
  req.onerror=reject;
});
async function storage(method,key){
 const d=await db();
 return new Promise((resolve,reject)=>{
  const t=d.transaction('mine','readwrite'),store=t.objectStore('mine');
  const req=method==='getAll'?store.getAll():store[method](key);
  t.oncomplete=()=>{resolve(req.result);d.close()};
  t.onabort=reject;
 });
}
const endpoint='/api/stamps';
let selectedStamp,next,version=0;
function message(str){msg.textContent=str}
async function request(path='',options){
 const res=await fetch(endpoint+path,{cache:'no-store',...options});
 if(!res.ok)throw new Error(res.status===429?'しばらく待ってからお試しください。':'通信に失敗しました。');
 return res;
}
// The editor tray never loads the community feed on its own. A stamp
// chosen from that feed is available for the session without being saved.
const tray=$('#stamps'),hint=$('#stamp-hint');
let trayTurn=0, guest=null;
const mine=async()=> (await storage('getAll')).sort((a,b)=>b.time-a.time);
async function refreshTray(preferred){
 const turn=++trayTurn;
 let records,failed=false;
 try{records=await mine()}catch{records=[];failed=true}
 if(turn!==trayTurn)return;
 if(guest)records.unshift(guest);
 const current=preferred||settings.stamp?.id;
 const fragment=document.createDocumentFragment();
 let first=null,chosen=null;
 records.forEach((record,index)=>{
  const b=document.createElement('button'),image=new Image();
  const id=record.key||record.publicId;
  image.alt=record.key?'マイスタンプ '+(index+1):'みんなのスタンプ';
  image.src=record.src;
  const stamp={id,image};
  if(!first)first=stamp;
  if(id===current)chosen=stamp;
  b.value=id;
  b.append(image);
  b.onclick=()=>{
   picked=null;placeNext=true;
   settings.stamp=stamp;
   pan=layersOpen=false;
   updateTools();
  };
  fragment.append(b);
 });
 settings.stamp=chosen||first;
 tray.replaceChildren(fragment);
 hint.textContent=failed?'端末の保存設定を確認してください。':'好きな画像や手描きの絵をスタンプにしよう';
 hint.hidden=!!settings.stamp;
 tray.hidden=!settings.stamp;
 if(preferred)tray.scrollTop=tray.scrollLeft=0;
 updateTools();
 const active=tray.querySelector('[aria-pressed=true]');
 if(active&&preferred){
  tray.scrollLeft=active.offsetLeft-tray.offsetLeft;
  tray.scrollTop=active.offsetTop-tray.offsetTop;
  await active.firstElementChild.decode();
 }
}
$('#stamp').addEventListener('click',()=>refreshTray());
async function list(shared,append=false){
 const turn=++version;

 pressed($('#community-tab'),shared);pressed($('#mine-tab'),!shared);
 $('#own').hidden=shared;$('#more').hidden=true;
 if(!append)grid.replaceChildren();
 message('読み込み中…');
 try{
  let records;
  if(shared){
   const page=await (await request(append?'?cursor='+encodeURIComponent(next):'')).json();
   if(turn!==version)return;
   next=page.cursor;
   $('#more').hidden=!next;
   records=await Promise.all(page.ids.filter(id=>!localStorage.getItem('hidden:'+id)).map(async id=>{const c=document.createElement('canvas');c.width=c.height=256;const bytes=await (await request('/'+encodeURIComponent(id))).arrayBuffer();c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(bytes),256,256),0,0);return {publicId:id,src:c.toDataURL()}}));if(turn!==version)return;
  }else records=await mine();
  if(turn!==version)return;
  for(const item of records){
   const b=document.createElement('button'),im=new Image();
   im.alt='スタンプ '+(grid.children.length+1);im.src=item.src;
   b.append(im);b.onclick=()=>show(item);grid.append(b);
  }
  message(grid.children.length?(shared?'公開されたスタンプを選んで使えます。':'このブラウザに保存中・タップで使用や公開'):(shared?'公開スタンプはまだありません。':'手描きやJPEG・PNGを登録できます。登録だけでは公開されません。'));
 }catch{if(turn===version)message(shared?'読み込めませんでした。もう一度「みんなのスタンプ」を押してください。':'端末の保存設定を確認してください。')}
}
$('#library-open').onclick=()=>{lib.showModal();list(false)};
$('#mine-tab').onclick=()=>list(false);
$('#community-tab').onclick=()=>list(true);
$('#more').onclick=()=>list(true,true);
function buttons(...ids){
 for(const b of detail.querySelectorAll(':scope > button'))b.hidden=!ids.includes(b.id);
}
const explain=str=>$('#explain').textContent=str;
function show(item){
 selectedStamp=item;
 $('#stamp-title').textContent=item.key?'マイスタンプ':item.publicId?'みんなのスタンプ':'スタンプを登録';
 $('#stamp-preview').src=item.src;
 if(!detail.open)detail.showModal();
 if(!item.key && !item.publicId){
  explain('この端末だけに保存します。公開はあとで選べます。');buttons('register-stamp');
 }else if(!item.key){
  explain('みんなのスタンプ');buttons('use-stamp','report');
 }else if(item.publicId){
  explain('みんなに公開中');buttons('use-stamp','unpublish-stamp');
 }else{
  explain('マイスタンプ・非公開');buttons('use-stamp','publish-stamp','remove');
 }
}
function square(source){
 const c=document.createElement('canvas');c.width=c.height=256;
 const w=source.naturalWidth||source.width,h=source.naturalHeight||source.height,k=256/Math.max(w,h);
 c.getContext('2d').drawImage(source,(256-w*k)/2,(256-h*k)/2,w*k,h*k);
 return c;
}
function create(image){
 const c=square(image);
 if(!c.getContext('2d').getImageData(0,0,256,256).data.some((v,i)=>i%4===3&&v))return false;
 show({src:c.toDataURL()});return true;
}
async function pickStamp(e){
 const f=e.target.files[0];e.target.value='';
 if(!f)return;
 try{
  const header=new Uint8Array(await f.slice(0,4).arrayBuffer());
  const png=header.join(',')==='137,80,78,71';
  const jpeg=header[0]===255&&header[1]===216&&header[2]===255;
  if(!(png||jpeg)||!create(await decode(f)))throw Error();
 }catch{
  const error='絵のあるPNGかJPEGを選んでください。';
  if(lib.open)message(error);else notify(error);
 }
}
$('#stamp-file').onchange=$('#quick-stamp').onchange=pickStamp;
function action(id,fn){
 $('#'+id).onclick=async()=>{
  const all=detail.querySelectorAll('button');
  all.forEach(b=>b.disabled=true); detail.oncancel=e=>e.preventDefault();
  try{await fn(selectedStamp)}
  catch(e){explain(e.message==='通信に失敗しました。'||e.message?.includes('しばらく')?e.message:'保存や読み込みに失敗しました。端末の空き容量や通信を確認してください。')}
  finally{all.forEach(b=>b.disabled=false);detail.oncancel=null}
 };
}
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
action('register-stamp',async item=>{
 const record={...item,time:Date.now(),key:random()};
 await storage('put',record);
 if(maker.open){history.length=0;redraw();maker.close()}
 await refreshTray(record.key);
 if(lib.open)list(false);
 show(record);
});
action('use-stamp',async item=>{
 if(!item.key)guest=item;
 await refreshTray(item.key||item.publicId);
 picked=null;placeNext=true;
 settings.mode='stamp';layersOpen=pan=false;
 updateTools();detail.close();maker.close();lib.close();
});
action('remove',async item=>{
 if(!confirm('この端末から削除しますか？'))return;
 await storage('delete',item.key);
 await refreshTray();
 detail.close();
 if(lib.open)list(false);
});
action('publish-stamp',()=>{
 explain('このスタンプだけを送信し、誰でも閲覧・利用できるようにします。自作で共有してよい画像だけを公開してください。顔写真や個人情報は禁止です。公開の取り消しにはこのブラウザの保存データが必要です。');
 buttons('confirm-publish','abort');
});
action('abort',show);
action('confirm-publish',async item=>{
 const image=$('#stamp-preview');await image.decode();
 const body=square(image).getContext('2d').getImageData(0,0,256,256).data;
 const token=random();
 const {id}=await (await request('',{method:'POST',body,headers:{'Content-Type':'application/octet-stream','x-stamp-token':token}})).json();
 const record={...item,publicId:id,token};
 try{await storage('put',record)}catch(e){await request('/'+id,{method:'DELETE',headers:{'x-stamp-token':token}});throw e}
 show(record);if(lib.open)list(false);
});
action('unpublish-stamp',()=>{
 explain('一覧から削除します。すでにほかの人が保存した画像は残ります。');
 buttons('confirm-unpublish','abort');
});
action('confirm-unpublish',async item=>{
 await request('/'+item.publicId,{method:'DELETE',headers:{'x-stamp-token':item.token}});
 const record={...item,publicId:null,token:null};await storage('put',record);show(record);if(lib.open)list(false);
});
action('report',async item=>{
 if(!confirm('不適切なスタンプとして通報して非表示にしますか？'))return;
 await request('/'+item.publicId+'/report',{method:'POST'});
 localStorage.setItem('hidden:'+item.publicId,'1');
 if(guest?.publicId===item.publicId){guest=null;await refreshTray()}
 detail.close();list(true);
});
const history=[],pc=pad.getContext('2d');
let ink=colors[0][1],style='outline',drawing;
function redraw(){
 pc.clearRect(0,0,512,512);replay(drawing?[...history,drawing]:history,pc);
 $('#revert').disabled=!history.length;$('#done').disabled=!history.length;
}
function sync(){
 for(const b of $('#inks').children)pressed(b,b.value===ink);
 for(const b of $('#nibs').children)pressed(b,b.value===style);
}
for(const key in pens){
 const b=penButton(key);b.value=key;b.onclick=()=>{if(style!==key)batch++;style=key;sync()};$('#nibs').append(b);
}
function makerPalette(set){
 pressed($('#maker-standard'),set===colors);
 pressed($('#maker-pastel'),set===pastels);
 $('#inks').replaceChildren();
 for(const [name,color] of set){
  const b=document.createElement('button');
  b.value=color;b.style.setProperty('--swatch',color);b.setAttribute('aria-label',name);
  b.onclick=()=>{if(ink!==color)batch++;ink=color;sync()};
  $('#inks').append(b);
 }
 sync();
}
$('#maker-standard').onclick=()=>makerPalette(colors);
$('#maker-pastel').onclick=()=>makerPalette(pastels);
makerPalette(colors);
$('#make-open').onclick=$('#draw-new').onclick=()=>{maker.showModal();sync();redraw()};
$('#revert').onclick=()=>{batch++;history.pop();redraw()};
$('#done').onclick=()=>create(pad);
function pos(e){const r=pad.getBoundingClientRect();return {x:512*(e.clientX-r.x)/r.width,y:512*(e.clientY-r.y)/r.height}}
pad.onpointerdown=e=>{
 if(drawing)return;
 pad.setPointerCapture(e.pointerId);
 drawing={kind:'pen',style,color:ink,size:+$('#thick').value,points:[pos(e)],id:e.pointerId};
 groupStroke(drawing,history.at(-1));redraw();
};
pad.onpointermove=e=>{if(drawing?.id===e.pointerId){drawing.points.push(pos(e));redraw()}};
pad.onpointerup=pad.onpointercancel=pad.onlostpointercapture=e=>{
 if(drawing?.id!==e.pointerId)return;
 if(e.type==='pointerup'){drawing.end=performance.now();history.push(drawing)}
 drawing=null;redraw();
};
})();
