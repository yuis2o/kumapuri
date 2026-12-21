'use strict';

// One call paints a group of strokes. Each pass covers the entire group,
// so later strokes cannot leave an outline across an earlier stroke's core.
function drawBrush(ctx, strokes, large = false) {
  if (!strokes.length) return;
  const first = strokes[0];
  const style = first.style || (first.outline ? 'outline' : 'normal');
  const {color} = first;
  const groups = new Map();

  // Smooth each finger path through adjacent midpoints. Glitter placement
  // samples this same curve independently of touch event rate.
  function trace(path, points, step, visit) {
    let a = points[0], toNext = step;
    path.moveTo(a.x, a.y);
    if (visit) visit(a.x, a.y, 0, 1);
    function sample(x, y) {
      const dx = x-a.x, dy = y-a.y, length = Math.hypot(dx,dy);
      for (; toNext <= length; toNext += step) {
        visit(a.x+dx*toNext/length, a.y+dy*toNext/length, -dy/length, dx/length);
      }
      toNext -= length;
      a = {x,y};
    }
    for (let i=1; i<points.length-1; i++) {
      const p = points[i], q = points[i+1];
      const x = (p.x+q.x)/2, y = (p.y+q.y)/2;
      path.quadraticCurveTo(p.x,p.y,x,y);
      if (visit) {
        const start = a;
        const n = Math.ceil((Math.hypot(p.x-a.x,p.y-a.y) + Math.hypot(x-p.x,y-p.y)) / (step*2));
        for (let j=1; j<=n; j++) {
          const t = j/n, u = 1-t;
          sample(u*u*start.x + 2*t*u*p.x + t*t*x, u*u*start.y + 2*t*u*p.y + t*t*y);
        }
      }
    }
    const end = points[points.length-1];
    if (points.length > 1) {
      path.lineTo(end.x,end.y);
      if (visit) sample(end.x,end.y);
    }
  }

  function mix(target, amount) {
    const from = parseInt(color.slice(1),16);
    const rgb = [16,8,0].map(shift => Math.round(((from >> shift) & 255)*(1-amount) + ((target >> shift) & 255)*amount));
    return 'rgb(' + rgb.join(',') + ')';
  }
  const light = amount => mix(0xffffff,amount);
  const dark = amount => mix(0x320b35,amount);
  const flecks = [];
  const shines = new Path2D();
  function star(x,y,r) {
    const s = r*.16;
    shines.moveTo(x,y-r);
    shines.quadraticCurveTo(x+s,y-s,x+r*.8,y);
    shines.quadraticCurveTo(x+s,y+s,x,y+r);
    shines.quadraticCurveTo(x-s,y+s,x-r*.8,y);
    shines.quadraticCurveTo(x-s,y-s,x,y-r);
    shines.closePath();
  }

  for (const {points, size} of strokes) {
    if (!points.length) continue;
    if (!groups.has(size)) groups.set(size,{path:new Path2D(), dots:[]});
    const group = groups.get(size);
    if (points.length === 1 || points.every(p=>p.x===points[0].x && p.y===points[0].y)) {
      const {x,y}=points[0];
      if (style === 'translucent') {
        // Keep taps in the same stroke operation so a dot on a line stays 50%.
        group.path.moveTo(x-.001,y);
        group.path.lineTo(x+.001,y);
        continue;
      }
      group.dots.push(points[0]);
    }
    if (style === 'glitter') {
      // Seed sparkle placement from the first point to keep undo and PNG identical.
      let seed = (points[0].x*137 + points[0].y*103) | 0;
      const rand = () => ((seed = Math.imul(1664525,seed)+1013904223 >>> 0) / 4294967296);
      let countdown = 1;
      trace(group.path,points,Math.max(1.5,size*.26),(x,y,nx,ny)=>{
        const d = (rand()-.5)*size*1.25, radius = size*(.055+rand()*.105);
        const key = Math.floor(rand()*4);
        const path = flecks[key] || (flecks[key] = new Path2D());
        const u = x + d*nx, v = y + d*ny;
        path.moveTo(u+radius,v);
        path.arc(u,v,radius,0,Math.PI*2);
        if (--countdown === 0) {
          const offset = d*1.3;
          star(x+nx*offset,y+ny*offset,size*(.5+rand()*.45));
          countdown = 7+Math.floor(rand()*7);
        }
      });
    } else if (style === 'puffy' && points.length > 1) {
      // Give sharp turns and retraced curves a solid core independently of
      // the canvas stroker. The disks follow the same smoothed finger path.
      const core=group.core ||= new Path2D();
      const r=size*.85;
      trace(group.path,points,Math.max(1,size*.75),(x,y)=>{
        core.moveTo(x+r,y);
        core.arc(x,y,r,0,Math.PI*2);
      });
    } else trace(group.path,points);
  }

  ctx.save();
  ctx.lineCap = style === 'pixel' ? 'square' : 'round';
  ctx.lineJoin = 'round';
  function pass(width, ink, opacity=1, dx=0, dy=0, dashed=false) {
    ctx.save();
    ctx.globalAlpha *= opacity;
    ctx.strokeStyle = ctx.fillStyle = ink;
    for (const [size,{path,dots}] of groups) {
      ctx.save();
      ctx.translate(dx*size,dy*size);
      ctx.lineWidth = width*size;
      if (dashed) ctx.setLineDash([size*.96,size*.85]);
      ctx.stroke(path);
      if (dots.length) {
        const caps = new Path2D();
        for (const {x,y} of dots) {
          const r = ctx.lineWidth/2;
          if (style === 'pixel') caps.rect(x-r,y-r,2*r,2*r);
          else {
            caps.moveTo(x+r,y);
            caps.arc(x,y,r,0,Math.PI*2);
          }
        }
        ctx.fill(caps);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  switch (style) {
    case 'outline':
      pass(1.8,color);
      pass(1,'#fff');
      break;
    case 'neon':
    case 'blackneon': {
      // Concentric translucent bands avoid an expensive full-canvas blur.
      const black = style === 'blackneon';
      for (const [w,a] of [[4.8,.045],[4,.07],[3.35,.12],[2.75,.2],[2.24,.33],[1.85,.55]]) pass(w,color,a);
      pass(1.56,color);
      pass(1.22,light(.38));
      pass(.99,light(.8));
      pass(black ? .58 : .78,black ? '#170e22' : '#fff');
      break;
    }
    case 'pixel':
      // Square line caps rotate with the tip; the centreline follows the pen.
      pass(1.96,'#fff');
      pass(1.58,dark(.62));
      pass(1.18,light(.72));
      pass(1.02,color,1,.05,.05);
      break;
    case 'puffy':
      drawJelly(ctx,groups,strokes,color,large);
      break;
    case 'translucent':
      // Canvas composites all the subpaths of a single stroke just once.
      if (groups.size <= 1) pass(1,color,.5);
      else translucentGroup(ctx,groups,color,strokes);
      break;
    case 'glitter':
      pass(1.72,'#fff');
      pass(1.49,dark(.22));
      pass(1.33,color);
      pass(.94,light(.22));
      flecks.forEach((path,i)=>{
        ctx.fillStyle = ['#fff9b0','#ddfaff','#fff',dark(.25)][i];
        ctx.fill(path);
      });
      ctx.fillStyle = '#fff';
      ctx.fill(shines);
      break;
    case 'stitch':
      pass(1.48,dark(.35));
      pass(1.31,color);
      pass(.36,dark(.27),.7,.03,.07,true);
      pass(.28,'#fff',1,0,0,true);
      break;
    default: pass(1,color);
  }
  ctx.restore();
}

// A joined stroke can change thickness. Union the different-width paths in
// their own small buffer before applying opacity, retaining the layer clip.
function translucentGroup(ctx,groups,color,strokes) {
  const t=ctx.getTransform();
  let left=ctx.canvas.width, top=ctx.canvas.height, right=0, bottom=0;
  for(const {points,size} of strokes) {
    const rx=Math.abs(t.a)*size/2,ry=Math.abs(t.d)*size/2;
    for(const {x,y} of points) {
      const sx=t.a*x+t.e,sy=t.d*y+t.f;
      left=Math.min(left,sx-rx);
      top=Math.min(top,sy-ry);
      right=Math.max(right,sx+rx);
      bottom=Math.max(bottom,sy+ry);
    }
  }
  left=Math.max(0,Math.floor(left)-1);
  top=Math.max(0,Math.floor(top)-1);
  const w=Math.min(ctx.canvas.width,Math.ceil(right)+1)-left;
  const h=Math.min(ctx.canvas.height,Math.ceil(bottom)+1)-top;
  if(w<=0||h<=0)return;
  const tile=document.createElement('canvas');
  tile.width=w;tile.height=h;
  const paint=tile.getContext('2d');
  paint.setTransform(t.a,t.b,t.c,t.d,t.e-left,t.f-top);
  paint.lineCap=paint.lineJoin='round';
  paint.strokeStyle=color;
  for(const [size,{path}] of groups) {
    paint.lineWidth=size;
    paint.stroke(path);
  }
  ctx.resetTransform();
  ctx.globalAlpha*=.5;
  ctx.drawImage(tile,left,top);
  tile.width=tile.height=0;
}

// Shade the union, not each centreline. This keeps a scribble that fills a
// heart as one convex jelly surface, including across changes in pen width.
const jellyTiles=new Map();
let jellyPixels=0;
function drawJelly(ctx,groups,strokes,color,large){
  const last=strokes[strokes.length-1];
  const fixed=last.end!==undefined;
  const transform=ctx.getTransform();
  const cacheKey=[transform.a,transform.d,transform.e,transform.f,ctx.canvas.width,ctx.canvas.height].join();
  function paint(tile){
    // A long, fine stroke can be narrower than one downsampled mask pixel.
    // Keep its centre at document resolution during both preview and replay.
    for(const [size,group] of groups){
      if(size*tile.factor>=1.5)continue;
      ctx.save();
      ctx.globalAlpha*=.95;
      ctx.strokeStyle=ctx.fillStyle=color;
      paintJellyPath(ctx,size,group);
      ctx.restore();
    }
    ctx.imageSmoothingEnabled=true;
    if(large)ctx.imageSmoothingQuality='high';
    ctx.drawImage(tile.image,tile.x,tile.y,tile.w,tile.h);
  }
  const cached=fixed&&!large&&jellyTiles.get(last);
  if(cached&&cached.cacheKey===cacheKey)return paint(cached);
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity,tip=0;
  for(const {points,size} of strokes){
    tip=Math.max(tip,size);
    for(const p of points){
      x0=Math.min(x0,p.x-size); y0=Math.min(y0,p.y-size);
      x1=Math.max(x1,p.x+size); y1=Math.max(y1,p.y+size);
    }
  }
  // Bound all temporary images by the visible document, with room around
  // clipped paths to avoid manufacturing a highlight along the crop.
  const {a,d,e,f}=transform;
  const left=-e/a,right=(ctx.canvas.width-e)/a;
  const top=-f/d,bottom=(ctx.canvas.height-f)/d;
  const x=Math.floor(Math.max(Math.min(left,right)-tip,x0-3));
  const y=Math.floor(Math.max(Math.min(top,bottom)-tip,y0-3));
  const w=Math.ceil(Math.min(Math.max(left,right)+tip,x1+3))-x;
  const h=Math.ceil(Math.min(Math.max(top,bottom)+tip,y1+3))-y;
  if(w<=0||h<=0)return;
  // Resolve highlights at the output scale where possible, bounding the
  // distance/blur buffers on mobile. Never evict the editor's cached tile.
  const budget=large?2000000:fixed?720000:90000;
  const detail=Math.max(1,Math.min(fixed?2.6:1.65,18/tip),large?Math.abs(a):0);
  const factor=Math.min(detail,Math.sqrt(budget/(w*h)),(large?4096:3072)/Math.max(w,h));
  const image=document.createElement('canvas');
  const width=image.width=Math.max(3,Math.ceil(w*factor));
  const height=image.height=Math.max(3,Math.ceil(h*factor));
  const c=image.getContext('2d',{willReadFrequently:true});
  c.scale(width/w,height/h);
  c.translate(-x,-y);
  c.lineCap=c.lineJoin='round';
  for(const [size,group] of groups)paintJellyPath(c,size,group);
  c.resetTransform();
  const mask=c.getImageData(0,0,width,height);
  sealPinholes(mask,Math.min(12,Math.floor(Math.min(...groups.keys())*factor*.3)));
  jellyShade(mask,color,tip*factor);
  c.putImageData(mask,0,0);
  const tile={image,x,y,w,h,factor,cacheKey};
  paint(tile);
  // Reuse finished groups when replaying a layer; bound memory on iPhones.
  if(fixed&&!large){
    if(cached){
      jellyPixels-=cached.image.width*cached.image.height;
      jellyTiles.delete(last);
    }
    jellyTiles.set(last,tile);
    jellyPixels+=width*height;
    while(jellyPixels>2200000){
      const [key,old]=jellyTiles.entries().next().value;
      jellyPixels-=old.image.width*old.image.height;
      jellyTiles.delete(key);
      old.image.width=old.image.height=0;
    }
  }else image.width=image.height=0;
}

function paintJellyPath(ctx,size,{path,core,dots}){
  ctx.lineWidth=2*size;
  ctx.stroke(path);
  if(core)ctx.fill(core);
  for(const p of dots){
    ctx.beginPath();ctx.arc(p.x,p.y,size,0,Math.PI*2);ctx.fill();
  }
}

// Repair only small, completely enclosed islands before calculating depth.
// Keep the middle of open hearts, letters and all outside pixels transparent.
function sealPinholes({data,width:w,height:h},limit){
  if(!limit)return;
  const queue=new Int32Array(w*h);
  const visited=new Uint8Array(w*h);
  function visit(i){
    if(!visited[i] && data[4*i+3]<160){
      visited[i]=1;
      queue[end++]=i;
    }
  }
  let end;
  for(let i=0;i<w*h;i++){
    if(visited[i]||data[i*4+3]>=160)continue;
    end=0;
    visit(i);
    let left=w,top=h,right=0,bottom=0;
    for(let k=0;k<end;k++){
      const p=queue[k],x=p%w,y=(p/w)|0;
      left=Math.min(left,x);right=Math.max(right,x);
      top=Math.min(top,y);bottom=Math.max(bottom,y);
      if(x)visit(p-1);
      if(x+1<w)visit(p+1);
      if(y)visit(p-w);
      if(y+1<h)visit(p+w);
    }
    if(!left||!top||right===w-1||bottom===h-1)continue;
    if(right-left<limit && bottom-top<limit){
      for(let k=0;k<end;k++)data[4*queue[k]+3]=255;
    }
  }
}

// Euclidean distance to the outside of the silhouette. First measure
// horizontal runs, then take the lower envelope of parabolas per column.
function jellyDepth(data,w,h){
  const dist=new Float32Array(w*h);
  for(let y=0;y<h;y++){
    const start=y*w;
    let run=0;
    for(let i=start;i<start+w;i++)dist[i]=run=data[4*i+3]<128?0:run+1;
    run=0;
    for(let i=start+w-1;i>=start;i--){
      run=dist[i]?Math.min(run+1,dist[i]):0;
      dist[i]=run*run;
    }
  }
  const rows=new Int32Array(h),bounds=new Float32Array(h),values=new Float32Array(h);
  let max=0;
  for(let x=0;x<w;x++){
    let k=0;
    rows[0]=0;bounds[0]=-Infinity;values[0]=dist[x];
    for(let y=1;y<h;y++){
      const v=values[y]=dist[y*w+x];
      let crossing;
      for(;;){
        const r=rows[k];
        crossing=(v+y*y-values[r]-r*r)/(2*(y-r));
        if(crossing>bounds[k])break;
        k--;
      }
      rows[++k]=y;
      bounds[k]=crossing;
    }
    for(let y=h-1;y>=0;y--){
      while(bounds[k]>y)k--;
      const r=rows[k],i=y*w+x;
      const v=Math.sqrt(values[r]+(y-r)*(y-r))-.5;
      dist[i]=Math.max(0,v);
      max=Math.max(max,v);
    }
  }
  return {dist,max};
}

// Blur the height field, leaving the original silhouette antialiased.
function jellySmooth(src,out,w,h,r){
  const span=2*r+1;
  for(let y=0;y<h;y++){
    const row=y*w;
    let sum=0;
    for(let i=-r;i<w;i++){
      if(i+r<w)sum+=src[row+i+r];
      if(i-r>0)sum-=src[row+i-r-1];
      if(i>=0)out[i*h+y]=sum/span;
    }
  }
}

// Smooth falloffs are sampled repeatedly for the different glass reflections.
const falloff = Float32Array.from({length:2048},(_,i)=>Math.exp(-((i/512)**2)));
function bell(x){
  const n=Math.abs(x)*512;
  return n<2048?falloff[n|0]:0;
}

function jellyShade({data,width:w,height:h},color,tip){
  const {dist,max}=jellyDepth(data,w,h);
  const radius=Math.max(1,Math.min(max,tip*5));
  const tube=Math.max(0,Math.min(1,2-max/tip));
  const soft=new Float32Array(w*h),buffer=new Float32Array(w*h);
  const r=Math.max(1,Math.round(radius*.11));
  jellySmooth(dist,buffer,w,h,r);
  jellySmooth(buffer,soft,h,w,r);
  jellySmooth(soft,buffer,w,h,r);
  jellySmooth(buffer,soft,h,w,r);

  const rgb=parseInt(color.slice(1),16);
  const red=rgb>>16,green=(rgb>>8)&255,blue=rgb&255;
  const sat=(Math.max(red,green,blue)-Math.min(red,green,blue))/255;
  const clamp=v=>v<=0?0:v>=1?1:v;
  // Give pink inks the deeper rose centre of the reference. Keep lemon
  // and mint clean, and leave enough tonal range for pearls over white.
  const rose=clamp((red-green)/128)*clamp((blue-green)/68)*sat*.26;
  const pearl=clamp((Math.min(red,green,blue)-149)/106)**3;
  const cr=red*(.984-.11*pearl)+(42-red)*rose;
  const cg=green*(.981-.115*pearl)+(29-green)*rose;
  const cb=blue*(.994-.055*pearl)+(218-blue)*rose;
  for(let y=0;y<h;y++){
    for(let x=0;x<w;x++){
      const i=y*w+x,p=4*i;
      if(!data[p+3])continue;
      const dx=soft[x?i-1:i]-soft[x+1<w?i+1:i];
      const dy=soft[y?i-w:i]-soft[y+1<h?i+w:i];
      const length=Math.sqrt(dx*dx+dy*dy);
      const u=clamp(dist[i]/radius);
      const t=clamp((.52*dist[i]+.48*soft[i])/radius);
      const slope=(1-t)/Math.max(.92,length);
      const nx=Math.abs(dx*slope),ny=dy*slope;
      // Softbox reflections on the shoulders, a narrow upper glint and
      // a diffused, tinted reflection refracted through the bottom rim.
      const side=(nx-.80-ny*.34)**2*114+(ny+.223)**2*30;
      const shine=clamp((1.41-side)*2.6)*.91+.16*bell(Math.sqrt(side)*.58);
      const top=bell((ny+.842)*45)*bell((nx-.235)*10)*.91;
      const flash=bell((nx-.744+.14*ny)*19)*bell((ny-.236)*5)*.64;
      const streak=bell((t-.17)*27)*clamp(ny*6)*nx*.34;
      const rim=bell((u-.046)*68)*(.05+.88*nx*nx*nx*nx*nx);
      const arc=bell((u-.31)*19)*bell((ny-.25)*4)*.25;
      const strip=bell((t-.32)*13)*(.13+nx*.46)*clamp(.15-ny)*tube;
      const lightBox=bell((t-.32)*6)*(.81-ny)*tube*(.29+.26*nx);
      const bevel=bell((u-.08)*21);
      const edge=1-clamp(t*1.45);
      const scatter=.084+edge*edge*.32+ny*.105+Math.max(0,ny)*.24-.06*bevel;
      const inner=bell((t-.42)*7)*clamp(ny*3)*.12;
      const refl=clamp(shine+top+flash+rim+streak+strip+arc+lightBox+inner);
      const light=scatter+(1-scatter)*refl;
      const tint=(1-light)*(1-.37*bell(u*46)-.13*bevel-.072*bell((t-.21)*8));
      data[p]=cr*tint+255*light;
      data[p+1]=cg*tint+246*light;
      data[p+2]=cb*tint+255*light;
      data[p+3]*=clamp(.955-.23*edge*edge+.38*refl);
    }
  }
}
