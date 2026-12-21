'use strict';
(()=>{
const lib=$('#library'),detail=$('#stamp-detail'),maker=$('#maker'),pad=$('#pad'),grid=$('#library-grid'),msg=$('#lib-message');
const db=()=>new Promise((resolve,reject)=>{
  const req=indexedDB.open('kumapuri',2);
  req.onupgradeneeded=event=>{
   if(event.oldVersion<1)req.result.createObjectStore('mine',{keyPath:'key'});
   req.result.createObjectStore('png');
  };
  req.onsuccess=()=>resolve(req.result);
  req.onerror=reject;
});
// WebKit can reject Blob writes. Keep PNG bytes in a separate store so the
// tray can enumerate thumbnails without reading every full-size image.
async function storage(method,key,bytes){
 const d=await db();
 try{
  return await new Promise((resolve,reject)=>{
   const write=method==='put'||method==='delete';
   const t=d.transaction(['mine','png'],write?'readwrite':'readonly');
   const mine=t.objectStore('mine'),png=t.objectStore('png');
   const req=method==='png'?png.get(key):method==='getAll'?mine.getAll():mine[method](key);
   if(bytes)png.put(bytes,key.key);
   if(method==='delete')png.delete(key);
   t.oncomplete=()=>resolve(req.result);
   t.onabort=()=>reject(t.error);
  });
 }finally{d.close()}
}
async function stampURL(record){
 if(record.temporaryId)return URL.createObjectURL(record.png);
 if(!record.width)return record.src;
 const data=await storage('png',record.key);
 if(!data)throw Error('Missing PNG');
 return URL.createObjectURL(new Blob([data],{type:'image/png'}));
}
const endpoint=null;
let selectedStamp,next,version=0,deleting=false;
function message(str){msg.textContent=str}
async function request(path='',options){
 if(!endpoint)throw Error("共有版で利用できます");
 const res=await fetch(endpoint+path,{cache:'no-store',...options});
 if(!res.ok)throw new Error(res.status===429?'しばらく待ってからお試しください。':'通信に失敗しました。');
 return res;
}
// The editor tray never loads the community feed on its own. A stamp
// chosen from that feed is available for the session without being saved.
const tray=$('#stamps'),hint=$('#stamp-hint');
// Only the last unsaved stamp is retained in memory for repeat placement.
// A placed stamp keeps its own image even when the next temporary one is chosen.
let trayTurn=0, guest=null, temporary=null, temporaryId=0;
const stampId=record=>record.key||record.publicId||record.temporaryId;
const mine=async()=> (await storage('getAll')).sort((a,b)=>b.time-a.time);
// The tray uses thumbnails only. Decode a full PNG when its stamp is selected.
// Entries created before v12, and community stamps, only have a thumbnail.
async function selectStamp(record,thumb){
 const id=stampId(record);
 if(settings.stamp?.id===id && settings.stamp.image?.naturalWidth)return;
 const stamp=settings.stamp={id,image:null};
 let url;
 try{
  if(record.width)url=await stampURL(record);
  const image=url?new Image():thumb;
  if(url)image.src=url;
  await image.decode();
  if(settings.stamp===stamp)stamp.image=image;
 }catch(error){
  if(settings.stamp===stamp)notify('スタンプを読み込めませんでした。もう一度選んでください。');
  throw error;
 }finally{
  if(url)URL.revokeObjectURL(url);
 }
}
async function refreshTray(preferred){
 const turn=++trayTurn;
 let records,failed=false;
 try{records=await mine()}catch{records=[];failed=true}
 if(turn!==trayTurn)return;
 if(guest)records.unshift(guest);
 if(temporary)records.unshift(temporary);
 const current=preferred||settings.stamp?.id;
 const fragment=document.createDocumentFragment();
 let first=null,chosen=null;
 records.forEach((record,index)=>{
  const b=document.createElement('button'),image=new Image();
  const id=stampId(record);
  if(record.temporaryId)b.className='temporary';
  image.alt=record.temporaryId?'一時スタンプ':record.key?'マイスタンプ '+(index+1):'みんなのスタンプ';
  image.src=record.src;
  const stamp={record,image};
  if(!first)first=stamp;
  if(id===current)chosen=stamp;
  b.value=id;
  b.append(image);
  b.onclick=()=>{
   picked=null;placeNext=true;
   selectStamp(record,image).catch(()=>{});
   pan=layersOpen=false;
   updateTools();
  };
  fragment.append(b);
 });
 const selected=chosen||first;
 if(!selected)settings.stamp=null;
 const ready=selected && selectStamp(selected.record,selected.image);
 tray.replaceChildren(fragment);
 hint.textContent=failed?'登録せずに使えます。端末の保存設定をご確認ください。':'画像も手描きも、登録せずに使えます';
 hint.hidden=!!settings.stamp;
 tray.hidden=!settings.stamp;
 if(preferred)tray.scrollTop=tray.scrollLeft=0;
 updateTools();
 const active=tray.querySelector('[aria-pressed=true]');
 if(active&&preferred){
  tray.scrollLeft=active.offsetLeft-tray.offsetLeft;
  tray.scrollTop=active.offsetTop-tray.offsetTop;
 }
 if(ready)await ready;
}
$('#stamp').addEventListener('click',()=>refreshTray().catch(()=>{}));
async function list(shared,append=false,removeMode=false){
 const turn=++version;
 deleting=removeMode&&!shared;
 lib.classList.toggle('deleting',deleting);
 $('#library-title').textContent=deleting?'スタンプを削除':'スタンプ帳';
 $('#delete-mode').innerHTML=deleting?'完了':'<svg><use href="#trash"/></svg>削除';
 pressed($('#delete-mode'),deleting);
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
   if(deleting)b.setAttribute('aria-label',im.alt+'の削除を確認');
   b.append(im);b.onclick=()=>deleting?askRemoval(item):show(item);grid.append(b);
  }
  if(deleting)return message(records.length?'削除するスタンプを選んでください。':'登録したスタンプはありません。');
  message(grid.children.length?(shared?'公開されたスタンプを選んで使えます。':'このブラウザに保存中・タップで使用や公開'):(shared?'公開スタンプはまだありません。':'手描きやJPEG・PNGを登録できます。登録だけでは公開されません。'));
 }catch{if(turn===version)message(shared?'読み込めませんでした。もう一度「みんなのスタンプ」を押してください。':'端末の保存設定を確認してください。')}
}
$('#library-open').onclick=()=>{lib.showModal();list(false)};
$('#manage-stamps').onclick=()=>{lib.showModal();list(false,false,true)};
$('#delete-mode').onclick=()=>list(false,false,!deleting);
lib.addEventListener('close',()=>{deleting=false;version++});
$('#mine-tab').onclick=()=>list(false);
$('#community-tab').onclick=()=>window.open('https://kumapuri.spryfly1024.chatgpt.site/','_blank','noopener,noreferrer');
$('#more').onclick=()=>list(true,true);
const pngLink=$('#stamp-png');
function releaseLink(){
 if(pngLink.protocol==='blob:')URL.revokeObjectURL(pngLink.href);
 pngLink.removeAttribute('href');
}
detail.addEventListener('close',()=>{releaseLink();selectedStamp=null});
function buttons(...ids){
 for(const b of detail.querySelectorAll(':scope > button'))b.hidden=!ids.includes(b.id);
 pngLink.hidden=!ids.includes('use-stamp') || !pngLink.hasAttribute('href');
}
const explain=str=>$('#explain').textContent=str;
function show(item){
 selectedStamp=item;
 $('#stamp-title').textContent=item.key?'マイスタンプ':item.publicId?'みんなのスタンプ':'スタンプを使う';
 $('#stamp-preview').src=item.src;
 releaseLink();
 if(item.key)stampURL(item).then(url=>{
  if(selectedStamp!==item || !detail.open){URL.revokeObjectURL(url);return}
  pngLink.href=url;
  pngLink.hidden=$('#use-stamp').hidden;
 }).catch(()=>notify('PNGを読み込めませんでした。'));
 if(!detail.open)detail.showModal();
 if(!item.key && !item.publicId){
  explain(item.width+' × '+item.height+' px のPNGです。スタンプ帳に残したいときだけ、端末に登録してください。');
  buttons('use-once','register-stamp');
 }else if(!item.key){
  explain('みんなのスタンプ');buttons('use-stamp','report');
 }else if(item.publicId){
  explain('みんなに公開中');buttons('use-stamp','unpublish-stamp','remove');
 }else{
  explain('マイスタンプ・非公開'+(item.width?'（'+item.width+' × '+item.height+' px）':''));buttons('use-stamp','remove');
 }
}
function square(source){
 const c=document.createElement('canvas');c.width=c.height=256;
 const w=source.naturalWidth||source.width,h=source.naturalHeight||source.height,k=256/Math.max(w,h);
 const brush=c.getContext('2d');
 brush.imageSmoothingQuality='high';
 brush.drawImage(source,(256-w*k)/2,(256-h*k)/2,w*k,h*k);
 return c;
}
function hasInk(c){
 const context=c.getContext('2d');
 for(let y=0;y<c.height;y+=128){
  const pixels=context.getImageData(0,y,c.width,Math.min(128,c.height-y)).data;
  for(let i=3;i<pixels.length;i+=4)if(pixels[i])return true;
 }
 return false;
}
let creating=false;
async function create(image){
 if(creating)return;
 const c=document.createElement('canvas');
 creating=true;
 try{
  copyPhoto(image,c);
  if(!hasInk(c))throw Error('empty');
  const png=await pngBlob(c);
  show({src:square(c).toDataURL(),png,width:c.width,height:c.height});
 }finally{
  c.width=c.height=0;
  creating=false;
 }
}
async function pickStamp(e){
 const f=e.target.files[0];e.target.value='';
 if(!f)return;
 try{
  const header=new Uint8Array(await f.slice(0,4).arrayBuffer());
  const png=header.join(',')==='137,80,78,71';
  const jpeg=header[0]===255&&header[1]===216&&header[2]===255;
  if(!(png||jpeg))throw Error();
  await create(await decode(f));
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
 const {png,...info}=item;
 const record={...info,time:Date.now(),key:random()};
 await storage('put',record,await png.arrayBuffer());
 if(maker.open){history.length=0;redraw();maker.close()}
 await refreshTray(record.key);
 if(lib.open)list(false);
 show(record);
});
async function useInEditor(item){
 await refreshTray(stampId(item));
 picked=null;placeNext=true;
 settings.mode='stamp';layersOpen=pan=false;
 updateTools();detail.close();maker.close();lib.close();
}
action('use-once',async item=>{
 const handmade=maker.open;
 temporary={...item,temporaryId:'temp-'+(++temporaryId)};
 await useInEditor(temporary);
 if(handmade){history.length=0;redraw()}
});
action('use-stamp',async item=>{
 if(!item.key)guest=item;
 await useInEditor(item);
});
function askRemoval(item){
 if(!item?.key)return;
 selectedStamp=item;
 releaseLink();
 $('#stamp-title').textContent='このスタンプを削除？';
 $('#stamp-preview').src=item.src;
 explain(item.publicId
   ? 'みんなのスタンプでの公開を取り消し、この端末のスタンプ帳から削除します。すでに貼ったものは残ります。'
   : 'この端末のスタンプ帳から削除します。すでに貼ったものは残ります。');
 $('#confirm-remove').textContent=item.publicId?'公開を取り消して削除':'削除する';
 buttons('confirm-remove','abort');
 if(!detail.open)detail.showModal();
 $('#abort').focus();
}
action('remove',askRemoval);
action('confirm-remove',async item=>{
 if(!item?.key)return;
 // Do not discard the owner's only deletion token if unpublishing fails.
 if(item.publicId){
  await request('/'+item.publicId,{method:'DELETE',headers:{'x-stamp-token':item.token}});
  if(guest?.publicId===item.publicId)guest=null;
 }
 await storage('delete',item.key);
 detail.close();
 if(lib.open)list(false,false,deleting);
 await refreshTray();
});
action('publish-stamp',()=>{
 explain('このスタンプの縮小版（256 × 256 px）だけを送信し、誰でも閲覧・利用できるようにします。自作で共有してよい画像だけを公開してください。顔写真や個人情報は禁止です。公開の取り消しにはこのブラウザの保存データが必要です。');
 buttons('confirm-publish','abort');
});
action('abort',item=>deleting?detail.close():show(item));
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
let ink=colors[0][1],style='outline',drawing,erasing=false;
function redraw(){
 pc.clearRect(0,0,512,512);replay(drawing?[...history,drawing]:history,pc);
 $('#revert').disabled=!history.length;$('#done').disabled=!history.length || (!drawing && history.at(-1)?.kind==='erase' && !hasInk(pad));
}
function sync(){
 for(const b of $('#inks').children)pressed(b,b.value===ink);
 pressed($('#maker-eraser'),erasing);
 for(const b of $('#nibs').children)pressed(b,!erasing&&b.value===style);
}
$('#maker-eraser').onclick=()=>{erasing=!erasing;batch++;sync()};
for(const key in pens){
 const b=penButton(key);b.value=key;b.onclick=()=>{if(style!==key)batch++;style=key;erasing=false;sync()};$('#nibs').append(b);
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
$('#make-open').onclick=$('#draw-new').onclick=()=>{erasing=false;maker.showModal();sync();redraw()};
$('#revert').onclick=()=>{batch++;history.pop();redraw()};
$('#done').onclick=()=>create(pad).catch(()=>notify('スタンプにする絵を描いてください。'));
function pos(e){const r=pad.getBoundingClientRect();return {x:512*(e.clientX-r.x)/r.width,y:512*(e.clientY-r.y)/r.height}}
pad.onpointerdown=e=>{
 if(drawing || (erasing&&!history.length))return;
 pad.setPointerCapture(e.pointerId);
 drawing={kind:erasing?'erase':'pen',style,color:ink,size:+$('#thick').value,points:[pos(e)],id:e.pointerId};
 if(erasing)batch++;else groupStroke(drawing,history.at(-1));
 redraw();
};
pad.onpointermove=e=>{if(drawing?.id===e.pointerId){drawing.points.push(pos(e));redraw()}};
pad.onpointerup=pad.onpointercancel=pad.onlostpointercapture=e=>{
 if(drawing?.id!==e.pointerId)return;
 if(e.type==='pointerup'){drawing.end=performance.now();history.push(drawing)}
 drawing=null;redraw();
};
})();
