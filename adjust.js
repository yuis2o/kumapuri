'use strict';
// Selection is UI-only. An item keeps its original path or bitmap; edits
// compose a uniform scale and translation in the item's original format.
let picked = null;
let placeNext = false;
let sliding = null;

function formatMap(item) {
  if (!item.format) return {x:0,y:0,s:1};
  const [w,h] = formats[item.format];
  const s = Math.min((canvas.width-20)/(w-20),(canvas.height-20)/(h-20));
  return {s, x:(canvas.width-s*w)/2, y:(canvas.height-s*h)/2};
}
function coordinates(item) {
  const base = formatMap(item), m = item.transform;
  if (!m) return base;
  return {s:base.s*m.s, x:base.x+base.s*m.x, y:base.y+base.s*m.y,
    flipX:m.flipX,flipY:m.flipY};
}

function itemBounds(item,t=coordinates(item),includeGlow=false) {
  let x0,y0,x1,y1;
  if (item.kind==='image') {
    const [w,h]=formats[item.format];
    x0=Math.floor((w-item.width)/2);y0=Math.floor((h-item.height)/2);
    x1=x0+item.width;y1=y0+item.height;
  } else if (item.kind==='stamp') {
    const {width,height}=stampDimensions(item);
    x0=item.x-width/2;x1=item.x+width/2;y0=item.y-height/2;y1=item.y+height/2;
  } else {
    const radius=item.size*(includeGlow?2.5:({normal:.5,translucent:.5,outline:.9,glitter:1.2,stitch:.74,neon:1.2,blackneon:1.2}[item.style]||1));
    x0=y0=Infinity;x1=y1=-Infinity;
    for(const p of item.points){
      x0=Math.min(x0,p.x-radius);x1=Math.max(x1,p.x+radius);
      y0=Math.min(y0,p.y-radius);y1=Math.max(y1,p.y+radius);
    }
  }
  if(t.flipX)[x0,x1]=[-x1,-x0];
  if(t.flipY)[y0,y1]=[-y1,-y0];
  return {left:t.x+t.s*x0,top:t.y+t.s*y0,right:t.x+t.s*x1,bottom:t.y+t.s*y1};
}

function targetFor(layer,first,count,whole=false) {
  const source=layer?layer.items:edits;
  if (!count || layer?.visible===false || first+count>source.length) return null;
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  const items=source.slice(first,first+count);
  for(const item of items){
    const b=itemBounds(item);
    left=Math.min(left,b.left);top=Math.min(top,b.top);
    right=Math.max(right,b.right);bottom=Math.max(bottom,b.bottom);
  }
  return {layer,layerId:layer?.id??null,first,count,items,whole,
    x:(left+right)/2,y:(top+bottom)/2,w:right-left,h:bottom-top};
}
function currentTarget(){
  if(layersOpen){
    const layer=currentLayer();
    return targetFor(layer,0,layer.items.length,true);
  }
  if(!picked || picked.photo || settings.mode==='pen')return null;
  const layer=line?sheet.layers.find(l=>l.id===picked.layerId):null;
  if(line&&!layer)return null;
  return targetFor(layer,picked.first,picked.count);
}

// One run of joined pen strokes behaves as one drawing when selected.
function objects(stampsOnly=false){
  const all=[];
  for(const layer of line?sheet.layers:[null]){
    if(layer?.visible===false)continue;
    const items=layer?layer.items:edits;
    for(let i=0;i<items.length;){
      const start=i,item=items[i++];
      if(item.kind==='pen')while(i<items.length&&items[i].batch===item.batch)i++;
      if(!stampsOnly||item.kind==='stamp')all.push(targetFor(layer,start,i-start));
    }
  }
  return all.reverse();
}
function chooseObject(target){
  picked=target?{layerId:target.layerId,first:target.first,count:target.count}:null;
  if(target && line && sheet.selected!==target.layerId){
    sheet={...sheet,selected:target.layerId};
    timeline[index]=sheet;
  }
  pan=false;
  syncSelection(false);
}

function inBox(box,p,pad=0){
  return Math.abs(box.x-p.x)<=box.w/2+pad && Math.abs(box.y-p.y)<=box.h/2+pad;
}
function pickAt(event,point){
  let target=currentTarget();
  if(layersOpen){
    if(target)beginAdjustment(event,target,false);
    else notify('絵や画像のあるレイヤーを表示して選んでください。');
    return true;
  }
  if(settings.mode==='stamp'&&placeNext){
    placeNext=false;
    return false;
  }
  const slop=6*canvas.width/canvas.getBoundingClientRect().width;
  if(!target||!inBox(target,point,slop)){
    const candidates=objects(settings.mode==='stamp');
    target=candidates.find(t=>inBox(t,point))||candidates.find(t=>inBox(t,point,slop));
  }
  chooseObject(target);
  if(target)beginAdjustment(event,target,false);
  return !!target||settings.mode==='select';
}
function scaleInfo(t){
  if(!t.whole&&t.items[0].kind==='stamp'){
    const value=Math.max(t.w,t.h)*360/Math.min(canvas.width,canvas.height);
    return {value,min:Math.min(8,Math.floor(value)||1),max:Math.max(360,Math.ceil(value)),percent:false};
  }
  const value=100*(t.whole?t.layer.factor:(t.items[0].transform?.s||1));
  return {value,min:Math.min(5,Math.floor(value)||1),max:Math.max(400,Math.ceil(value)),percent:true};
}
function showValue(slider,percent){
  const output=slider.id==='size'?$('#value'):$('#layer-value');
  output.value=slider.disabled?'—':slider.value+(percent?'%':'');
  slider.style.setProperty('--pos',100*(slider.value-slider.min)/(slider.max-slider.min)+'%');
}

function drawSelection(t=currentTarget()){
  const frame=$('#selection');
  frame.hidden=!t||!ready||pan||editor.hidden;
  if(frame.hidden)return;
  const c=canvas.getBoundingClientRect(),s=stage.getBoundingClientRect();
  const zx=c.width/canvas.width,zy=c.height/canvas.height;
  const w=Math.max(50,t.w*zx+8),h=Math.max(50,t.h*zy+8);
  const left=c.left-s.left+t.x*zx-w/2,top=c.top-s.top+t.y*zy-h/2;
  if(left>s.width||top>s.height||left+w<0||top+h<0){frame.hidden=true;return}
  Object.assign(frame.style,{left:left+'px',top:top+'px',width:w+'px',height:h+'px'});
  const handle=$('#resize-handle');
  const bottom=s.height-(editor.classList.contains('folded')?$('.view-controls').offsetHeight:0);
  const hx=clamp(left+w,19,s.width-19),hy=clamp(top+h,19,bottom-19);
  handle.style.left=(hx-left)+'px';
  handle.style.top=(hy-top)+'px';
}
function updateObjects(rebuild){
  const list=$('#object-list');
  if(rebuild){
    const old=list.scrollLeft;
    list.replaceChildren();
    for(const t of objects()){
      const btn=document.createElement('button');
      const tile=document.createElement('canvas');
      tile.width=tile.height=96;
      const paint=tile.getContext('2d'),k=86/Math.max(t.w,t.h);
      paint.translate(48,48);
      paint.scale(k,k);
      paint.translate(-t.x,-t.y);
      replay(t.items,paint,line);
      btn.dataset.id=t.layerId+'-'+t.first;
      const name=t.items[0].photo?'追加写真':{stamp:'スタンプ',image:'画像',pen:'手描き'}[t.items[0].kind];
      btn.setAttribute('aria-label',name+' '+(list.children.length+1));
      btn.append(tile,name);
      btn.onclick=()=>chooseObject(t);
      list.append(btn);
    }
    if(!line && ready){
      const btn=document.createElement('button');
      btn.dataset.id='photo';
      const tile=document.createElement('canvas');
      tile.width=tile.height=96;
      const paint=tile.getContext('2d'),k=96/Math.max(base.width,base.height);
      paint.translate(48,48);
      paint.scale(k,k);
      paint.translate(-base.width/2,-base.height/2);
      drawBase(paint);
      btn.append(tile,'元写真');
      btn.onclick=()=>{
        picked={photo:true};
        pan=false;
        syncSelection(false);
      };
      list.append(btn);
    }
    list.scrollLeft=old;
  }
  const selectedId=picked?.photo?'photo':picked?.layerId+'-'+picked?.first;
  for(const btn of list.children)pressed(btn,btn.dataset.id===selectedId);
  $('#center-item').disabled=!picked||!!picked.photo;
  $('#done-item').disabled=!picked;
  $('#selection-tip').hidden=!!picked;
  $('#selection-tip').textContent=list.childElementCount?'編集するものをタップ':'絵やスタンプを追加してください';
}
function syncSelection(rebuild=true){
  updateSize();
  drawSelection();
  if(!layersOpen&&settings.mode==='select')updateObjects(rebuild);
  // One set of controls follows the current tool and its active selection.
  const mirror=$('#mirror');
  const host=layersOpen?$('.layer-actions'):settings.mode==='stamp'?$('.size'):$('.select-heading');
  if(mirror.parentElement!==host)host.insertBefore(mirror,host.querySelector('#center-item, #up'));
  mirror.hidden=!(picked?.photo||currentTarget());
}

function flipSelection(axis){
  endSliding();
  if(picked?.photo && !line){
    batch++;
    photoHistory.length=cursor;
    photoHistory.push({flip:axis});
    cursor++;
    photoSign[axis]*=-1;
    restore();
    return;
  }
  const t=currentTarget();
  if(!t)return;
  const a=adjustment(t);
  a.flip=axis;
  commitAdjustment(a);
}

// A gesture is always computed from its starting geometry and committed
// once, so undo reverses the entire drag, pinch, or range change.
function adjustment(t){
  return {kind:'adjust',target:t,x:t.x,y:t.y,ratio:1,info:scaleInfo(t)};
}
function beginAdjustment(event,t,resize){
  if(!t)return;
  batch++;
  const a=adjustment(t);
  a.start=pointAt(event,canvas.getBoundingClientRect());
  a.resize=resize;
  a.distance=Math.max(.01,Math.hypot(a.start.x-t.x,a.start.y-t.y));
  active={id:event.pointerId,action:a};
}
function startObjectPinch(){
  const a=active.action,p=twoFingers();
  const rect=canvas.getBoundingClientRect(),s=stage.getBoundingClientRect();
  a.multi={...p,ratio:a.ratio,x0:a.x,y0:a.y,
    anchor:pointAt({clientX:p.x+s.left+s.width/2,clientY:p.y+s.top+s.height/2},rect)};
}
function place(a,ratio,x,y){
  a.ratio=clamp(ratio,a.info.min/a.info.value,a.info.max/a.info.value);
  const {left,right,top,bottom}=line?{left:-10,right:-10,top:-10,bottom:-10}:photoEdges;
  const keepX=Math.min(a.target.w*a.ratio*.5,canvas.width*.03);
  const keepY=Math.min(a.target.h*a.ratio*.5,canvas.height*.03);
  a.x=clamp(x,-left+keepX-a.target.w*a.ratio/2,canvas.width+right-keepX+a.target.w*a.ratio/2);
  a.y=clamp(y,-top+keepY-a.target.h*a.ratio/2,canvas.height+bottom-keepY+a.target.h*a.ratio/2);
}
function extendAdjustment(a,event){
  const rect=canvas.getBoundingClientRect();
  const p=pointAt(event,rect),t=a.target,m=a.multi;
  if(m){
    const next=twoFingers();
    const k=clamp(next.length/m.length,a.info.min/a.info.value/m.ratio,a.info.max/a.info.value/m.ratio);
    place(a,k*m.ratio,m.anchor.x+k*(m.x0-m.anchor.x)+(next.x-m.x)*canvas.width/rect.width,
      m.anchor.y+k*(m.y0-m.anchor.y)+(next.y-m.y)*canvas.height/rect.height);
  }else if(a.resize){
    const dx=a.start.x-t.x,dy=a.start.y-t.y;
    const k=1+((p.x-a.start.x)*dx+(p.y-a.start.y)*dy)/(a.distance*a.distance);
    place(a,k,t.x,t.y);
  }else{
    const dx=p.x-a.start.x,dy=p.y-a.start.y;
    if(!a.moved&&Math.hypot(dx,dy)*rect.width/canvas.width<2)return;
    a.moved=true;
    place(a,1,t.x+dx,t.y+dy);
  }
}
function adjustedItems(a){
  const t=a.target;
  return t.items.map(item=>{
    const world=coordinates(item),base=formatMap(item);
    const s=world.s*a.ratio/base.s;
    // Reflect around the selection centre, including the spacing inside a layer.
    const horizontal=a.flip==='x',vertical=a.flip==='y';
    const x=(a.x+(world.x-t.x)*(horizontal?-a.ratio:a.ratio)-base.x)/base.s;
    const y=(a.y+(world.y-t.y)*(vertical?-a.ratio:a.ratio)-base.y)/base.s;
    const flipX=!!world.flipX!==horizontal,flipY=!!world.flipY!==vertical;
    return {...item,transform:{x,y,s,flipX,flipY}};
  });
}
function adjustedLayer(a,items){
  const t=a.target,layer=t.layer,next=layer.items.slice();
  next.splice(t.first,t.count,...items);
  return {...layer,items:next,factor:layer.factor*(t.whole?a.ratio:1)};
}
function paintAdjustment(a){
  const t=a.target,items=adjustedItems(a);
  if(line)composite(null,adjustedLayer(a,items));
  else{
    const next=edits.slice();
    next.splice(t.first,t.count,...items);
    ctx.clearRect(0,0,canvas.width,canvas.height);
    drawBase(ctx);
    replay(next,ctx);
    photoEdges.paint(next);
  }
  drawSelection({x:a.x,y:a.y,w:t.w*a.ratio,h:t.h*a.ratio});
  const slider=layersOpen?$('#layer-size'):$('#size');
  slider.value=Math.round(a.ratio*a.info.value);
  showValue(slider,a.info.percent);
}
function commitAdjustment(a){
  const t=a.target;
  if(!a.flip&&Math.abs(t.x-a.x)+Math.abs(t.y-a.y)+Math.abs(1-a.ratio)<1e-7){
    restore();return;
  }
  batch++;
  const items=adjustedItems(a);
  if(line)changeLayer(adjustedLayer(a,items));
  else{
    photoEdit(t.first,items);
    restore();
  }
}
function adjustSize(slider){
  const t=currentTarget();
  if(!t){
    if(!layersOpen&&settings.mode!=='select')settings[settings.mode+'Size']=Number(slider.value);
    updateSize();
    return;
  }
  if(!sliding)sliding=adjustment(t);
  place(sliding,Number(slider.value)/sliding.info.value,t.x,t.y);
  paintAdjustment(sliding);
}
function endSliding(){
  if(!sliding)return;
  const a=sliding;
  sliding=null;
  commitAdjustment(a);
}
function centerItem(){
  const t=currentTarget();
  if(!t)return;
  const a=adjustment(t);
  place(a,1,canvas.width/2,canvas.height/2);
  commitAdjustment(a);
}
function nudgeScale(multiplier){
  const t=currentTarget();
  if(!t)return;
  const a=adjustment(t);
  place(a,multiplier,t.x,t.y);
  commitAdjustment(a);
}
