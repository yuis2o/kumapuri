'use strict';

const $ = selector => document.querySelector(selector);
const canvas = $('#photo');
const ctx = canvas.getContext('2d');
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
function groupStroke(action,last){
  const join=last?.kind==='pen' && last.batch===batch && last.style===action.style && last.color===action.color && performance.now()-last.end<2000;
  action.batch=join?last.batch:++batch;
}
const settings = {
  mode: 'pen', style: 'normal', stamp: null,
  normal:'#ff4893', translucent:'#ff4893', outline:'#ff4893',
  neon:'#5bcaff', blackneon:'#ff4893', pixel:'#b586fb',
  puffy:'#ff4893', glitter:'#ffdb3d', stitch:'#5bcaff',
  penSize: 7, stampSize: 64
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
function photoEdit(at,added){
  const removed=edits.splice(at,added.length,...added);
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
let layerID = 0;
function newLayer() {
  const id = ++layerID;
  return {id, name:'レイヤー ' + id, visible:true, items:[], factor:1};
}
const first = newLayer();
let sheet = {format:'sticker', selected:first.id, layers:[first]};
const timeline = [sheet];
let index = 0;
function currentLayer() { return sheet.layers.find(l => l.id === sheet.selected); }

function updateButtons() {
  $('#undo').disabled = !(line ? index : cursor) || loading;
  $('#redo').disabled = (line ? index === timeline.length - 1 : cursor === photoHistory.length) || loading;
  $('#save').disabled = !ready || loading;
  $('#file').disabled = $('#back').disabled = $('#paste').disabled = $('#format').disabled = loading;
  $('.loading').hidden = !loading;
  editor.classList.toggle('needs-photo', !ready);
  $('#photo-prompt').hidden = ready || loading;
  photoFrame.hidden = !ready;
}

function updateSize() {
  const pen=settings.mode==='pen';
  const target=currentTarget();
  const slider=layersOpen?$('#layer-size'):$('#size');
  if(!layersOpen)$('#size-label').textContent=pen?'太さ':'サイズ';
  const info=target?scaleInfo(target):null;
  const value=info?info.value:pen?settings.penSize:settings.stampSize;
  slider.min=info?info.min:pen?1:8;
  slider.max=info?info.max:pen?24:360;
  slider.disabled=!target&&(layersOpen||settings.mode==='select');
  slider.value=Math.round(value);
  showValue(slider,info?.percent);
}

function updateTools() {
  const pen = settings.mode === 'pen';
  pressed($('#layers'),layersOpen);
  pressed($('#pan'),pan);
  stage.classList.toggle('moving',pan || layersOpen || settings.mode==='select');
  $('.layer-tools').hidden = !layersOpen;
  $('.size').hidden = layersOpen;
  pressed($('#pen'), pen && !layersOpen);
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

for (const mode of ['pen','stamp','select']) {
  $('#'+mode).onclick=()=>{
    cancelGesture();
    placeNext=false;
    if(mode!=='select')picked=null;
    layersOpen=pan=false;
    settings.mode=mode;
    updateTools();
  };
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
// The displayed bitmap is also the PNG source. The frame and the controls are DOM only.
function render(action, ctx = canvas.getContext('2d')) {
  if (action.kind === 'image') {
    const [w,h] = formats[action.format];
    ctx.drawImage(action.bitmap, Math.floor((w-action.width)/2), Math.floor((h-action.height)/2), action.width, action.height);
    return;
  }
  if (action.kind === 'stamp') {
    const {x, y, size, stamp} = action;
    ctx.drawImage(stamp, x - size / 2, y - size / 2, size, size);
    return;
  }
  drawBrush(ctx,[action]);
}
function replay(items,target,layer=false){
  for(let i=0;i<items.length;){
    const item=items[i++];
    target.save();
    if(layer||item.transform){
      const t=coordinates(item);
      target.translate(t.x,t.y);
      target.scale(t.flipX?-t.s:t.s,t.flipY?-t.s:t.s);
    }
    if(item.kind==='pen'){
      const strokes=[item];
      while(i<items.length && items[i].batch===item.batch)strokes.push(items[i++]);
      drawBrush(target,strokes);
    } else render(item,target);
    target.restore();
  }
}

// LINE keeps small immutable snapshots. Unchanged layers and bitmap sources are shared.
function renderLayer(layer, transient, target = ctx) {
  const items=transient?[...layer.items,{...transient,format:sheet.format}]:layer.items;
  replay(items,target,true);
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

function record(changes) {
  sheet = {...sheet, ...changes};
  timeline.length = index + 1;
  timeline.push(sheet);
  if (timeline.length > 100) timeline.shift();
  index = timeline.length - 1;
  restore();
}

function changeLayer(layer) {
  record({layers:sheet.layers.map(l => l.id === layer.id ? layer : l)});
}

function addLayer(item = null) {
  batch++;
  if (sheet.layers.length >= 16) return notify('レイヤーは16枚までです。');
  const layer = newLayer();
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

function restore() {
  if (line) {
    sizeCanvas(...formats[sheet.format]);
    composite();
    updateLayers();
  } else {
    sizeCanvas(base.width, base.height);
    ctx.clearRect(0,0,canvas.width,canvas.height);
    drawBase(ctx);
    replay(edits,ctx);
  }
  updateButtons();
  syncSelection();
}
function travel(step) {
  batch++;
  cancelGesture();
  picked=null;
  if (line) {
    if (!timeline[index + step]) return;
    index += step;
    sheet = timeline[index];
  } else {
    const entry=photoHistory[step>0?cursor:cursor-1];
    if(!entry)return;
    const {at,removed,added}=entry;
    if(entry.flip)photoSign[entry.flip]*=-1;
    else if(step>0)edits.splice(at,removed.length,...added);
    else edits.splice(at,added.length,...removed);
    cursor+=step;
  }
  restore();
}
$('#undo').onclick = () => travel(-1);
$('#redo').onclick = () => travel(1);

// Only the view changes when zooming. The bitmap and all strokes stay in file pixels.
const view = {zoom:1, x:0, y:0, width:0, height:0};
const pointers = new Map();
let pinch = null;
let drag = null;
const clamp = (n,lo,hi) => Math.max(lo,Math.min(hi,n));

function layout() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  const scale = Math.min(w / canvas.width, h / canvas.height) * view.zoom;
  const width = canvas.width * scale, height = canvas.height * scale;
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
  const mx = bounds(view.width,w), my = bounds(view.height,h);
  view.x = clamp(view.x,-mx,mx);
  view.y = clamp(view.y,-my,my);
  // CSS-sized frames keep the browser from trying to allocate a 64x canvas.
  photoFrame.style.width = view.width + 'px';
  photoFrame.style.height = view.height + 'px';
  photoFrame.style.left = ((w-view.width)/2 + view.x) + 'px';
  photoFrame.style.top = ((h-view.height)/2 + view.y) + 'px';
  $('#zoom-value').textContent = Math.round(100*view.zoom) + '%';
  $('#zoom-in').disabled = view.zoom >= 64;
  $('#zoom-out').disabled = view.zoom <= 1;
  $('#pan').disabled = view.zoom <= 1;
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
  const folded = editor.classList.toggle('folded');
  $('#fold').setAttribute('aria-expanded',String(!folded));
  $('#fold span').textContent = folded ? 'ツール' : 'たたむ';
  layout();
};
stage.addEventListener('wheel', e => {
  e.preventDefault();
  if (!active) zoomBy(Math.exp(-e.deltaY*.003),local(e));
}, {passive:false});
new ResizeObserver(layout).observe(stage);

function discardStroke() {
  cancelAnimationFrame(frameId);
  frameId = 0;
  if (active) {
    active = null;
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
  if(event.clientX<rect.left || event.clientX>rect.right || event.clientY<rect.top || event.clientY>rect.bottom)return;
  if(layersOpen || settings.mode!=='pen'){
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
for (const surface of [stage, $('#home'), $('header'), $('.view-controls')]) {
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
  if (settings.mode === 'pen') {
    action = {
      kind:'pen', points:[point], color:settings[settings.style],
      style:settings.style, size:settings.penSize === 1 ? 1 : Math.max(1,unit*settings.penSize)
    };
  } else {
    const stamp = settings.stamp?.image;
    if (!stamp) return notify('画像を登録するか、手描きでスタンプを作ってください。');
    if (!stamp.naturalWidth) return notify('スタンプを読み込んでいます。');
    // Keep the decoded image in the action, even if its library entry is removed.
    action = {kind:'stamp', ...point, stamp, size:unit*settings.stampSize};
  }
  if(action.kind==='pen')groupStroke(action,line?currentLayer().items.at(-1):edits.at(-1));
  else batch++;
  let from=edits.length;
  if(!line){
    if(action.kind==='pen')while(from && edits[from-1].batch===action.batch)from--;
    if(from===edits.length){
      const previous=beforeStroke.getContext('2d');
      previous.clearRect(0,0,canvas.width,canvas.height);
      previous.drawImage(canvas,0,0);
    }
  }
  active={id:event.pointerId,action,from};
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
  if (line) return composite(active.action);
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(beforeStroke,0,0);
  replay([...edits.slice(active.from),active.action],ctx);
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
  if (action.kind === 'stamp' && (action.x<0 || action.y<0 || action.x>canvas.width || action.y>canvas.height)) {
    discardStroke();
    return;
  }
  if(action.kind==='stamp'){
    picked={layerId:line?sheet.selected:null,first:line?currentLayer().items.length:edits.length,count:1};
  }
  if (line) {
    const layer = currentLayer();
    active=null;
    action.format=sheet.format;
    changeLayer({...layer,items:[...layer.items,action]});
  } else {
    previewStroke();
    active=null;
    photoEdit(edits.length,[action]);
    updateButtons();
    syncSelection();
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

function assignPhoto(image) {
  const w = image.naturalWidth, h = image.naturalHeight;
  const k = Math.min(1,3072 / Math.max(w,h));
  const width = Math.max(1,Math.round(w*k)), height = Math.max(1,Math.round(h*k));
  base.width = width;
  base.height = height;
  base.getContext('2d').drawImage(image,0,0,width,height);
  beforeStroke.width = width;
  beforeStroke.height = height;
  picked=null;
  photoSign.x=photoSign.y=1;
  photoHistory.length=0;
  edits.length = 0;
  cursor = 0;
  hasPhoto = ready = true;
  restore();
  fit();
}

async function addStickerImage(file) {
  const header = new Uint8Array(await file.slice(0,8).arrayBuffer());
  const isPNG = header.join(',') === '137,80,78,71,13,10,26,10';
  const isJPEG = header[0] === 255 && header[1] === 216 && header[2] === 255;
  if (!isPNG && !isJPEG) {
    notify('JPEGまたはPNG形式の画像を選んでください。');
    return;
  }
  const image = await decode(file);
  // Keep at most one sticker-sized bitmap per imported layer, even for very large images.
  const bitmap = document.createElement('canvas');
  const factor = Math.min(1,370/image.naturalWidth,320/image.naturalHeight);
  bitmap.width = Math.max(1,Math.round(image.naturalWidth*factor));
  bitmap.height = Math.max(1,Math.round(image.naturalHeight*factor));
  const brush = bitmap.getContext('2d');
  brush.imageSmoothingQuality = 'high';
  brush.drawImage(image,0,0,bitmap.width,bitmap.height);
  const w = canvas.width, h = canvas.height;
  let scale = Math.min((w-20)/bitmap.width,(h-20)/bitmap.height);
  // Do not shrink an already padded, submission-sized PNG a second time.
  if (bitmap.width === w && bitmap.height === h) {
    const data = brush.getImageData(0,0,w,h).data;
    let padded = true;
    for (let i=0;i<w*h;i++) {
      if (data[i*4+3] && (i%w<10 || i%w>=w-10 || i<10*w || i>=(h-10)*w)) {
        padded = false;
        break;
      }
    }
    if (padded) scale = 1;
  }
  const width = Math.max(1, Math.round(bitmap.width*scale)), height = Math.max(1, Math.round(bitmap.height*scale));
  picked=null;
  pan=false;
  layersOpen=true;
  updateTools();
  addLayer({kind:'image', type:isPNG ? 'PNG' : 'JPEG', bitmap, width, height, format:sheet.format});
}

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
  if (document.querySelector("#library[open],#maker[open],#stamp-detail[open]") || editor.hidden || $('#replace').open || $('#export').open) return;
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
  $('#file').accept = line ? 'image/png,image/jpeg,.png,.jpg,.jpeg' : 'image/*';
  $('#upload-label').textContent = line ? '画像を追加' : '写真を選ぶ';
  $('#file').setAttribute('aria-label',$('#upload-label').textContent);
  $('#save-label').textContent = line ? 'PNG保存' : '保存する';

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

const dialog = $('#export');
let exportFile;
$('#save').onclick = async () => {
  endSliding();
  finish();
  if (line && !ctx.getImageData(0,0,canvas.width,canvas.height).data.some((v,i)=>i%4===3 && v)) {
    notify('画像を追加するか、表示中のレイヤーに描いてください。');
    return;
  }
  loading = true;
  updateButtons();
  try {
    let blob = await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if (!blob) throw new Error('Empty PNG');
    if (line) blob = await withResolution(blob);
    const name = line ? {sticker:'01',main:'main',tab:'tab'}[sheet.format]+'.png' : 'kumapuri.png';
    exportFile = new File([blob],name,{type:'image/png'});
    $('#result').src = await readURL(blob);
    $('#result').classList.toggle('transparent',line);
    $('#download').href = $('#result').src;
    $('#download').download = name;
    $('#details').textContent = canvas.width+' × '+canvas.height+' px ・ PNG' + (line ? ' ・ '+Math.ceil(blob.size/1024)+' KB' : '');
    const shareable = navigator.share && navigator.canShare?.({files:[exportFile]});
    $('#share').hidden = !shareable;
    $('.guide').textContent = line
      ? '四辺に10pxの透明な余白があります。市松模様は保存されません。'
      : shareable ? '共有メニューから「画像を保存」を選んでください。画像の長押しでも保存できます。'
      : navigator.maxTouchPoints ? '画像を長押しするか、ダウンロードして保存してください。' : '写真とらくがきを1枚のPNG画像で保存できます。';
    dialog.showModal();
  } catch { notify('保存用の画像を作れませんでした。'); }
  finally { loading = false; updateButtons(); }
};
$('#share').onclick = async () => {
  try { await navigator.share({files:[exportFile]}); }
  catch (error) {
    if (error.name !== 'AbortError') $('.guide').textContent = '画像を長押しするか、ダウンロードして保存してください。';
  }
};
dialog.onclose = () => {
  $('#result').removeAttribute('src');
  $('#download').removeAttribute('href');
  exportFile = null;
};
