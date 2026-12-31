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
 if(!maker.open && (item.key||item.png))$('#edit-stamp').hidden=false;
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
 const c=image instanceof HTMLCanvasElement?image:document.createElement('canvas');
 creating=true;
 try{
  if(c!==image)copyPhoto(image,c);
  if(!hasInk(c))throw Error('empty');
  const png=await pngBlob(c);
  show({src:square(c).toDataURL(),png,width:c.width,height:c.height});
 }finally{
  if(c!==image)c.width=c.height=0;
  creating=false;
 }
}
async function stampImage(f){
 const header=new Uint8Array(await f.slice(0,4).arrayBuffer());
 if(header.join(',')!=='137,80,78,71' && !(header[0]===255&&header[1]===216&&header[2]===255))throw Error();
 return decode(f);
}
async function pickStamp(e){
 const f=e.target.files[0];e.target.value='';
 if(!f)return;
 try{
  await create(await stampImage(f));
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
 closeMaker();
 await refreshTray(record.key);
 if(lib.open)list(false);
 show(record);
});
async function useInEditor(item){
 await refreshTray(stampId(item));
 picked=null;placeNext=true;
 settings.mode='stamp';layersOpen=pan=false;
 updateTools();detail.close();closeMaker();lib.close();
}
action('use-once',async item=>{
 temporary={...item,temporaryId:'temp-'+(++temporaryId)};
 await useInEditor(temporary);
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
const history=[],future=[],pc=pad.getContext('2d',{willReadFrequently:true});
const surface=$('#maker-stage'),frame=$('#maker-frame'),edges=new DrawingMargin(pad);
const contacts=new Map();
let ink=colors[0][1],style='outline',drawing,erasing=false;
let picture=null,returnItem=null,zoom=1,dx=0,dy=0,panning=false,dragging,pair,renderId,noteTimer;
let reading=false,stampSize=null;
function note(message){
 const el=$('#maker-note');
 el.textContent=message;
 el.hidden=false;
 clearTimeout(noteTimer);
 noteTimer=setTimeout(()=>el.hidden=true,2700);
}
function redraw(){
 cancelAnimationFrame(renderId);renderId=0;
 if(drawing)return livePen.paint();
 pc.clearRect(0,0,pad.width,pad.height);
 replay(history,pc);
 edges.paint(history);
 makerButtons();
}
function makerButtons(){
 $('#revert').disabled=!history.length;
 $('#maker-redo').disabled=!future.length;
 $('#maker-reset').disabled=!picture&&!history.length&&!future.length&&!stampSize;
 $('#maker-size').disabled=reading||creating;
 $('#done').disabled=reading||creating||(!picture&&!history.length);
}
function stop(force=false){
 const incomplete=!!drawing;
 contacts.clear();
 pair=dragging=drawing=null;
 if(incomplete)livePen.releaseAfterPause();
 if(force||incomplete)redraw();
 else makerButtons();
}
function panMode(value){
 panning=value&&zoom>1;
 pressed($('#maker-pan'),panning);
 surface.classList.toggle('moving',panning);
}
function layoutMaker(){
 const w=surface.clientWidth,h=surface.clientHeight;
 if(w<=12||h<=12||!edges.box)return;
 // Pan in output pixels. Keep the exact offset even for odd-sized margins.
 const {W,H,l,t,dw,dh}=edges.box;
 const s=Math.min((w-12)/W,(h-12)/H)*zoom;
 const limit=(d,v)=>zoom===1?0:Math.max(0,(d*s-v)/2)+Math.min(v,d*s)*.30;
 dx=clamp(dx,-limit(W,w)/s,limit(W,w)/s);
 dy=clamp(dy,-limit(H,h)/s,limit(H,h)/s);
 Object.assign(frame.style,{width:dw*s+'px',height:dh*s+'px',
  left:w/2+(dx+l-W/2)*s+'px',top:h/2+(dy+t-H/2)*s+'px'});
 $('#maker-fit span').textContent=Math.round(zoom*100)+'%';
 $('#maker-minus').disabled=$('#maker-pan').disabled=zoom===1;
 $('#maker-plus').disabled=zoom>=64;
 if(zoom===1)panMode(false);
}
new ResizeObserver(layoutMaker).observe(surface);
function fitMaker(){
 zoom=1;dx=dy=0;panMode(false);layoutMaker();
}
function zoomMaker(k,start={x:0,y:0},end=start){
 const scale=frame.getBoundingClientRect().width/edges.box.dw;
 if(!scale)return;
 const next=clamp(zoom*k,1,64);
 dx+=(end.x*zoom/next-start.x)/scale;
 dy+=(end.y*zoom/next-start.y)/scale;
 zoom=next;
 layoutMaker();
}
function fold(on){
 maker.classList.toggle('compact',on);
 $('#maker-fold span').textContent=on?'ツール':'たたむ';
 $('#maker-fold').setAttribute('aria-label',on?'ツールを開く':'ツールをたたむ');
 $('#maker-fold').setAttribute('aria-expanded',String(!on));
 layoutMaker();
}
$('#maker-minus').onclick=()=>zoomMaker(.5);
$('#maker-plus').onclick=()=>zoomMaker(2);
$('#maker-fit').onclick=fitMaker;
$('#maker-pan').onclick=()=>{stop();panMode(!panning)};
$('#maker-fold').onclick=()=>{stop();fold(!maker.classList.contains('compact'))};
$('#maker-size').onclick=()=>{
 if(reading||creating)return;
 stop();
 openSizeDialog({maker:true,surface:pad,current:edges.config,picture,marks:history,apply:size=>{
  batch++;
  stampSize=size;
  // Start blank stamps at the selected resolution. Once ink or a photo
  // exists, keep its coordinate system so undo and redo still line up.
  if(!picture&&!history.length&&!future.length){
   pad.width=size.width;pad.height=size.height;
   edges.configure(false);
  }else edges.configure(size);
  redraw();fitMaker();
 }});
};
function resetMaker(image,size=null){
 batch++;
 livePen.clear();
 stampSize=size;
 history.length=future.length=0;
 if(picture)picture.remove();
 picture=image;
 const w=image?.naturalWidth||512,h=image?.naturalHeight||512;
 const scale=importScale(w,h);
 pad.width=Math.max(1,Math.round(w*scale));pad.height=Math.max(1,Math.round(h*scale));
 if(image){image.alt='';image.draggable=false;frame.prepend(image)}
 edges.configure(size||!!image);
 $('#maker-note').hidden=true;
 erasing=false;sync();stop(true);fitMaker();
}
function openMaker(image=null,item=null){
 returnItem=item;
 maker.showModal();
 fold(false);
 resetMaker(image);
 $('#maker-dock').scrollTop=0;
 $('#nibs').querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
}
function closeMaker(){
 if(!maker.open)return;
 maker.close();
 resetMaker(null);
 returnItem=null;
}
function cancelMaker(){
 if(creating||reading)return;
 if(history.length&&!confirm('描いた内容を破棄して閉じますか？'))return;
 const item=returnItem;
 closeMaker();
 if(item)show(item);
}
$('#maker-close').onclick=cancelMaker;
maker.oncancel=e=>{e.preventDefault();cancelMaker()};
$('#maker-reset').onclick=()=>{
 if(!reading && !creating && confirm('スタンプの画像と落書きを消して白紙に戻しますか？'))resetMaker(null);
};
$('#maker-file').onchange=async e=>{
 const f=e.target.files[0];e.target.value='';
 if(!f||reading||creating)return;
 reading=true;stop();
 try{
  const image=await stampImage(f);
  if(history.length&&!confirm('描いた内容を消して、画像を入れ替えますか？'))return;
  // An explicitly chosen canvas also applies when the photo is picked later.
  resetMaker(image,stampSize);
 }catch{note('JPEGかPNGの画像を選んでください')}
 finally{reading=false;redraw()}
};
action('edit-stamp',async item=>{
 // Work on a copy; registering the result must not replace the original.
 const image=new Image();
 const url=item.png?URL.createObjectURL(item.png):await stampURL(item);
 try{image.src=url;await image.decode()}
 finally{if(url.startsWith('blob:'))URL.revokeObjectURL(url)}
 detail.close();
 openMaker(image,item);
});
function sync(){
 for(const b of $('#inks').children)pressed(b,b.value===ink);
 pressed($('#maker-eraser'),erasing);
 for(const b of $('#nibs').children)pressed(b,!erasing&&b.value===style);
}
$('#maker-eraser').onclick=()=>{panMode(false);erasing=!erasing;batch++;sync()};
$('#thick').oninput=e=>$('#thickness').value=e.target.value;
for(const key in pens){
 const b=penButton(key);b.value=key;
 b.onclick=()=>{if(style!==key)batch++;style=key;erasing=false;panMode(false);sync()};
 $('#nibs').append(b);
}
function makerPalette(set){
 pressed($('#maker-standard'),set===colors);
 pressed($('#maker-pastel'),set===pastels);
 $('#inks').replaceChildren();
 for(const [name,color] of set){
  const b=document.createElement('button');
  b.value=color;b.style.setProperty('--swatch',color);b.setAttribute('aria-label',name);
  b.onclick=()=>{if(ink!==color)batch++;ink=color;erasing=false;panMode(false);sync()};
  $('#inks').append(b);
 }
 sync();
}
$('#maker-standard').onclick=()=>makerPalette(colors);
$('#maker-pastel').onclick=()=>makerPalette(pastels);
makerPalette(colors);
$('#make-open').onclick=$('#draw-new').onclick=()=>openMaker();
function moveMark(from,to){
 if(!from.length||creating||reading)return;
 batch++;to.push(from.pop());stop(true);
}
$('#revert').onclick=()=>moveMark(history,future);
$('#maker-redo').onclick=()=>moveMark(future,history);
$('#done').onclick=async()=>{
 if(creating||reading)return;
 stop();
 // Composite behind the ink only while encoding. The eraser can never
 // cut holes in the user's original photo.
 if(picture){
  pc.save();
  pc.globalCompositeOperation='destination-over';
  pc.imageSmoothingQuality='high';
  pc.drawImage(picture,0,0,pad.width,pad.height);
  pc.restore();
 }
 let full;
 try{
  full=edges.expand(pad);
  $('#done').disabled=true;
  await create(full);
 }catch{note('絵を描くか画像を選んでください')}
 finally{
  if(full&&full!==pad)full.width=full.height=0;
  redraw();
 }
};
function pos(e){
 const r=pad.getBoundingClientRect();
 return {x:pad.width*(e.clientX-r.left)/r.width,y:pad.height*(e.clientY-r.top)/r.height};
}
function localPoint(e){
 const r=surface.getBoundingClientRect();
 return {x:e.clientX-r.left-r.width/2,y:e.clientY-r.top-r.height/2};
}
function fingers(){
 const [a,b]=contacts.values();
 return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
}
surface.onpointerdown=e=>{
 if(e.button!==0||creating||reading)return;
 surface.setPointerCapture(e.pointerId);
 const p=localPoint(e);
 contacts.set(e.pointerId,p);
 if(contacts.size>=2){
  if(drawing)livePen.releaseAfterPause();
  drawing=dragging=null;
  pair=fingers();redraw();return;
 }
 if(panning){dragging=p;return}
 const q=pos(e);
 if(!edges.contains(q)||(erasing&&!history.length))return;
 const unit=Math.min(pad.width,pad.height)/512;
 drawing={kind:erasing?'erase':'pen',style,color:ink,size:Math.max(1,+$('#thick').value*unit),points:[q],id:e.pointerId};
 if(erasing)batch++;else groupStroke(drawing,history.at(-1));
 livePen.begin(drawing,edges);
 redraw();
};
function addPoint(e){
 const p=pos(e),previous=drawing.points.at(-1);
 if(previous.x!==p.x||previous.y!==p.y)drawing.points.push(p);
}
surface.onpointermove=e=>{
 if(!contacts.has(e.pointerId))return;
 const p=localPoint(e);
 contacts.set(e.pointerId,p);
 if(pair&&contacts.size>1){
  const next=fingers();zoomMaker(next.d/pair.d,pair,next);pair=next;
 }else if(dragging){
  zoomMaker(1,dragging,p);dragging=p;
 }else if(drawing?.id===e.pointerId){
  const coalesced=e.getCoalescedEvents?.();
  for(const sample of coalesced?.length?coalesced:[e])addPoint(sample);
  if(!renderId)renderId=requestAnimationFrame(redraw);
 }
};
surface.onpointerup=surface.onpointercancel=surface.onlostpointercapture=e=>{
 if(!contacts.delete(e.pointerId))return;
 if(drawing?.id===e.pointerId){
  if(e.type==='pointerup'){
   addPoint(e);
   drawing.end=performance.now();
   redraw();
   history.push(drawing);future.length=0;
   drawing=null;
   makerButtons();
  }else{
   livePen.releaseAfterPause();
   drawing=null;redraw();
  }
 }
 if(contacts.size<2)pair=null;
 else pair=fingers();
 dragging=null;
};
surface.oncontextmenu=e=>e.preventDefault();
for(const type of ['touchmove','gesturestart'])surface.addEventListener(type,e=>e.preventDefault(),{passive:false});
surface.addEventListener('wheel',e=>{
 e.preventDefault();
 if(!drawing)zoomMaker(Math.exp(-e.deltaY*.003),localPoint(e));
},{passive:false});
window.addEventListener('blur',()=>{if(maker.open&&contacts.size)stop()});
})();
