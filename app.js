'use strict';

const $ = selector => document.querySelector(selector);
const canvas = $('#photo');
// Drawing reads small patches back for joined strokes, erasing and PNG checks.
const ctx = canvas.getContext('2d',{willReadFrequently:true});
const base = document.createElement('canvas');
const beforeStroke = document.createElement('canvas');
const colors = [
  ['ピンク', '#ff4893'], ['レッド', '#ff646b'], ['オレンジ', '#ff9c4c'],
  ['イエロー', '#ffdb3d'], ['ミント', '#53deb1'], ['水色', '#5bcaff'],
  ['ブルー', '#6086fa'], ['パープル', '#b586fb'], ['うすピンク', '#ffb0d6'],
  ['ホワイト', '#ffffff'], ['ブラック', '#39323e']
];
const pastels = [
  ['さくら', '#ffcadb'], ['コーラル', '#ffb6b0'], ['ピーチ', '#ffd3af'],
  ['バニラ', '#fff3a3'], ['メロン', '#d6f6ac'], ['ミルキーミント', '#a3efdb'],
  ['ベビーブルー', '#b3e9ff'], ['ペリウィンクル', '#bfcfff'], ['ラベンダー', '#dfc4ff'],
  ['ライラックピンク', '#f9ceff'], ['ミルクティー', '#efd7bd']
];
const pens = {
  normal:'ふつう', translucent:'半透明', outline:'ふちどり',
  neon:'ネオン', blackneon:'黒ネオン', pixel:'カクカク',
  puffy:'ぷっくり', glitter:'ラメ', stitch:'ステッチ'
};
let batch=0;
// Count from the last pen lift, so a word can take longer than the pause.
const joinPauseMs = 6000;
function groupStroke(action,last){
  const join=last?.kind==='pen' && last.batch===batch && last.style===action.style && last.color===action.color && performance.now()-last.end<joinPauseMs;
  action.batch=join?last.batch:++batch;
}
const settings = {
  mode: 'pen', style: 'normal', stamp: null,
  normal:'#ff4893', translucent:'#ff4893', outline:'#ff4893',
  neon:'#5bcaff', blackneon:'#ff4893', pixel:'#b586fb',
  puffy:'#ff4893', glitter:'#ffdb3d', stitch:'#5bcaff',
  penSize: 7, eraserSize: 18, stampSize: 64
};
let palette = colors;
const edits = [];
// A placement and a subsequent change are distinct, reversible edits.
const photoHistory = [];
// The photo is always below the artwork and keeps its original pixels.
const photoSign = {x:1,y:1};
function drawBase(target){
  target.save();
  target.translate(photoSign.x<0?base.width:0,photoSign.y<0?base.height:0);
  target.scale(photoSign.x,photoSign.y);
  target.drawImage(base,0,0);
  target.restore();
}
function photoEdit(at,added,removeCount=added.length){
  const removed=edits.splice(at,removeCount,...added);
  photoHistory.length=cursor;
  photoHistory.push({at,added,removed});
  cursor++;
}
let cursor = 0;
let active = null;
let frameId = 0;
let ready = false;
let loading = false;
let messageTimer;

function notify(message) {
  const notice = $('.notice');
  clearTimeout(messageTimer);
  notice.textContent = message;
  notice.hidden = false;
  messageTimer = setTimeout(() => notice.hidden = true, 4000);
}

function pressed(element, state) {
  element.setAttribute('aria-pressed', String(state));
}

const editor = $('#editor');
const stage = $('#stage');
const photoFrame = $('.frame');
let line = false;
let pan = false;
let layersOpen = false;
let hasPhoto = false;

const formats = {sticker:[370,320], main:[240,240], tab:[96,74]};
function newLayer(layers=[]) {
  const id = Math.max(0,...layers.map(layer=>layer.id))+1;
  return {id, name:'レイヤー ' + id, visible:true, items:[], factor:1};
}
function emptySheet(){
  const first = newLayer();
  return {format:'sticker', selected:first.id, layers:[first]};
}
let sheet = emptySheet();
const timeline = [sheet];
let index = 0;
function currentLayer() { return sheet.layers.find(l => l.id === sheet.selected); }

function updateButtons() {
  $('#undo').disabled = !(line ? index : cursor) || loading;
  $('#redo').disabled = (line ? index === timeline.length - 1 : cursor === photoHistory.length) || loading;
  $('#mini-undo').disabled=$('#undo').disabled;
  $('#mini-redo').disabled=$('#redo').disabled;
  $('#mini-back').disabled=loading;
  const first=sheet.layers[0];
  const blank=sheet.format==='sticker' && sheet.layers.length===1 && first.id===1 &&
              first.visible && first.items.length===0;
  $('#reset').disabled = !ready || loading || (line ? blank : !edits.length);
  $('#save').disabled = !ready || loading;
  $('#photo-options').hidden=line||!ready;
  $('#photo-options').disabled=loading;
  $('#photo-range').hidden=line||!ready;
  $('#photo-edges').disabled=loading;
  $('#choose').hidden=!line&&ready;
  $('#file').disabled = $('#back').disabled = $('#paste').disabled = $('#format').disabled = loading;
  $('.loading').hidden = !loading;
  editor.classList.toggle('needs-photo', !ready);
  $('#photo-prompt').hidden = ready || loading;
  photoFrame.hidden = !ready;
}

function updateSize() {
  const pen=settings.mode==='pen';
  const eraser=settings.mode==='eraser';
  const target=currentTarget();
  const slider=layersOpen?$('#layer-size'):$('#size');
  if(!layersOpen)$('#size-label').textContent=pen||eraser?'太さ':'サイズ';
  const info=target?scaleInfo(target):null;
  const value=info?info.value:pen?settings.penSize:eraser?settings.eraserSize:settings.stampSize;
  slider.min=info?info.min:pen||eraser?1:8;
  slider.max=info?info.max:pen?24:eraser?72:360;
  if(eraser)for(const b of document.querySelectorAll('[data-diameter]'))pressed(b,+b.dataset.diameter===settings.eraserSize);
  slider.disabled=!target&&(layersOpen||settings.mode==='select');
  slider.value=Math.round(value);
  showValue(slider,info?.percent);
}

function updateTools() {
  const pen = settings.mode === 'pen';
  const eraser = settings.mode === 'eraser';
  pressed($('#layers'),layersOpen);
  pressed($('#pan'),pan);
  stage.classList.toggle('moving',pan || layersOpen || settings.mode==='select');
  $('.layer-tools').hidden = !layersOpen;
  $('.size').hidden = layersOpen;
  pressed($('#pen'), pen && !layersOpen);
  pressed($('#eraser'), eraser && !layersOpen);
  pressed($('#mini-pen'),pen && !pan && !layersOpen);
  pressed($('#mini-eraser'),eraser && !pan && !layersOpen);
  $('.eraser-tools').hidden=!eraser || layersOpen;
  if(eraser)$('#eraser-note').textContent=line?'選択中のレイヤーだけを消します。':'元の写真は残して、線やスタンプを消します。';
  pressed($('#stamp'), settings.mode==='stamp' && !layersOpen);
  pressed($('#select'), settings.mode==='select' && !layersOpen);
  $('.pen-tools').hidden = !pen || layersOpen;
  $('.stamp-tools').hidden = settings.mode!=='stamp' || layersOpen;
  $('.select-tools').hidden = settings.mode!=='select' || layersOpen;
  for(const id in pens) pressed($('#'+id),settings.style===id);
  $('#color-label').textContent = settings.style === 'outline' ? 'ふちの色' : 'カラー';
  const color = settings[settings.style];
  $('#picker').value = color;
  $('#palette').querySelectorAll('button').forEach(btn => pressed(btn, btn.value === color));
  const custom = !palette.some(([, hex]) => hex === color);
  $('#custom').classList.toggle('picked', custom);
  $('#custom').style.setProperty('--swatch', custom ? color : '');
  $('#stamps').querySelectorAll('button').forEach(btn => pressed(btn,btn.value === settings.stamp?.id));
  syncSelection();
}

function switchPalette(next){
  palette=next;
  pressed($('#standard'),next===colors);
  pressed($('#pastel'),next===pastels);
  for (const old of $('#palette').querySelectorAll('button')) old.remove();
  for (const [name, hex] of next) {
    const swatch = document.createElement('button');
    swatch.setAttribute('aria-label', name);
    swatch.style.setProperty('--swatch', hex);
    if (hex === '#ffffff') swatch.className = 'white';
    if (next===pastels || ['#ffffff','#ffdb3d','#ffb0d6'].includes(hex)) swatch.style.setProperty('--ring','#ff61a5');
    swatch.value = hex;
    swatch.onclick = () => {
      if(settings[settings.style]!==hex) batch++;
      settings[settings.style] = hex;
      updateTools();
    };
    $('#palette').insertBefore(swatch, $('#custom'));
  }
  updateTools();
}
$('#standard').onclick = () => switchPalette(colors);
$('#pastel').onclick = () => switchPalette(pastels);

for (const mode of ['pen','eraser','stamp','select']) {
  $('#'+mode).onclick=()=>{
    cancelGesture();
    placeNext=false;
    if(mode!=='select')picked=null;
    layersOpen=pan=false;
    settings.mode=mode;
    updateTools();
  };
}
for (const b of document.querySelectorAll('[data-diameter]')) {
  b.onclick=()=>{settings.eraserSize=+b.dataset.diameter;updateSize()};
}
for(const id of ['back','undo','redo','pen','eraser']){
  $('#mini-'+id).onclick=()=>$('#'+id).click();
}
function penButton(style){
  const b=document.createElement('button'), c=document.createElement('canvas');
  c.width=170;c.height=56;
  drawBrush(c.getContext('2d'),[{style,color:settings[style],size:12,points:Array.from({length:70},(_,i)=>({x:18+1.95*i,y:28-12*Math.sin(i*.103)}))}]);
  b.append(c,pens[style]);return b;
}
$('.styles').replaceChildren();
for (const style in pens) {
  const b=penButton(style);b.id=style;$('.styles').append(b);
  $('#' + style).onclick = () => {
    if(settings.style!==style)batch++;
    settings.style = style;
    updateTools();
  };
}
switchPalette(colors);
$('#picker').oninput = e => {
  batch++; settings[settings.style] = e.target.value;
  updateTools();
};
for(const slider of [$('#size'),$('#layer-size')]){
  slider.oninput=()=>adjustSize(slider);
  slider.onchange=slider.onblur=()=>endSliding();
}
$('#flip-x').onclick=()=>flipSelection('x');
$('#flip-y').onclick=()=>flipSelection('y');
$('#center-item').onclick=centerItem;
$('#done-item').onclick=()=>{
  picked=null; updateTools();
};
$('#resize-handle').onkeydown=e=>{
  if(['ArrowRight','ArrowDown','ArrowLeft','ArrowUp'].includes(e.key)){
    e.preventDefault();
    nudgeScale(e.key==='ArrowRight'||e.key==='ArrowDown'?1.1:1/1.1);
  }
};
function stampDimensions({stamp,size}){
  const scale=size/Math.max(stamp.naturalWidth,stamp.naturalHeight);
  return {width:stamp.naturalWidth*scale,height:stamp.naturalHeight*scale};
}

// The displayed bitmap is also the PNG source. The frame and the controls are DOM only.
function render(action, ctx = canvas.getContext('2d')) {
  if(action.kind==='erase')return erasePath(ctx,action);
  ctx.imageSmoothingQuality = 'high';
  if (action.kind === 'image') {
    const [w,h] = formats[action.format];
    ctx.drawImage(action.bitmap, Math.floor((w-action.width)/2), Math.floor((h-action.height)/2), action.width, action.height);
    return;
  }
  if (action.kind === 'stamp') {
    const {x, y, stamp} = action;
    const {width,height}=stampDimensions(action);
    ctx.drawImage(stamp, x-width/2, y-height/2, width, height);
    return;
  }
  drawBrush(ctx,[action]);
}
function erasePath(target,stroke){
  target.save();
  target.globalCompositeOperation='destination-out';
  drawBrush(target,[{...stroke,style:'normal',color:'#000000'}]);
  target.restore();
}

// A joined word is one selectable object. Attach the cut to that object in
// its original coordinate space, so moving or flipping it moves the hole too.
function groupEnd(items,start){
  let end=start+1;
  const item=items[start];
  if(item.kind==='pen')while(end<items.length && items[end].batch===item.batch)end++;
  return end;
}
function erasedItems(items,stroke){
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  const r=stroke.size/2;
  for(const p of stroke.points){
    left=Math.min(left,p.x-r);top=Math.min(top,p.y-r);
    right=Math.max(right,p.x+r);bottom=Math.max(bottom,p.y+r);
  }
  let next=items;
  for(let i=0;i<items.length;){
    const item=items[i],end=groupEnd(items,i),pose=coordinates(item);
    for(let j=i;j<end;j++){
      const b=itemBounds(items[j],pose,true);
      if(b.left>right || b.top>bottom || b.right<left || b.bottom<top)continue;
      if(next===items)next=items.slice();
      next[i]={...item,cuts:[...(item.cuts||[]),{stroke,pose}]};
      break;
    }
    i=end;
  }
  return next;
}

// Isolate only the visible area of the affected group. Never apply
// destination-out to the base photograph or to another LINE layer.
function paintGroup(target,group,large){
  const first=group[0];
  const paint=c=>{
    if(first.kind!=='pen')return render(first,c);
    if(large)return drawBrush(c,group,large);
    if(first.style!=='puffy')return drawRegions(c,group);
    const parts=[];
    for(const stroke of group)inkPart(parts,stroke);
    for(const part of parts)drawBrush(c,part.items,large);
  };
  if(!first.cuts)return paint(target);
  const m=target.getTransform();
  const pose={x:m.e,y:m.f,s:Math.abs(m.a),flipX:m.a<0,flipY:m.d<0};
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const item of group){
    const b=itemBounds(item,pose,true);
    left=Math.min(left,b.left);top=Math.min(top,b.top);
    right=Math.max(right,b.right);bottom=Math.max(bottom,b.bottom);
  }
  left=Math.max(0,Math.floor(left)-2);
  top=Math.max(0,Math.floor(top)-2);
  const w=Math.min(target.canvas.width,Math.ceil(right)+2)-left;
  const h=Math.min(target.canvas.height,Math.ceil(bottom)+2)-top;
  if(w<=0 || h<=0)return;
  const tile=document.createElement('canvas');
  tile.width=w;tile.height=h;
  const c=tile.getContext('2d',{willReadFrequently:true});
  c.setTransform(m.a,m.b,m.c,m.d,m.e-left,m.f-top);
  paint(c);
  for(const {stroke,pose:t} of first.cuts){
    c.save();
    c.scale((t.flipX?-1:1)/t.s,(t.flipY?-1:1)/t.s);
    c.translate(-t.x,-t.y);
    erasePath(c,stroke);
    c.restore();
  }
  target.resetTransform();
  target.drawImage(tile,left,top);
  tile.width=tile.height=0;
}
function replay(items,target,layer=false,large=false){
  for(let i=0;i<items.length;){
    const item=items[i],end=groupEnd(items,i);
    target.save();
    if(layer||item.transform){
      const t=coordinates(item);
      target.translate(t.x,t.y);
      target.scale(t.flipX?-t.s:t.s,t.flipY?-t.s:t.s);
    }
    paintGroup(target,items.slice(i,end),large);
    target.restore();
    i=end;
  }
}

// LINE keeps small immutable snapshots. Unchanged layers and bitmap sources are shared.
function renderLayer(layer, transient, target = ctx, large=false) {
  const items=transient?[...layer.items,{...transient,format:sheet.format}]:layer.items;
  replay(items,target,true,large);
}

function composite(action=null,previewLayer=null) {
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.save();
  ctx.beginPath();
  ctx.rect(10,10,canvas.width - 20,canvas.height - 20);
  ctx.clip();
  for (const layer of sheet.layers) {
    if (!layer.visible) continue;
    const onTarget = layer.id === sheet.selected;
    renderLayer(layer.id===previewLayer?.id?previewLayer:layer,onTarget?action:null);
  }
  ctx.restore();
  $('#empty').hidden = !!action || sheet.layers.some(l => l.items.length);
}

function record(changes,painted=false) {
  sheet = {...sheet, ...changes};
  timeline.length = index + 1;
  timeline.push(sheet);
  if (timeline.length > 100) timeline.shift();
  index = timeline.length - 1;
  if(painted){
    $('#empty').hidden=true;
    updateButtons();
  }else restore();
}

function changeLayer(layer,painted=false) {
  record({layers:sheet.layers.map(l => l.id === layer.id ? layer : l)},painted);
}

function addLayer(item = null) {
  batch++;
  if (sheet.layers.length >= 16) return notify('レイヤーは16枚までです。');
  const layer = newLayer(sheet.layers);
  if (item) {
    layer.name = item.type + ' ' + layer.id;
    layer.items = [item];
  }
  record({layers:[...sheet.layers, layer],selected:layer.id});
  $('#layer-list').scrollTop = 0;
}

function reorder(step) {
  const layers = sheet.layers.slice();
  const i = layers.indexOf(currentLayer());
  if (!layers[i+step]) return;
  [layers[i+step],layers[i]] = [layers[i],layers[i+step]];
  record({layers});
}

function updateLayers() {
  $('#layer-count').textContent = sheet.layers.length;
  $('#format').value = sheet.format;
  if (!layersOpen) return;
  const list = $('#layer-list');
  const scroll = list.scrollTop;
  list.replaceChildren();
  for (const layer of [...sheet.layers].reverse()) {
    const row = document.createElement('div');
    row.className = 'layer-row' + (sheet.selected === layer.id ? ' selected' : '');
    const visibility = document.createElement('button');
    visibility.className = 'visibility';
    visibility.setAttribute('aria-label', layer.name + (layer.visible ? 'を隠す' : 'を表示'));
    visibility.innerHTML = '<svg><use href="#' + (layer.visible ? 'eye' : 'hide') + '"/></svg>';
    pressed(visibility, layer.visible);
    visibility.onclick = () => changeLayer({...layer, visible: !layer.visible});
    const select = document.createElement('button');
    select.className = 'select-layer';
    pressed(select, sheet.selected === layer.id);
    const tile = document.createElement('canvas');
    tile.className = 'tile';
    tile.width = canvas.width;
    tile.height = canvas.height;
    renderLayerThumbnail(layer,tile);
    select.append(tile,layer.name);
    select.onclick = () => {
      sheet = {...sheet,selected:layer.id};
      timeline[index] = sheet;
      updateLayers();
      syncSelection();
    };
    row.append(visibility, select);
    list.append(row);
  }
  list.scrollTop = scroll;
  const i = sheet.layers.indexOf(currentLayer());
  $('#up').disabled = i === sheet.layers.length - 1;
  $('#down-layer').disabled = i === 0;
  $('#add-layer').disabled = sheet.layers.length >= 16;
}

function renderLayerThumbnail(layer,tile) {
  const context = tile.getContext('2d');
  context.beginPath();
  context.rect(10,10,tile.width-20,tile.height-20);
  context.clip();
  renderLayer(layer,null,context);
}

$('#add-layer').onclick = () => addLayer();
$('#delete-layer').onclick = () => {
  const layers = sheet.layers.filter(l => l.id !== sheet.selected);
  if (!layers.length) layers.push(newLayer());
  record({layers, selected:layers[layers.length-1].id});
};
$('#up').onclick = () => reorder(1);
$('#down-layer').onclick = () => reorder(-1);
$('#layers').onclick = () => {
  batch++;
  cancelGesture();
  picked=null;
  layersOpen = !layersOpen;
  pan = false;
  updateTools();
  updateLayers();
};
$('#format').onchange = e => {
  batch++;
  cancelGesture();
  picked=null;
  record({format:e.target.value});
};

function sizeCanvas(w,h) {
  if (canvas.width === w && canvas.height === h) return;
  canvas.width = w;
  canvas.height = h;
  $('#safe-zone').style.inset = (1000/h) + '% ' + (1000/w) + '%';
  fit();
}

// One pixel-aligned geometry for preview, gesture bounds, and PNG.
// true keeps automatic, trimmable room around an imported stamp.
// Explicit dimensions always retain every requested transparent pixel.
function frameBox(w,h,size){
  const n=size===true?Math.max(1,Math.round(Math.min(w,h)*.2)):0;
  const W=size?.width||w+2*n,H=size?.height||h+2*n;
  const k=size?.width?Math.min(W/w,H/h)*size.scale/100:1;
  const dw=Math.max(1,Math.round(w*k)),dh=Math.max(1,Math.round(h*k));
  return {W,H,dw,dh,l:Math.floor((W-dw)/2),t:Math.floor((H-dh)/2)};
}

// Four transparent strips around the bitmap. Input stays in the original
// image coordinates, including negative positions to its left and above.
// Allocate only the sides actually touched by the pen or a stamp.
class DrawingMargin {
  constructor(surface){
    this.surface=surface;
    this.sides=[];
  }
  configure(size){
    const {width:w,height:h,parentElement:frame}=this.surface;
    if(this.config===size && this.w===w && this.h===h)return;
    for(const {tile} of this.sides){
      if(tile){tile.remove();tile.width=tile.height=0}
    }
    this.w=w; this.h=h; this.config=size;
    const {W,H,dw,dh,l,t}=this.box=frameBox(w,h,size);
    const fx=this.fx=dw/w,fy=this.fy=dh/h;
    const r=W-l-dw,b=H-t-dh;
    this.left=l/fx;this.right=r/fx;this.top=t/fy;this.bottom=b/fy;
    frame.classList.toggle('with-margin',W>dw||H>dh);
    const inset=[-t/dh,-r/dw,-b/dh,-l/dw].map(v=>v*100+'%');
    frame.style.setProperty('--margin-inset',inset.join(' '));
    this.sides=[[0,0,W,t],[0,t+dh,W,b],[0,t,l,dh],[l+dw,t,r,dh]]
      .filter(([, ,pw,ph])=>pw&&ph)
      .map(([ox,oy,pw,ph])=>({ox,oy,pw,ph,x:(ox-l)/fx,y:(oy-t)/fy,width:pw/fx,height:ph/fy}));
  }
  contains(point){
    return point.x>=-this.left && point.y>=-this.top &&
      point.x<=this.w+this.right && point.y<=this.h+this.bottom;
  }
  tileFor(side){
    if(!side.tile){
      const {x,y,width,height}=side;
      const tile=side.tile=document.createElement('canvas');
      tile.className='draw-margin';
      tile.setAttribute('aria-hidden','true');
      tile.width=side.pw;tile.height=side.ph;
      Object.assign(tile.style,{left:x/this.w*100+'%',top:y/this.h*100+'%',
        width:width/this.w*100+'%',height:height/this.h*100+'%'});
      this.surface.parentElement.append(tile);
    }
    return side.tile;
  }
  paint(items){
    if(!this.sides.length)return;
    const bounds=items.map(item=>itemBounds(item,coordinates(item),true));
    for(const side of this.sides){
      const {x,y,width,height}=side;
      const needed=bounds.some(b=>b.left<x+width && b.right>x && b.top<y+height && b.bottom>y);
      if(!needed&&!side.tile)continue;
      const paint=this.tileFor(side).getContext('2d',{willReadFrequently:true});
      paint.clearRect(0,0,side.pw,side.ph);
      if(!needed)continue;
      paint.save();
      paint.setTransform(this.fx,0,0,this.fy,this.box.l-side.ox,this.box.t-side.oy);
      replay(items,paint);
      paint.restore();
    }
  }
  expand(source,bg=null){
    if(this.config?.width){
      const {W,H,l,t,dw,dh}=this.box;
      if(!bg&&W===dw&&H===dh&&W===this.w&&H===this.h)return source;
      const result=document.createElement('canvas');
      result.width=W;result.height=H;
      const paint=result.getContext('2d');
      if(bg)paintBackground(paint,bg,this.config.bgZoom);
      // WebKit's high-quality filter can turn opaque pixels into alpha
      // 254 when resampling. Use bilinear filtering near native size.
      paint.imageSmoothingQuality=dw*2>=this.w?'medium':'high';
      paint.drawImage(source,l,t,dw,dh);
      for(const {tile,ox,oy} of this.sides)if(tile)paint.drawImage(tile,ox,oy);
      return result;
    }
    // Until an explicit size is chosen, only trim unused, transparent
    // space outside the original picture.
    let left=0,top=0,right=this.w,bottom=this.h;
    if(bg){
      left=-this.left;top=-this.top;
      right+=this.right;bottom+=this.bottom;
    }
    for(const {tile,x,y,width,height} of bg?[]:this.sides){
      if(!tile)continue;
      const paint=tile.getContext('2d');
      for(let row=0;row<height;row+=128){
        const rows=Math.min(height-row,128);
        const a=paint.getImageData(0,row,width,rows).data;
        for(let j=0,i=3;j<rows;j++){
          let first=width,last=-1;
          for(let k=0;k<width;k++,i+=4)if(a[i]){if(first===width)first=k;last=k}
          if(last<0)continue;
          left=Math.min(left,x+first); right=Math.max(right,x+last+1);
          top=Math.min(top,y+row+j); bottom=Math.max(bottom,y+row+j+1);
        }
      }
    }
    if(!bg&&!left&&!top&&right===this.w&&bottom===this.h)return source;
    const result=document.createElement('canvas');
    const w=right-left,h=bottom-top,k=importScale(w,h);
    result.width=Math.max(1,Math.round(w*k));result.height=Math.max(1,Math.round(h*k));
    const paint=result.getContext('2d');
    if(bg)paintBackground(paint,bg);
    // Snap neighbouring boundaries to the same output pixel, even when a
    // large photo needs scaling to fit Safari's canvas limit.
    const px=x=>Math.round((x-left)*result.width/w), py=y=>Math.round((y-top)*result.height/h);
    const paste=(image,x,y)=>paint.drawImage(image,px(x),py(y),px(x+image.width)-px(x),py(y+image.height)-py(y));
    paste(source,0,0);
    for(const {tile,x,y} of this.sides)if(tile)paste(tile,x,y);
    return result;
  }
}
// This dialog only previews edits. Closing it must not change the working
// image, the current zoom or the available undo/redo steps.
function openSizeDialog({surface,current,bg,picture,marks,maker=false,apply}){
  const dialog=$('#size-dialog'),sample=$('#size-sample'),hint=$('#size-hint');
  const width=$('#output-width'),height=$('#output-height'),scale=$('#content-scale'),zoom=$('#bg-scale');
  const confirm=$('#size-apply'),original=$('#size-original'),margin=$('#size-margin');
  const {width:w,height:h}=surface,blank=maker&&!picture&&!marks.length;
  const presets=[...dialog.querySelectorAll('.size-presets button')];
  $('#size-title').textContent=maker?'スタンプのサイズ':bg?'写真と背景のサイズ':'写真の余白とサイズ';
  $('#content-label').textContent=maker?'絵の大きさ':'写真の大きさ';
  $('#content-row').hidden=blank;
  $('#bg-row').hidden=!bg?.image;
  original.textContent=blank?'元のサイズ':'余白なし';
  margin.hidden=blank;
  zoom.value=current?.bgZoom||100;

  // Keep the exact fit for the margin preset, even if the percentage
  // displayed next to the slider has been rounded.
  let fitPercent,choice,selected;
  function renderPreview(size){
    const {W,H,l,t,dw,dh}=frameBox(w,h,size);
    const k=Math.min(720/W,620/H);
    sample.width=Math.max(1,Math.round(W*k));
    sample.height=Math.max(1,Math.round(H*k));
    const c=sample.getContext('2d');
    c.save();
    c.scale(sample.width/W,sample.height/H);
    c.translate(l,t);
    c.scale(dw/w,dh/h);
    replay(marks,c);
    c.globalCompositeOperation='destination-over';
    if(picture)c.drawImage(picture,0,0,w,h);
    else if(!maker)drawBase(c);
    c.restore();
    if(bg){
      c.globalCompositeOperation='destination-over';
      paintBackground(c,bg,size.bgZoom);
    }
    hint.textContent=blank?'透明なキャンバスに、このサイズで描けます。':
      W>dw||H>dh?'余白にも描けます。チェック柄は透明です。':
      bg?'写真を小さくすると、周りに背景が見えます。':
      '絵や写真を小さくすると、周りに描ける余白ができます。';
  }
  function refresh(){
    const W=width.valueAsNumber,H=height.valueAsNumber;
    const valid=width.validity.valid&&height.validity.valid&&W*H<=16000000;
    confirm.disabled=!valid;
    hint.classList.toggle('invalid',!valid);
    scale.nextElementSibling.value=scale.value+'%';
    zoom.nextElementSibling.value=zoom.value+'%';
    for(const button of presets)pressed(button,selected===button);
    if(!valid){
      hint.textContent=W*H>16000000?'幅 × 高さが1,600万画素以内になるように小さくしてください。':'幅と高さは1〜8,192の整数で入力してください。';
      choice=null;
      return;
    }
    choice={width:W,height:H,scale:blank?100:fitPercent,bgZoom:+zoom.value};
    renderPreview(choice);
  }
  function fill(W,H,percent,button){
    width.value=W;height.value=H;
    fitPercent=percent;
    scale.value=Math.round(percent);
    selected=button;
    refresh();
  }
  function preset(button){
    if(button===original)return fill(w,h,100,button);
    if(button===margin){
      const {W,H}=frameBox(w,h,true),k=importScale(W,H);
      return fill(Math.max(1,Math.floor(W*k)),Math.max(1,Math.floor(H*k)),100/Math.min(W/w,H/h),button);
    }
    const aspect=+button.dataset.aspect;
    const side=Math.max(w,h);
    const W=Math.max(1,Math.round(side*Math.min(1,aspect)));
    const H=Math.max(1,Math.round(side/Math.max(1,aspect)));
    const k=importScale(W,H);
    fill(Math.floor(W*k),Math.floor(H*k),blank?100:fitPercent,button);
  }
  for(const button of presets)button.onclick=()=>preset(button);
  width.oninput=height.oninput=()=>{selected=null;refresh()};
  scale.oninput=()=>{selected=null;fitPercent=+scale.value;refresh()};
  zoom.oninput=refresh;
  confirm.onclick=()=>{
    if(!choice)return;
    dialog.close();
    apply(choice);
  };
  dialog.onclose=()=>{
    sample.width=sample.height=1;
    confirm.onclick=width.oninput=height.oninput=scale.oninput=zoom.oninput=dialog.onclose=null;
    for(const button of presets)button.onclick=null;
  };
  if(current?.width)fill(current.width,current.height,current.scale,null);
  else preset(blank?original:margin);
  dialog.showModal();
  dialog.scrollTop=0;
}

// Keep the six-second join and the original path history. Only the strokes
// that can affect the moving pen need repainting on each frame.
const inkExtents=new WeakMap();
function inkBox(stroke){
  let b=inkExtents.get(stroke);
  if(!b){
    const wide=['pixel','neon','blackneon','glitter'].includes(stroke.style);
    b=itemBounds(stroke,{x:0,y:0,s:1},wide);
    if(stroke.end!==undefined)inkExtents.set(stroke,b);
  }
  return b;
}
function intersects(a,b){
  return a.left<=b.right&&a.right>=b.left&&a.top<=b.bottom&&a.bottom>=b.top;
}

// Rerasterizing a large Path2D with a different set of distant subpaths can
// change edge coverage on Safari. Use identical pixel-aligned regions both
// while drawing and when rebuilding after undo. Only visit changed regions.
function regionSize(surface){
  return Math.max(112,Math.min(512,Math.round(Math.max(surface.width,surface.height)/5)));
}
// Index finished strokes once. During a gesture the index is read-only,
// so a cancelled stroke or a pinch leaves no phantom lines.
class InkGrid {
  constructor(surface){
    this.step=regionSize(surface);
    this.width=surface.width;
    this.height=surface.height;
    this.cells=new Map();
  }
  visit(left,top,right,bottom,visit){
    const {step,width,height}=this;
    const x0=Math.max(0,Math.floor(left/step)*step),y0=Math.max(0,Math.floor(top/step)*step);
    for(let y=y0;y<Math.min(height,bottom);y+=step){
      for(let x=x0;x<Math.min(width,right);x+=step)visit(y*width+x,x,y);
    }
  }
  add(item,t){
    const b=inkBox(item);
    const x0=t.a*b.left+t.e,x1=t.a*b.right+t.e,y0=t.d*b.top+t.f,y1=t.d*b.bottom+t.f;
    this.visit(Math.min(x0,x1)-2,Math.min(y0,y1)-2,Math.max(x0,x1)+2,Math.max(y0,y1)+2,(key,x,y)=>{
      if(!this.cells.has(key))this.cells.set(key,{x,y,items:[]});
      this.cells.get(key).items.push(item);
    });
  }
  draw(c,area,stroke){
    const t=c.getTransform();
    const paint=(x,y,items)=>{
      c.save();
      c.resetTransform();
      c.beginPath();c.rect(x,y,this.step,this.step);c.clip();
      c.setTransform(t.a,t.b,t.c,t.d,t.e,t.f);
      drawBrush(c,items);
      c.restore();
    };
    if(area){
      this.visit(area.left,area.top,area.right,area.bottom,(key,x,y)=>{
        const prior=this.cells.get(key);
        paint(x,y,prior?[...prior.items,stroke]:[stroke]);
      });
      if(stroke.end!==undefined)this.add(stroke,t);
    }else for(const {x,y,items} of this.cells.values())paint(x,y,items);
  }
}
function drawRegions(c,items){
  const grid=new InkGrid(c.canvas),t=c.getTransform();
  for(const item of items)grid.add(item,t);
  grid.draw(c);
}
// Jelly shading depends on the bounds of a joined shape. Distant shapes
// can be shaded independently, including on undo and full-resolution export.
function inkPart(parts,stroke){
  const b=inkBox(stroke);
  const bounds={left:b.left-3,top:b.top-3,right:b.right+3,bottom:b.bottom+3};
  let items=[stroke];
  for(let i=parts.length-1;i>=0;i--){
    const part=parts[i],p=part.bounds;
    if(!intersects(bounds,p))continue;
    parts.splice(i,1);
    bounds.left=Math.min(bounds.left,p.left);
    bounds.right=Math.max(bounds.right,p.right);
    bounds.top=Math.min(bounds.top,p.top);
    bounds.bottom=Math.max(bounds.bottom,p.bottom);
    items=part.items.concat(items);
    i=parts.length;
  }
  const part={bounds,items};
  parts.push(part);
  return part;
}

// Save the pixels before a joined run in small blocks as it reaches them.
// One cache shared by the three editors, never a canvas per undo step.
class PenPreview {
  constructor(){
    this.blocks=new Map();
  }
  clear(){
    clearTimeout(this.expiry);
    for(const grid of this.blocks.values()){
      for(const tile of grid.values())tile.width=tile.height=0;
    }
    this.blocks.clear();
    if(this.under)this.under.width=this.under.height=0;
    if(this.cover)this.cover.width=this.cover.height=0;
    this.cover=this.under=this.above=this.run=this.stroke=this.edges=null;
    this.grids=new Map();
    this.parts=[];
  }
  begin(action,edges,sticker=false){
    if(this.run!==action.batch || action.kind==='erase' || this.edges!==edges){
      this.clear();
      this.run=action.batch;
      this.edges=edges;
      this.sticker=sticker;
      if(sticker){
        const layers=sheet.layers.filter(l=>l.visible);
        const at=layers.indexOf(currentLayer());
        this.above=layers.slice(at+1);
        if(this.above.length){
          const under=this.under=document.createElement('canvas');
          under.width=canvas.width;under.height=canvas.height;
          const paint=under.getContext('2d',{willReadFrequently:true});
          for(const layer of layers.slice(0,at+1))renderLayer(layer,null,paint);
          // Cache the upper layers for motion. Use the original blend order
          // at pen lift to avoid rounding changes on translucent edges.
          const cover=this.cover=document.createElement('canvas');
          cover.width=canvas.width;cover.height=canvas.height;
          const top=cover.getContext('2d',{willReadFrequently:true});
          for(const layer of this.above)renderLayer(layer,null,top);
        }
      }
    }
    clearTimeout(this.expiry);
    this.stroke=action;
    this.drawn=0;
  }
  releaseAfterPause(){
    clearTimeout(this.expiry);
    this.expiry=setTimeout(()=>this.clear(),joinPauseMs+100);
  }
  snapshot(surface,x0,y0,x1,y1){
    if(this.under)return [{tile:this.under,x:0,y:0}];
    if(!this.blocks.has(surface))this.blocks.set(surface,new Map());
    const grid=this.blocks.get(surface),step=384,visible=[];
    for(let y=Math.floor(y0/step)*step;y<y1;y+=step){
      for(let x=Math.floor(x0/step)*step;x<x1;x+=step){
        const key=y*surface.width+x;
        let tile=grid.get(key);
        if(!tile){
          tile=document.createElement('canvas');
          const w=tile.width=Math.min(step,surface.width-x);
          const h=tile.height=Math.min(step,surface.height-y);
          tile.getContext('2d',{willReadFrequently:true}).drawImage(surface,x,y,w,h,0,0,w,h);
          grid.set(key,tile);
        }
        visible.push({tile,x,y});
      }
    }
    return visible;
  }
  patch(surface,items,area,sx=1,sy=1,tx=0,ty=0){
    const gap=this.sticker?10:0;
    const grid=this.stroke.style!=='puffy'&&this.stroke.kind==='pen';
    const step=grid?regionSize(surface):1;
    const x0=Math.max(gap,Math.floor((area.left*sx+tx-2)/step)*step);
    const y0=Math.max(gap,Math.floor((area.top*sy+ty-2)/step)*step);
    const x1=Math.min(surface.width-gap,Math.ceil((area.right*sx+tx+2)/step)*step);
    const y1=Math.min(surface.height-gap,Math.ceil((area.bottom*sy+ty+2)/step)*step);
    if(x0>=x1||y0>=y1)return;
    const blocks=this.snapshot(surface,x0,y0,x1,y1);
    const c=surface.getContext('2d',{willReadFrequently:true});
    c.save();
    c.beginPath();c.rect(x0,y0,x1-x0,y1-y0);c.clip();
    c.clearRect(x0,y0,x1-x0,y1-y0);
    for(const {tile,x,y} of blocks)c.drawImage(tile,x,y);
    c.setTransform(sx,0,0,sy,tx,ty);
    if(this.stroke.kind==='erase')erasePath(c,this.stroke);
    else if(grid){
      if(!this.grids.has(surface))this.grids.set(surface,new InkGrid(surface));
      this.grids.get(surface).draw(c,{left:x0,top:y0,right:x1,bottom:y1},this.stroke);
    }
    else drawBrush(c,items);
    if(this.cover){
      if(this.stroke.end===undefined)c.drawImage(this.cover,0,0);
      else for(const layer of this.above)renderLayer(layer,null,c);
    }
    c.restore();
  }
  paint(){
    const action=this.stroke,edges=this.edges;
    // Quadratic smoothing can move the last two segments. Earlier parts of
    // a long line stay on screen until the final full stroke on pen lift.
    const tail=this.drawn>3&&action.end===undefined&&action.kind==='pen'&&action.style!=='puffy';
    let area=inkBox(tail?{...action,points:action.points.slice(this.drawn-3)}:action),items;
    this.drawn=action.points.length;
    if(action.style==='puffy'&&action.kind==='pen'){
      const parts=action.end===undefined?this.parts.slice():this.parts;
      const part=inkPart(parts,action);
      area=part.bounds;
      items=part.items;
    }
    this.patch(edges.surface,items,area);
    if(action.end!==undefined){
      // Once the join window closes, keep only the editable path history.
      this.releaseAfterPause();
    }
    if(!this.sticker)for(const side of edges.sides){
      if(area.left>=side.x+side.width||area.right<=side.x||
         area.top>=side.y+side.height||area.bottom<=side.y)continue;
      this.patch(edges.tileFor(side),items,area,edges.fx,edges.fy,edges.box.l-side.ox,edges.box.t-side.oy);
    }
  }
}
const livePen=new PenPreview();

const photoEdges=new DrawingMargin(canvas);
let outside=false;
function syncMargins(){
  photoEdges.configure(!line && outside);
  const changed=photoEdges.sides.length>0;
  $('#photo-edges span').textContent=changed?'余白を調整':'余白を追加';
  $('#photo-edges').classList.toggle('sized',changed);
  syncBackground();
}
function openPhotoSize(){
  if(line||loading||!ready)return;
  cancelGesture();
  openSizeDialog({surface:canvas,current:outside,bg:background,marks:edits,apply:size=>{
    const native=size.width===canvas.width&&size.height===canvas.height&&size.scale===100;
    setPhotoFrame(background,native&&size.bgZoom===100?false:size);
  }});
}
$('#photo-edges').onclick=openPhotoSize;
$('#bg-size').onclick=()=>{photoMenu.close();openPhotoSize()};

function restore() {
  if (line) {
    syncMargins();
    sizeCanvas(...formats[sheet.format]);
    composite();
    updateLayers();
  } else {
    sizeCanvas(base.width, base.height);
    syncMargins();
    photoEdges.paint(edits);
    ctx.clearRect(0,0,canvas.width,canvas.height);
    drawBase(ctx);
    replay(edits,ctx);
  }
  updateButtons();
  syncSelection();
}
function travel(step) {
  batch++;
  livePen.clear();
  cancelGesture();
  picked=null;
  let resized=false;
  if (line) {
    if (!timeline[index + step]) return;
    index += step;
    sheet = timeline[index];
  } else {
    const entry=photoHistory[step>0?cursor:cursor-1];
    if(!entry)return;
    const {at,removed,added}=entry;
    if(entry.backdrop){
      resized=true;
      const state=step>0?entry.backdrop.after:entry.backdrop.before;
      background=state.background;outside=state.outside;
    }else if(entry.flip)photoSign[entry.flip]*=-1;
    else if(step>0)edits.splice(at,removed.length,...added);
    else edits.splice(at,added.length,...removed);
    cursor+=step;
  }
  restore();
  if(resized)fit();
  else if(!line)layout();
}
$('#undo').onclick = () => travel(-1);
$('#redo').onclick = () => travel(1);

const resetDialog = $('#reset-dialog');
$('#reset').onclick = () => {
  cancelGesture();
  $('#reset-title').textContent = line ? 'LINEスタンプを初期化？' : 'らくがきをリセット？';
  $('#reset-info').textContent = line
    ? 'すべてのレイヤーを消して、370 × 320pxの透明なレイヤー1枚に戻します。スタンプ帳はそのままです。'
    : '今の写真はそのままに、描いた線と貼ったスタンプをすべて消します。';
  resetDialog.showModal();
};
$('#confirm-reset').onclick = () => {
  resetDialog.close();
  batch++;
  livePen.clear();
  picked = null;
  placeNext = layersOpen = pan = false;
  settings.mode = 'pen';
  // A reset is a single undoable edit, isolated to the current document.
  if(line) record(emptySheet());
  else {
    photoEdit(0,[],edits.length);
    restore();
  }
  updateTools();
  fit();
};

// Only the view changes when zooming. The bitmap and all strokes stay in file pixels.
const view = {zoom:1, x:0, y:0, width:0, height:0};
const pointers = new Map();
let pinch = null;
let drag = null;
const clamp = (n,lo,hi) => Math.max(lo,Math.min(hi,n));

function viewBox(){
  return !line&&photoEdges.box?photoEdges.box:frameBox(canvas.width,canvas.height,false);
}
function layout() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  const {W,H,dw,dh}=viewBox();
  const scale = Math.min(w/W,h/H) * view.zoom;
  const width = dw*scale, height = dh*scale;
  if (view.width) {
    view.x *= width / view.width;
    view.y *= height / view.height;
  }
  view.width = width;
  view.height = height;
  position();
}

function position() {
  const w = stage.clientWidth, h = stage.clientHeight;
  // When the entire picture fits, a second fingertip must not nudge it.
  const bounds = (d,v) => view.zoom === 1 ? 0 : Math.max(0,(d-v)/2) + Math.min(d,v)*.30;
  const {W,H,l,t,dw,dh}=viewBox();
  const sx=view.width/dw,sy=view.height/dh;
  const mx = bounds(W*sx,w), my = bounds(H*sy,h);
  view.x = clamp(view.x,-mx,mx);
  view.y = clamp(view.y,-my,my);
  // CSS-sized frames keep the browser from trying to allocate a 64x canvas.
  photoFrame.style.width = view.width + 'px';
  photoFrame.style.height = view.height + 'px';
  photoFrame.style.left = (w/2+(l-W/2)*sx+view.x) + 'px';
  photoFrame.style.top = (h/2+(t-H/2)*sy+view.y) + 'px';
  $('#zoom-value').textContent = Math.round(100*view.zoom) + '%';
  $('#zoom-in').disabled = view.zoom >= 64;
  $('#zoom-out').disabled = view.zoom <= 1;
  $('#pan').disabled = view.zoom <= 1;
  $('.view-controls').classList.toggle('zoomed',view.zoom>1);
  drawSelection();
  if (view.zoom === 1 && pan) {
    pan = false;
    updateTools();
  }
}

function fit() {
  view.zoom = 1;
  view.x = view.y = 0;
  layout();
}

function zoomBy(factor, anchor = {x:0,y:0}, destination = anchor) {
  const zoom = clamp(view.zoom * factor,1,64);
  const k = zoom / view.zoom;
  view.x = destination.x + (view.x - anchor.x)*k;
  view.y = destination.y + (view.y - anchor.y)*k;
  view.zoom = zoom;
  view.width *= k;
  view.height *= k;
  if (zoom === 1 && factor < 1 && anchor === destination) fit();
  else position();
}

function local(event) {
  const r = stage.getBoundingClientRect();
  return {x:event.clientX-r.x-r.width/2, y:event.clientY-r.y-r.height/2};
}
function twoFingers() {
  const [a,b] = pointers.values();
  return {x:(a.x+b.x)/2, y:(a.y+b.y)/2, length:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
}

$('#zoom-in').onclick = () => zoomBy(2);
$('#zoom-out').onclick = () => zoomBy(.5);
$('#fit').onclick = fit;
$('#pan').onclick = () => { pan = !pan; updateTools(); };
$('#fold').onclick = () => {
  cancelGesture();
  const folded = editor.classList.toggle('folded');
  $('#fold').setAttribute('aria-expanded',String(!folded));
  $('#fold span').textContent = folded ? 'ツール' : 'たたむ';
  $('#fold').setAttribute('aria-label',folded?'ツールを開く':'たたむ');
  layout();
};

// A Pencil tap with slight tip movement can end without a Safari click.
// Handle pen releases directly. Keep real finger, mouse and keyboard clicks.
let penButtonDown = null, penRelease = null;
for(const controls of [$('.view-controls'),$('#maker'),$('#size-dialog')])controls.addEventListener('pointerdown', e => {
  if (e.pointerType !== 'pen' || e.button !== 0) return;
  const button = e.target.closest('button:enabled');
  if (!button) return;
  e.preventDefault();
  penButtonDown = {button, id:e.pointerId};
});
document.addEventListener('pointerup', e => {
  if (penButtonDown?.id !== e.pointerId || e.pointerType !== 'pen') return;
  const {button} = penButtonDown;
  penButtonDown = null;
  const r = button.getBoundingClientRect();
  const x=e.clientX, y=e.clientY;
  e.preventDefault();
  penRelease = {button, x, y, time:performance.now()};
  if (x>=r.left-3 && x<=r.right+3 && y>=r.top-3 && y<=r.bottom+3) button.click();
}, true);
document.addEventListener('pointercancel', e => {
  if (penButtonDown?.id === e.pointerId) penButtonDown = null;
}, true);
window.addEventListener('blur', () => { penButtonDown = penRelease = null; });
document.addEventListener('pointerdown', () => { penRelease = null; }, true);
document.addEventListener('click', e => {
  // Folding can move the toolbar before the compatibility click arrives.
  if (!penRelease || (!e.detail && !e.pointerType)) return;
  const {button,x,y,time} = penRelease;
  if (performance.now()-time < 700 &&
      (button.contains(e.target) || Math.hypot(e.clientX-x,e.clientY-y)<10)) {
    e.preventDefault();
    e.stopImmediatePropagation();
    penRelease = null;
  }
}, true);
stage.addEventListener('wheel', e => {
  e.preventDefault();
  if (!active) zoomBy(Math.exp(-e.deltaY*.003),local(e));
}, {passive:false});
new ResizeObserver(layout).observe(stage);

function discardStroke() {
  cancelAnimationFrame(frameId);
  frameId = 0;
  if (active) {
    // A cancelled preview must not outlive the last committed stroke.
    if(active.action.kind==='pen')livePen.releaseAfterPause();
    active = null;
    beforeStroke.width=beforeStroke.height=0;
    restore();
  }
}
function cancelGesture() {
  endSliding();
  pointers.clear();
  pinch = drag = null;
  discardStroke();
}
stage.onpointerdown = event => {
  if (event.button !== 0 || !ready || loading) return;
  endSliding();
  stage.setPointerCapture(event.pointerId);
  const p = local(event);
  pointers.set(event.pointerId,p);
  if (pointers.size >= 2) {
    if(pointers.size===2 && active?.action.kind==='adjust'){
      startObjectPinch();
      return;
    }
    if(active?.action.multi)return;
    discardStroke();
    drag=null;
    pinch=twoFingers();
    return;
  }
  if(pan){drag=p;return}
  const rect=canvas.getBoundingClientRect();
  if(event.target.closest('#resize-handle')){
    beginAdjustment(event,currentTarget(),true);
    return;
  }
  const pt=pointAt(event,rect);
  if(line ? pt.x<0||pt.x>canvas.width||pt.y<0||pt.y>canvas.height : !photoEdges.contains(pt))return;
  if(layersOpen || settings.mode==='select' || settings.mode==='stamp'){
    if(pickAt(event,pointAt(event,rect)))return;
  }
  if(line&&!currentLayer().visible)return notify('選んだレイヤーを表示してから編集してください。');
  start(event);
};
stage.onpointermove = event => {
  if (!pointers.has(event.pointerId)) return;
  const p = local(event);
  pointers.set(event.pointerId,p);
  if (pinch && pointers.size >= 2) {
    const next = twoFingers();
    zoomBy(next.length / pinch.length,pinch,next);
    pinch = next;
  } else if (drag) {
    view.x += p.x - drag.x;
    view.y += p.y - drag.y;
    position();
    drag = p;
  } else if (active?.action.multi || active?.id === event.pointerId) {
    extend(event);
    if (!frameId) frameId = requestAnimationFrame(previewStroke);
  }
};
stage.onpointerup = stage.onpointercancel = stage.onlostpointercapture = event => {
  if (!pointers.delete(event.pointerId)) return;
  if (active?.action.multi) {
    if(event.type==='pointerup')finish();
    else discardStroke();
  } else if (active?.id === event.pointerId) {
    if (event.type === 'pointerup') finish(event);
    else discardStroke();
  }
  if (pinch && pointers.size >= 2) pinch = twoFingers();
  if (!pointers.size) pinch = drag = null;
};
stage.oncontextmenu = e => e.preventDefault();
// Older iOS Safari may rubber-band the page despite overscroll-behavior.
// Leave scrolling available inside the tool and layer lists and native dialogs.
for (const surface of [stage, $('#home'), $('header')]) {
  surface.addEventListener('touchmove', event => {
    if (event.cancelable) event.preventDefault();
  }, {passive:false});
}
stage.addEventListener('gesturestart', e=>e.preventDefault(),{passive:false});
window.addEventListener('blur', cancelGesture);

function pointAt(event, rect) {
  return {
    x: (event.clientX - rect.left) * canvas.width / rect.width,
    y: (event.clientY - rect.top) * canvas.height / rect.height
  };
}

function start(event) {
  const point = pointAt(event, canvas.getBoundingClientRect());
  const unit = Math.min(canvas.width, canvas.height) / 360;
  let action;
  if (settings.mode === 'eraser') {
    if(!(line?currentLayer().items:edits).length)return;
    action={kind:'erase',points:[point],size:Math.max(1,unit*settings.eraserSize)};
  } else if (settings.mode === 'pen') {
    action = {
      kind:'pen', points:[point], color:settings[settings.style],
      style:settings.style, size:settings.penSize === 1 ? 1 : Math.max(1,unit*settings.penSize)
    };
  } else {
    const stamp = settings.stamp?.image;
    if (!settings.stamp) return notify('画像を選ぶか、手描きでスタンプを作ってください。');
    if (!stamp?.naturalWidth) return notify('スタンプを読み込んでいます。');
    // Keep the decoded image in the action, even if its library entry is removed.
    action = {kind:'stamp', ...point, stamp, size:unit*settings.stampSize};
  }
  if(action.kind==='pen'){
    groupStroke(action,line?currentLayer().items.at(-1):edits.at(-1));
    livePen.begin(action,photoEdges,line);
  }else{
    batch++;
    livePen.clear();
    if(!line){
      beforeStroke.width=canvas.width;
      beforeStroke.height=canvas.height;
      const previous=beforeStroke.getContext('2d');
      if(action.kind==='erase')replay(edits,previous);
      else previous.drawImage(canvas,0,0);
    }
  }
  active={id:event.pointerId,action};
  previewStroke();
}

function extend(event) {
  const {action} = active;
  const rect = canvas.getBoundingClientRect();
  if(action.kind==='adjust'){
    extendAdjustment(action,event);
  } else if (action.kind === 'stamp') {
    Object.assign(action, pointAt(event, rect));
  } else {
    const events = event.getCoalescedEvents?.() || [];
    for (const sample of events.length ? events : [event]) {
      const point = pointAt(sample, rect);
      const last = action.points[action.points.length - 1];
      if (point.x !== last.x || point.y !== last.y) action.points.push(point);
    }
  }
}

function previewStroke() {
  frameId = 0;
  if(active.action.kind==='adjust')return paintAdjustment(active.action);
  if(active.action.kind==='pen'){
    if(line)$('#empty').hidden=true;
    return livePen.paint();
  }
  if(!line && outside)photoEdges.paint([...edits,active.action]);
  if(active.action.kind==='erase'){
    if(line){
      const layer=currentLayer();
      return composite(null,{...layer,items:erasedItems(layer.items,active.action)});
    }
    // Start with just the artwork so even translucent photos keep their alpha.
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(beforeStroke,0,0);
    erasePath(ctx,active.action);
    ctx.save();
    ctx.globalCompositeOperation='destination-over';
    drawBase(ctx);
    ctx.restore();
    return;
  }
  if (line) return composite(active.action);
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(beforeStroke,0,0);
  render(active.action,ctx);
}

function finish(event) {
  if (!active) return;
  cancelAnimationFrame(frameId);
  frameId = 0;
  if (event) extend(event);
  const action = active.action;
  if(action.kind==='adjust'){
    active=null;
    commitAdjustment(action);
    return;
  }
  action.end=performance.now();
  if(action.kind==='erase'){
    active=null;
    beforeStroke.width=beforeStroke.height=0;
    const source=line?currentLayer().items:edits;
    const items=erasedItems(source,action);
    if(items===source)return restore();
    if(line)changeLayer({...currentLayer(),items});
    else {photoEdit(0,items);restore()}
    return;
  }
  if (action.kind==='stamp' && (line ? action.x<0 || action.y<0 || action.x>canvas.width || action.y>canvas.height : !photoEdges.contains(action))) {
    discardStroke();
    return;
  }
  if(action.kind==='stamp'){
    picked={layerId:line?sheet.selected:null,first:line?currentLayer().items.length:edits.length,count:1};
  }
  if (line) {
    const layer = currentLayer();
    action.format=sheet.format;
    const painted=action.kind==='pen';
    if(painted)previewStroke();
    active=null;
    changeLayer({...layer,items:[...layer.items,action]},painted);
  } else {
    previewStroke();
    if(action.kind==='stamp')beforeStroke.width=beforeStroke.height=0;
    active=null;
    photoEdit(edits.length,[action]);
    updateButtons();
    if(action.kind==='stamp')syncSelection();
  }
}

function readURL(file) {
  return new Promise((resolve,reject)=>{
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function decode(file) {
  // Safari applies EXIF orientation on decode. FileReader also works in views
  // which allow data URLs but disallow loading blob URLs.
  const image = new Image();
  image.src = await readURL(file);
  await image.decode();
  if (!image.naturalWidth || !image.naturalHeight) throw new Error('Empty image');
  return image;
}

// Keep the original 12 MP iPhone pixels. Bound both area and individual
// sides so larger images still fit Safari's canvas and memory limits.
function importScale(w,h){
  return Math.min(1,8192/Math.max(w,h),Math.sqrt(16000000/(w*h)));
}
// Use the same pixel budget for the photo, image layers and personal stamps.
// Copy only decoded pixels, preserving transparency and dropping file metadata.
function copyPhoto(image, target=document.createElement('canvas')) {
  const w = image.naturalWidth || image.width, h = image.naturalHeight || image.height;
  const k = importScale(w,h);
  const width = Math.max(1,Math.round(w*k)), height = Math.max(1,Math.round(h*k));
  target.width = width;
  target.height = height;
  const paint=target.getContext('2d');
  paint.imageSmoothingQuality='high';
  paint.drawImage(image,0,0,width,height);
  return target;
}

function pngBlob(source) {
  return new Promise((resolve,reject)=>source.toBlob(blob=>{
    if (blob) resolve(blob);
    else reject(new Error('Empty PNG'));
  },'image/png'));
}

function assignPhoto(image) {
  const {width,height}=copyPhoto(image,base);
  outside=false;
  background=null;
  livePen.clear();
  beforeStroke.width=beforeStroke.height=0;
  picked=null;
  photoSign.x=photoSign.y=1;
  photoHistory.length=0;
  edits.length = 0;
  cursor = 0;
  hasPhoto = ready = true;
  restore();
  fit();
  if(width!==image.naturalWidth || height!==image.naturalHeight)
    notify('大きな画像のため、'+width+' × '+height+' pxで編集します。');
}

async function addStickerImage(file) {
  const header = new Uint8Array(await file.slice(0,8).arrayBuffer());
  const isPNG = header.join(',') === '137,80,78,71,13,10,26,10';
  const isJPEG = header[0] === 255 && header[1] === 216 && header[2] === 255;
  if (!isPNG && !isJPEG) {
    notify('JPEGまたはPNG形式の画像を選んでください。');
    return;
  }
  // Scale from the source each time the layer is enlarged or repositioned.
  // A decoded image can be evicted on iPad, unlike a retained canvas per layer.
  let bitmap = await decode(file);
  if (importScale(bitmap.naturalWidth,bitmap.naturalHeight)<1) {
    const reduced=copyPhoto(bitmap);
    try { bitmap=await decode(await pngBlob(reduced)); }
    finally { reduced.width=reduced.height=0; }
  }
  const w = canvas.width, h = canvas.height;
  const sw=bitmap.naturalWidth, sh=bitmap.naturalHeight;
  let scale = Math.min((w-20)/sw,(h-20)/sh);
  // Do not shrink an already padded, submission-sized PNG a second time.
  if (isPNG && sw === w && sh === h) {
    const preview=copyPhoto(bitmap);
    const data=preview.getContext('2d').getImageData(0,0,w,h).data;
    preview.width=preview.height=0;
    let padded = true;
    for (let i=0;i<w*h;i++) {
      if (data[i*4+3] && (i%w<10 || i%w>=w-10 || i<10*w || i>=(h-10)*w)) {
        padded = false;
        break;
      }
    }
    if (padded) scale = 1;
  }
  const width = Math.max(1, Math.round(sw*scale)), height = Math.max(1, Math.round(sh*scale));
  picked=null;
  pan=false;
  layersOpen=true;
  updateTools();
  addLayer({kind:'image', type:isPNG ? 'PNG' : 'JPEG', bitmap, width, height, format:sheet.format});
}

// Backgrounds stay below both the original and any additions. None of the
// image inputs in this menu register a personal stamp or upload a photo.
const photoMenu=$('#photo-menu'), backing=$('#backing');
let background=null;
function syncBackground(){
  backing.hidden=line||!background;
  if(backing.hidden){backing.replaceChildren();return}
  if(background.image){
    if(backing.firstChild!==background.image)backing.replaceChildren(background.image);
    const {W,H}=photoEdges.box,im=background.image;
    const k=backgroundScale(W,H,im,outside?.bgZoom);
    im.style.width=100*im.naturalWidth*k/W+'%';
    im.style.height=100*im.naturalHeight*k/H+'%';
    backing.style.backgroundColor='';
  }else{
    backing.replaceChildren();
    backing.style.backgroundColor=background.color;
  }
}
function backgroundScale(w,h,im,zoom=100){
  return Math.max(w/im.naturalWidth,h/im.naturalHeight)*zoom/100;
}
function paintBackground(c,bg,zoom){
  const w=c.canvas.width,h=c.canvas.height;
  if(bg.color){
    c.fillStyle=bg.color;
    c.fillRect(0,0,w,h);
  }else{
    const im=bg.image;
    const k=backgroundScale(w,h,im,zoom);
    const a=im.naturalWidth*k,b=im.naturalHeight*k;
    c.imageSmoothingQuality='high';
    c.drawImage(im,(w-a)/2,(h-b)/2,a,b);
  }
}
function setBackground(next){
  photoMenu.close();
  if(!background&&!next)return;
  // An existing custom size always wins over automatic margins.
  setPhotoFrame(next,next&&!outside?true:outside);
  if(next&&!photoEdges.sides.length)notify('「余白を追加」で写真を小さくすると、周りに背景が見えます。');
}
function setPhotoFrame(next,size){
  const unchanged=outside===size || (size?.width && outside?.width===size.width &&
    outside.height===size.height && outside.scale===size.scale && outside.bgZoom===size.bgZoom);
  if(background===next&&unchanged)return;
  batch++;
  const before={background,outside},after={background:next,outside:size};
  photoHistory.length=cursor;
  photoHistory.push({backdrop:{before,after}});
  cursor++;
  background=after.background;
  outside=after.outside;
  picked=null;
  restore();fit();
}
$('#photo-options').onclick=()=>{
  cancelGesture();
  $('#bg-clear').disabled=!background;
  for(const b of $('#bg-swatches').children)pressed(b,b.value===background?.color);
  photoMenu.showModal();
};
for(const [name,color] of [['白','#ffffff'],['黒','#23212e'],['ピンク','#ffb9d8'],['水色','#abeaff'],['ラベンダー','#d8caff'],['ミント','#b5f6df'],['黄','#fff1a6']]){
  const button=document.createElement('button');
  button.style.backgroundColor=button.value=color;
  button.setAttribute('aria-label',name);
  button.onclick=()=>setBackground({color});
  $('#bg-swatches').append(button);
}
$('#bg-color').onchange=e=>setBackground({color:e.target.value});
$('#bg-clear').onclick=()=>setBackground(null);
$('#swap-photo').onchange=e=>{
  const f=e.target.files[0];e.target.value='';
  if(f){photoMenu.close();selected(f)}
};
async function addPhotoFile(e){
  const f=e.target.files[0];e.target.value='';
  if(!f||loading)return;
  photoMenu.close();
  loading=true;updateButtons();
  try{
    let image=await decode(f);
    if(importScale(image.naturalWidth,image.naturalHeight)<1){
      const smaller=copyPhoto(image);
      try{image=await decode(await pngBlob(smaller))}
      finally{smaller.width=smaller.height=0}
    }
    image.alt='';image.draggable=false;
    if(e.target.id==='bg-image'){
      setBackground({image});
      return;
    }
    const w=canvas.width,h=canvas.height;
    const scale=.58*Math.min(w/image.naturalWidth,h/image.naturalHeight);
    const item={kind:'stamp',photo:true,stamp:image,x:w/2,y:h/2,
      size:Math.max(image.naturalWidth,image.naturalHeight)*scale};
    batch++;
    picked={layerId:null,first:edits.length,count:1};
    photoEdit(edits.length,[item],0);
    pan=layersOpen=placeNext=false;
    settings.mode='select';
    restore();fit();updateTools();
  }catch{notify('画像を開けませんでした。別の画像を選んでください。')}
  finally{loading=false;updateButtons()}
}
$('#add-photo').onchange=$('#bg-image').onchange=addPhotoFile;

let pendingFile;
async function importImage(file) {
  if (loading || !file) return;
  cancelGesture();
  loading = true;
  updateButtons();
  try {
    if (line) await addStickerImage(file);
    else assignPhoto(await decode(file));
  } catch {
    notify('画像を開けませんでした。別の画像を選んでください。');
  } finally {
    loading = false;
    updateButtons();
  }
}
function selected(file) {
  if (!file || loading) return;
  if (!line && cursor > 0) {
    pendingFile = file;
    $('#replace').showModal();
  } else importImage(file);
}
$('#file').onchange = event => {
  const file = event.target.files[0];
  event.target.value = '';
  selected(file);
};
$('#accept').onclick = () => {
  $('#replace').close();
  importImage(pendingFile);
};
$('#replace').onclose = () => pendingFile = null;
$('#paste').onclick = () => {
  $('#paste-status').textContent = '';
  $('#paste-dialog').showModal();
  $('#paste-zone').focus();
};
$('#paste-zone').onbeforeinput = e=>e.preventDefault();
document.addEventListener('paste',e => {
  if (document.querySelector("#library[open],#maker[open],#stamp-detail[open],#photo-menu[open],#size-dialog[open]") || editor.hidden || resetDialog.open || $('#replace').open || $('#export').open) return;
  e.preventDefault();
  const file = Array.from(e.clipboardData?.files || []).find(f=>f.type.startsWith('image/'));
  if (!file) {
    $('#paste-status').textContent = '画像をコピーしてから、もう一度お試しください。';
    return;
  }
  $('#paste-dialog').close();
  selected(file);
});
stage.ondragover = e => e.preventDefault();
stage.ondrop = e => {
  e.preventDefault();
  selected(e.dataTransfer.files[0]);
};
const updateLog = $('#history');
const latest = updateLog.querySelector('time');
const updated = $('#updates time');
updated.dateTime = latest.dateTime;
updated.textContent = latest.dateTime.slice(5).replace('-', '/') + ' 更新';
$('#updates').onclick = () => {
  updateLog.showModal();
  updateLog.querySelector('ol').scrollTop = 0;
};
document.querySelectorAll('.close').forEach(btn=>btn.onclick=()=>btn.closest('dialog').close());

function openEditor(isLine) {
  batch++;
  livePen.clear();
  picked=null;placeNext=false;
  line = isLine;
  layersOpen = pan = false;
  settings.mode = 'pen';
  $('#home').hidden = true;
  editor.hidden = false;
  editor.classList.toggle('line',line);
  if (editor.classList.contains('folded')) $('#fold').click();
  $('#line-controls').hidden = $('#safe-zone').hidden = !line;
  $('#empty').hidden = true;
  // The iOS photo picker may use a compatibility conversion for a list
  // of specific image types. addStickerImage still checks the actual bytes.
  $('#file').accept = 'image/*';
  $('#upload-label').textContent = line ? '画像を追加' : '写真を選ぶ';
  $('#file').setAttribute('aria-label',$('#upload-label').textContent);
  $('#save-label').textContent = appleMobile ? '写真に保存' : line ? 'PNG保存' : '保存する';

  canvas.setAttribute('aria-label',line ? '透過スタンプの編集' : '写真にらくがき');
  ready = line || hasPhoto;
  updateTools();
  if (ready) restore();
  else updateButtons();
  fit();
}
$('#start-photo').onclick = () => {
  openEditor(false);
  // iOS requires the picker to open in the same gesture as the home card.
  if (!hasPhoto) $('#file').click();
};
$('#start-line').onclick = () => openEditor(true);
$('#back').onclick = () => {
  cancelGesture();
  livePen.clear();
  editor.hidden = true;
  $('#home').hidden = false;
};

// PNG pHYs chunk at 3,780 pixels/metre (96 dpi), with its precomputed CRC.
// Browsers don't all emit a resolution chunk for canvas PNGs.
async function withResolution(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const data = new DataView(bytes.buffer);
  const phys = new Uint8Array([0,0,0,9,112,72,89,115,0,0,14,196,0,0,14,196,1,149,43,14,27]);
  const parts = [bytes.subarray(0,33),phys];
  for (let i=33; i<bytes.length;) {
    const next = i + data.getUint32(i) + 12;
    if (data.getUint32(i+4) !== 0x70485973) parts.push(bytes.subarray(i,next));
    i = next;
  }
  return new Blob(parts,{type:'image/png'});
}

// Clear only the connected colour touched in the export preview. Compare
// with the original seed, never the previous pixel (avoids gradient drift).
function clearConnectedBackground({data, width, height}, x, y, tolerance = 36) {
  x = Math.floor(x);
  y = Math.floor(y);
  if (!(x >= 0 && x < width && y >= 0 && y < height)) return 0;
  const seed = 4 * (y * width + x);
  if (!data[seed + 3]) return 0;
  const r = data[seed], g = data[seed + 1], b = data[seed + 2];
  const limit = Number.isFinite(tolerance) ? Math.max(0, tolerance) : 36;
  const r0 = r - limit, r1 = r + limit, g0 = g - limit, g1 = g + limit, b0 = b - limit, b1 = b + limit;
  function matches(i) {
    const p = i * 4;
    return data[p + 3] && data[p] >= r0 && data[p] <= r1 && data[p + 1] >= g0 &&
      data[p + 1] <= g1 && data[p + 2] >= b0 && data[p + 2] <= b1;
  }
  // Mark each horizontal run immediately. Transparent pixels are barriers
  // and double as visited flags. No recursion or full-size mask is needed.
  let stack = new Uint32Array(1024), n = 0, count = 0;
  function clearRun(i) {
    const row = i - i % width;
    let left = i, right = i;
    while (left > row && matches(left - 1)) left--;
    while (right + 1 < row + width && matches(right + 1)) right++;
    data.fill(0, left * 4, (right + 1) * 4);
    count += right - left + 1;
    if (n === stack.length) {
      const larger = new Uint32Array(n * 2);
      larger.set(stack);
      stack = larger;
    }
    stack[n++] = left;
    stack[n++] = right;
    return right;
  }
  clearRun(seed / 4);
  while (n) {
    const right = stack[--n], left = stack[--n];
    for (let offset = -width; offset <= width; offset += width * 2) {
      if (left + offset < 0 || right + offset >= width * height) continue;
      for (let i = left + offset; i <= right + offset; i++) {
        if (matches(i)) i = clearRun(i);
      }
    }
  }
  return count;
}

const dialog = $('#export');
let result = $('#result');
const download = $('#download');
const openPNG = $('#open-png');
const appleMobile=/iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.maxTouchPoints>1 && /Mac/.test(navigator.platform));
if(appleMobile){
  dialog.classList.add('photos');
  $('#other-uses').prepend($('#file-action'));
  openPNG.textContent='長押しできないときは画像だけを開く';
}
let exportFile, exportURL, exportCopy;
let busyExport=false, artOnly=false, picking=false;
let outputScale=1, useFileSheet=false, backgroundPoints=[];
const largeScale=8;

// Safari's image menu acts on the image resource. Give it the original
// PNG bytes and a .png name, scoped to this window, even while offline.
const imageWorkerURL=new URL('./photo-worker.js',location.href).href;
let localImage=null, workerReady;
async function enablePhotoWorker(){
  const sw=navigator.serviceWorker;
  if(!sw||!window.isSecureContext)return false;
  const ours=()=>sw.controller?.scriptURL===imageWorkerURL;
  if(sw.controller&&!ours())return false;
  const previous=await sw.getRegistration();
  if(previous&&[previous.installing,previous.waiting,previous.active]
    .some(worker=>worker&&worker.scriptURL!==imageWorkerURL))return false;
  sw.addEventListener('message',event=>{
    const port=event.ports[0];
    if(!port||event.source?.scriptURL!==imageWorkerURL||event.data?.type!=='local-png')return;
    port.postMessage(localImage&&event.data.path===localImage.path?localImage.file:null);
    port.close();
  });
  const registration=await sw.register(imageWorkerURL,{scope:'./'});
  if(!ours())await new Promise(resolve=>{
    const finish=()=>{clearTimeout(timer);sw.removeEventListener('controllerchange',finish);resolve()};
    const timer=setTimeout(finish,1500);
    sw.addEventListener('controllerchange',finish);
    registration.active?.postMessage('attach-photo-tab');
  });
  return ours();
}
function bounded(promise,ms){
  let timer;
  const timeout=new Promise(resolve=>{timer=setTimeout(()=>resolve(false),ms)});
  return Promise.race([promise,timeout]).finally(()=>clearTimeout(timer));
}
async function photoResource(file,blobURL){
  const image=new Image();
  image.id='result';
  image.alt=appleMobile?'長押しして写真に保存するPNG':'保存するPNG';
  image.onclick=result.onclick;
  localImage=null;
  if(appleMobile){
    try{
      if(await bounded(workerReady,1800)&&navigator.serviceWorker.controller?.scriptURL===imageWorkerURL){
        const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
        const path=new URL('./__local-png/',location.href).pathname+id+'/'+file.name;
        localImage={file,path};
        image.src=path;
        if(await bounded(image.decode().then(()=>true),2200))return image;
      }
    }catch{ /* In-app browsers may block service workers. */ }
    localImage=null;
    // The data URI embeds exactly the same encoded bytes. Avoid a large
    // base64 allocation for full-resolution photographic exports.
    if(file.size<=8*1024*1024){
      try{
        image.src=await readURL(file);
        await image.decode();
        return image;
      }catch{ /* Fall through to a memory-backed file URL. */ }
    }
  }
  image.src=blobURL;
  await image.decode();
  return image;
}

// iOS can fetch the file after the dialog closes. Do not revoke a URL
// used for a download or a new tab while Safari is still opening it.
let pendingURL;
function retireURL(url){
  if(!url)return;
  if(url===pendingURL){
    pendingURL=null;
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }else URL.revokeObjectURL(url);
}
function releaseExport(){
  localImage=null;
  retireURL(exportURL);
  exportFile=exportURL=null;
  if(exportCopy)exportCopy.width=exportCopy.height=0;
  exportCopy=null;
}

// Compare actual decoded alpha values in short strips. A second full-size
// photo canvas would put Safari close to its canvas memory limit.
function inspectAlpha(image,reference){
  const w=image.naturalWidth,h=image.naturalHeight;
  if(!w||!h||w>8192||h>8192||w*h>16100000)throw Error('Image dimensions');
  const sizeMatch=w===(reference.naturalWidth||reference.width) &&
                  h===(reference.naturalHeight||reference.height);
  const buffer=document.createElement('canvas');
  buffer.width=w;
  buffer.height=Math.min(h,128);
  const c=buffer.getContext('2d',{willReadFrequently:true});
  function rows(source,y,n){
    c.clearRect(0,0,w,n);
    c.drawImage(source,0,y,w,n,0,0,w,n);
    return c.getImageData(0,0,w,n).data;
  }
  let match=sizeMatch, empty=0, partial=0, left=w, right=-1, top=h, bottom=-1;
  try{
    for(let y=0;y<h;y+=buffer.height){
      const n=Math.min(buffer.height,h-y);
      const data=rows(image,y,n);
      const prior=match?rows(reference,y,n):null;
      let i=3;
      for(let row=y;row<y+n;row++){
        let first=w,last=-1;
        for(let x=0;x<w;x++,i+=4){
          const alpha=data[i];
          if(prior&&alpha!==prior[i])match=false;
          if(!alpha){empty++;continue}
          // WebKit can round opaque pixels to 254 when resizing a layer.
          // Ignore that in the description only. The comparison above is exact.
          if(alpha<254)partial++;
          if(first===w)first=x;
          last=x;
        }
        if(last>=0){
          left=Math.min(left,first);right=Math.max(right,last);
          top=Math.min(top,row);bottom=row;
        }
      }
    }
  }finally{buffer.width=buffer.height=0}
  const pixels=w*h;
  const kind=empty===pixels?'blank':!empty?(partial?'partial':'solid'):
    !partial&&pixels-empty===(right-left+1)*(bottom-top+1)?'border':'clear';
  return {kind,match};
}
const alphaText={
  blank:'画像全体が透明です。背景の設定を確認してください。',
  solid:'透明な部分はありません',
  partial:'半透明の部分があります',
  border:'外側の余白だけが透明です',
  clear:'市松模様の部分は透明です'
};
let alphaKind;
function pickBackground(on){
  picking=on;
  result.classList.toggle('picking',on);
  pressed($('#cutout'),on);
  $('#cutout').textContent=on?'色選びを終了':'タップした色を透明にする';
  $('.guide').textContent=on
    ? '上の画像で消したい色をタップ。つながった部分だけが透明になります。'
    : alphaText[alphaKind];
}
function showSettings(open){
  $('#save-main').hidden=open;
  $('#save-settings').hidden=!open;
  $('#export-title').textContent=open?'保存設定':appleMobile?'写真に保存':'PNGで保存';
  if(appleMobile){
    openPNG.hidden=open;
    if(open)result.removeAttribute('aria-describedby');
    else result.setAttribute('aria-describedby','photo-steps');
  }
  pickBackground(false);
  if(dialog.open)$('#export-title').focus({preventScroll:true});
  dialog.scrollTop=0;
}
$('#settings-button').onclick=()=>showSettings(true);
$('#settings-done').onclick=()=>showSettings(false);
function lockExport(locked){
  busyExport=locked;
  dialog.querySelectorAll('button').forEach(b=>b.disabled=locked);
  for(const link of [download,openPNG])link.setAttribute('aria-disabled',String(locked));
}
openPNG.onclick=e=>{
  if(busyExport || !exportURL)return e.preventDefault();
  pendingURL=exportURL;
};
download.onclick=async e=>{
  if(busyExport || !exportURL)return e.preventDefault();
  pendingURL=exportURL;
  if(!useFileSheet)return;
  e.preventDefault();
  try { await navigator.share({files:[exportFile]}); }
  catch(error){
    if(error.name==='AbortError')return;
    showSettings(false);
    openPNG.hidden=false;
    $('.file-help').textContent='画像を開いて保存してください。';
    openPNG.scrollIntoView({block:'nearest'});
  }
};
const copyPNG=$('#copy-png'), copyStatus=$('#copy-status');
copyPNG.hidden=!(navigator.clipboard?.write && window.ClipboardItem &&
  (!ClipboardItem.supports || ClipboardItem.supports('image/png')));
copyPNG.onclick=async()=>{
  const file=exportFile;
  if(!file||busyExport)return;
  try{
    await navigator.clipboard.write([new ClipboardItem({'image/png':file})]);
    if(file===exportFile)copyStatus.textContent='PNGをコピーしました。貼り付け先によっては透過や画質が変わります。';
  }catch{
    if(file===exportFile)copyStatus.textContent='コピーできませんでした。ファイルに保存してください。';
  }
};
dialog.oncancel=e=>{if(busyExport)e.preventDefault()};

// One lossless file is used for the preview, file download and native share.
async function encodeExport(source){
  let blob=await pngBlob(source);
  if(line)blob=await withResolution(blob);
  const name=line?{sticker:'01',main:'main',tab:'tab'}[sheet.format]+(outputScale>1?'-large':'')+'.png':'kumapuri.png';
  const file=new File([blob],name,{type:'image/png'});
  // Verify the PNG *after* encoding it. LINE's mandatory padding alone
  // does not imply the imported artwork itself has a clear background.
  const url=URL.createObjectURL(file);
  const previousImage=localImage;
  let encoded;
  try{
    encoded=await photoResource(file,url);
    const inspection=inspectAlpha(encoded,source);
    if(!inspection.match)throw Error('PNG alpha mismatch');
    alphaKind=inspection.kind;
  }catch(error){
    localImage=previousImage;
    URL.revokeObjectURL(url);
    throw error;
  }
  const oldURL=exportURL;
  exportURL=url;
  exportFile=file;
  // Display the very IMG whose decoded alpha we just checked. Do not make
  // another request or draw the preview's checkerboard into a canvas.
  result.replaceWith(encoded);
  result=encoded;
  download.href=openPNG.href=exportURL;
  download.download=name;
  retireURL(oldURL);
  $('#details').textContent=(line?(outputScale===1?'LINE申請用':'高画質')+' ・ ':'')+
    source.width+' × '+source.height+' px'+
    (line&&outputScale===1?' ・ '+Math.ceil(file.size/1024)+' KB':'');
  $('#alpha-label').textContent=alphaText[alphaKind];
  $('#alpha-label').dataset.kind=alphaKind;
  openPNG.hidden=!appleMobile;
  copyStatus.textContent='';
  $('#photo-steps').hidden=!appleMobile;
  $('#other-uses').hidden=!appleMobile&&copyPNG.hidden;
  try { useFileSheet=!!(appleMobile && navigator.share && navigator.canShare?.({files:[file]})); }
  catch { useFileSheet=false; }
  $('#download span').textContent=useFileSheet?'PNGをファイルに保存':'PNGをダウンロード';
  $('.file-help').textContent=useFileSheet
    ? '次の画面で「ファイルに保存」を選択'
    : appleMobile?'保存先は「ファイル」アプリのダウンロードです。':'';
  $('#restore-bg').hidden=!backgroundPoints.length&&!artOnly;
  pressed($('#art-only'),artOnly);
  pressed($('#line-size'),outputScale===1);
  pressed($('#large-size'),outputScale>1);
  $('#quality-note').hidden=outputScale===1;
  pickBackground(picking);
}

$('#save').onclick = async () => {
  endSliding();
  finish();
  if(line && !ctx.getImageData(0,0,canvas.width,canvas.height).data.some((v,i)=>i%4===3 && v)){
    notify('画像を追加するか、表示中のレイヤーに描いてください。');
    return;
  }
  loading=true;
  updateButtons();
  try {
    if(appleMobile)workerReady??=enablePhotoWorker().catch(()=>false);
    artOnly=picking=false;
    outputScale=1;
    backgroundPoints=[];
    $('#output-size').hidden=!line;
    $('#line-size small').textContent=canvas.width+' × '+canvas.height+' px';
    $('#large-size small').textContent=canvas.width*largeScale+' × '+canvas.height*largeScale+' px';
    $('#art-only').hidden=line||!edits.length;
    await encodeExport(renderExport());
    showSettings(false);
    dialog.showModal();
    dialog.scrollTop=0;
  } catch { releaseExport();notify('保存用の画像を作れませんでした。'); }
  finally { loading=false;updateButtons(); }
};

// Render large LINE PNGs from stroke paths and imported sources. The visible
// document, its undo history and its checkerboard are never part of this buffer.
function renderExport(){
  if(exportCopy)exportCopy.width=exportCopy.height=0;
  exportCopy=null;
  if(outputScale===1&&!artOnly&&!backgroundPoints.length){
    if(line || (!outside&&!background))return canvas;
    const result=photoEdges.expand(canvas,background);
    if(result!==canvas)exportCopy=result;
    return result;
  }
  exportCopy=document.createElement('canvas');
  let width=exportCopy.width=canvas.width*outputScale;
  let height=exportCopy.height=canvas.height*outputScale;
  let c=exportCopy.getContext('2d');
  if(outputScale>1){
    c.save();
    c.scale(outputScale,outputScale);
    c.beginPath();
    c.rect(10,10,canvas.width-20,canvas.height-20);
    c.clip();
    for(const layer of sheet.layers)if(layer.visible)renderLayer(layer,null,c,true);
    c.restore();
  }else if(artOnly)replay(edits,c);
  else c.drawImage(canvas,0,0);
  if(!line && (outside||background)){
    const expanded=photoEdges.expand(exportCopy,artOnly?null:background);
    if(expanded!==exportCopy){
      exportCopy.width=exportCopy.height=0;
      exportCopy=expanded;
      width=expanded.width;height=expanded.height;
      c=expanded.getContext('2d');
    }
  }
  if(backgroundPoints.length){
    const data=c.getImageData(0,0,width,height);
    for(const p of backgroundPoints)clearConnectedBackground(data,p.x*outputScale,p.y*outputScale);
    c.putImageData(data,0,0);
  }
  return exportCopy;
}

async function changeOutput(mode,point){
  if(busyExport)return;
  const prior={outputScale,backgroundPoints,artOnly};
  lockExport(true);
  try{
    if(mode==='reset'||(mode==='art'&&artOnly)){
      backgroundPoints=[];
      picking=artOnly=false;
    }else if(mode==='art'){
      artOnly=true;
      backgroundPoints=[];
      picking=false;
    }else if(mode==='cut'){
      const c=(exportCopy||canvas).getContext('2d');
      if(!c.getImageData(Math.floor(point.x*outputScale),Math.floor(point.y*outputScale),1,1).data[3]){
        $('.guide').textContent='ここはすでに透明です。消したい色をタップしてください。';
        return;
      }
      backgroundPoints=[...backgroundPoints,point];
    }else outputScale=mode==='large'?largeScale:1;
    await encodeExport(renderExport());
  }catch{
    ({outputScale,backgroundPoints,artOnly}=prior);
    $('.guide').textContent='画像を作れませんでした。変更前のPNGを表示しています。';
  }finally{lockExport(false)}
}
$('#line-size').onclick=()=>changeOutput('line');
$('#large-size').onclick=()=>changeOutput('large');
$('#cutout').onclick=()=>pickBackground(!picking);
$('#art-only').onclick=()=>changeOutput('art');
$('#restore-bg').onclick=()=>changeOutput('reset');
result.onclick=e=>{
  if(!picking)return;
  const rect=result.getBoundingClientRect();
  changeOutput('cut',{x:(e.clientX-rect.left)*result.naturalWidth/rect.width/outputScale,
    y:(e.clientY-rect.top)*result.naturalHeight/rect.height/outputScale});
};
dialog.onclose = () => {
  result.removeAttribute('src');
  download.removeAttribute('href');
  openPNG.removeAttribute('href');
  releaseExport();
};
