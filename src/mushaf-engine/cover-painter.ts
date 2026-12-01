/**
 * Cover and lining painter — `donor/03-cover-painter.js`, transplanted verbatim.
 *
 * The only adaptation is the binding block below: the donor read page globals
 * (`pw`, `ph`, `dpr`, `G2`, `gl`, `theme()`, `coverPixels()`, `coverArt`,
 * `coverStamp`). Those are supplied here by the engine host. Not one drawing
 * instruction, colour stop, ornament path or light gradient was altered.
 *
 * The maker's signature keeps the donor's exact call
 *   q.font='700 4.5px "Sakina Cover Title",serif';
 * and `host.css` binds that family to the app's own identity face
 * (`/fonts/thmanyahserifdisplay-Black.woff2` — the same face the home screen
 * paints the word «سَكِينَة» with). No foreign font is fetched.
 */
import type { EngineTheme, PageKey } from './state';
import { COVER_ART, makeCoverStamp } from './cover-resources';

export interface CoverPainterDeps {
  theme: () => EngineTheme;
  coverPixels: (no: PageKey) => [number, number];
}

let deps: CoverPainterDeps = {
  theme: () => ({ dark: false, board: [184, 138, 79], stamp: [222, 171, 101], lining: '#f7f2ea' }),
  coverPixels: () => [1024, 1024],
};
let coverArt: CanvasImageSource = document.createElement('canvas');
let coverStamp: HTMLCanvasElement | null = null;
let coverStampColor = '';

export function bindCoverPainter(next: CoverPainterDeps) {
  deps = next;
}

export function setCoverArtwork(art: CanvasImageSource, stamp: HTMLCanvasElement | null) {
  coverArt = art;
  coverStamp = stamp;
  coverStampColor = theme().stamp.join(',');
}

const theme = () => deps.theme();
const coverPixels = (no: PageKey) => deps.coverPixels(no);

function paintCover(no){
  const [Wt,Ht]=coverPixels(no),c=document.createElement('canvas');c.width=Wt;c.height=Ht;const x=c.getContext('2d'),u=Wt/100,Hu=Ht/u,PI=Math.PI;let seed=(no===-2)?4177:991;const rnd=()=>(seed=(seed*1664525+1013904223)>>>0)/4294967296;
  const rr=(q,X,Y,w,h,r)=>{q.beginPath();q.moveTo(X+r,Y);q.arcTo(X+w,Y,X+w,Y+h,r);q.arcTo(X+w,Y+h,X,Y+h,r);q.arcTo(X,Y+h,X,Y,r);q.arcTo(X,Y,X+w,Y,r);q.closePath()};
  const cut=(q,X,Y,w,h,k)=>{q.beginPath();q.moveTo(X+k,Y);q.lineTo(X+w-k,Y);q.arc(X+w,Y,k,PI,PI/2,true);q.lineTo(X+w,Y+h-k);q.arc(X+w,Y+h,k,PI*1.5,PI,true);q.lineTo(X+k,Y+h);q.arc(X,Y+h,k,0,-PI/2,true);q.lineTo(X,Y+k);q.arc(X,Y,k,PI/2,0,true);q.closePath()};
  // Computed Light tokens sampled from the live home, Quran and books screens.
  const css=getComputedStyle(document.documentElement),token=(k,v)=>css.getPropertyValue(k).trim()||v;
  const C={ink:token('--gold2','#DEAB65'),espresso:token('--gold2','#DEAB65'),deep:'#bf8b4b',gold:'#F7ECD8',bright:'#FFF8EA',goldDeep:'#DCC6A4',paper:'#F7F2EA'};
  if(theme().dark)Object.assign(C,{ink:'#2C2C2E',espresso:'#2C2C2E',deep:'#1C1C1E',gold:'#EEDFC2',bright:'#EEDFC2',goldDeep:'#EEDFC2',paper:theme().lining}); // exact selected-navigation token; cream tooling
  const blend=(a,b,t)=>{const A=a.match(/\w\w/g).map(v=>parseInt(v,16)),B=b.match(/\w\w/g).map(v=>parseInt(v,16));return '#'+A.map((v,i)=>Math.round(v+(B[i]-v)*t).toString(16).padStart(2,'0')).join('')};
  if(no===-2){x.fillStyle=C.paper;x.fillRect(0,0,Wt,Ht);return c} // plain lining: no rules, noise, text or tooling
  /* ---------- 1 · base leather: Sakina brown, hand-dyed mottling, fine pebble grain ---------- */
  let g=x.createLinearGradient(0,0,Wt,Ht);g.addColorStop(0,blend(C.ink,C.espresso,.32));g.addColorStop(.42,C.ink);g.addColorStop(.78,C.ink);g.addColorStop(1,C.deep);x.fillStyle=g;x.fillRect(0,0,Wt,Ht);
  for(let i=0;i<40;i++){const X=rnd()*Wt,Y=rnd()*Ht,R=u*(7+rnd()*18);g=x.createRadialGradient(X,Y,0,X,Y,R);g.addColorStop(0,rnd()<.5?'rgba(253,252,251,.018)':'rgba(43,26,16,.025)');g.addColorStop(1,'rgba(0,0,0,0)');x.fillStyle=g;x.fillRect(X-R,Y-R,2*R,2*R)}
  {const N=Math.max(200,Math.round(64*u)),K=Math.max(8,Math.round(N/(.7*u))),cs=N/K,tc=document.createElement('canvas');tc.width=tc.height=N;
   const t=tc.getContext('2d') as CanvasRenderingContext2D,im=t.createImageData(N,N),P=[],hh=new Float32Array(N*N);
   for(let i=0;i<K*K;i++)P.push([(i%K+.1+rnd()*.8)*cs,((i/K|0)+.1+rnd()*.8)*cs]);
   for(let y=0;y<N;y++)for(let X=0;X<N;X++){let d1=1e9,d2=1e9;const gx=X/cs|0,gy=y/cs|0;
     for(let j=-1;j<2;j++)for(let i=-1;i<2;i++){const p=P[((gy+j+K)%K)*K+(gx+i+K)%K];let dx=Math.abs(p[0]-X),dy=Math.abs(p[1]-y);dx=Math.min(dx,N-dx);dy=Math.min(dy,N-dy);const d=Math.hypot(dx,dy);if(d<d1){d2=d1;d1=d}else if(d<d2)d2=d}
     const e=Math.min(1,(d2-d1)/(cs*.44));hh[y*N+X]=e*e*(3-2*e)}
   for(let y=0;y<N;y++)for(let X=0;X<N;X++){const H=(a,b)=>hh[((y+b+N)%N)*N+(X+a+N)%N],o=(y*N+X)*4,v=Math.max(0,Math.min(255,128+58*(H(-1,-1)-H(1,1))-(1-H(0,0))*26+(rnd()-.5)*7));im.data[o]=im.data[o+1]=im.data[o+2]=v;im.data[o+3]=255}
   t.putImageData(im,0,0);
   x.globalCompositeOperation='overlay';x.globalAlpha=.12;x.fillStyle=x.createPattern(tc,'repeat');x.fillRect(0,0,Wt,Ht);x.globalAlpha=1;x.globalCompositeOperation='source-over';x.fillStyle='#000';tc.width=tc.height=1}
  for(let i=0;i<700;i++){x.fillStyle=rnd()<.5?'rgba(43,26,16,.012)':'rgba(253,252,251,.012)';x.fillRect(rnd()*Wt,rnd()*Ht,1+rnd()*1.4,1)}
  x.setTransform(u,0,0,u,0,0);
  /* ---------- 2 · shared geometry & tools ---------- */
  const X0=4.7,X1=89.9,FW=X1-X0,FY0=5.3,FY1=Hu-5.3,FYH=FY1-FY0;
  const IN=7.2,IX0=X0+IN,IX1=X1-IN,IY0=FY0+IN,IY1=FY1-IN,IW=IX1-IX0;
  const cx=(X0+X1)/2,FYC=Hu/2;
  const GOLD=q=>{const k=q.createLinearGradient(0,0,16,Hu*.94);[[0,C.gold],[.25,blend(C.gold,C.bright,.32)],[.5,C.gold],[.76,blend(C.gold,C.bright,.32)],[1,blend(C.gold,C.goldDeep,.2)]].forEach(([o,s])=>k.addColorStop(o,s));return k};
  const star=(q,X,Y,r,n,k,a=0)=>{q.beginPath();for(let i=0;i<2*n;i++){const w=a-PI/2+i*PI/n,d=i%2?r*k:r;q.lineTo(X+Math.cos(w)*d,Y+Math.sin(w)*d)}q.closePath()};
  const scallop=(q,X,Y,R,n,depth)=>{ /* flower-scalloped disc outline (true arcs) */
    const Rv=R*(1-depth),d=(R*R-Rv*Rv)/(2*(R-Rv*Math.cos(PI/n))),rho=R-d,th=Math.asin(Math.min(1,Rv*Math.sin(PI/n)/rho));
    q.beginPath();for(let i=0;i<n;i++){const a0=i*2*PI/n-PI/2,CX=X+Math.cos(a0)*d,CY=Y+Math.sin(a0)*d;if(i===0)q.moveTo(CX+Math.cos(a0-th)*rho,CY+Math.sin(a0-th)*rho);q.arc(CX,CY,rho,a0-th,a0+th)}q.closePath()};
  const palmette=(q,X,Y,r,rot)=>{q.save();q.translate(X,Y);q.rotate(rot);for(let s=-1;s<2;s++){const a=s*PI/3.2;q.beginPath();q.moveTo(0,0);q.quadraticCurveTo(Math.cos(a-.55)*r*.85,Math.sin(a-.55)*r*.85,Math.cos(a)*r*1.22,Math.sin(a)*r*1.22);q.quadraticCurveTo(Math.cos(a+.55)*r*.85,Math.sin(a+.55)*r*.85,0,0);q.closePath();q.fill()}q.beginPath();q.arc(0,0,r*.3,0,7);q.fill();q.restore()};
  const trefoil=(q,X,Y,r)=>{q.save();q.translate(X,Y);for(let k=0;k<3;k++){const a=-PI/2+k*2*PI/3;q.beginPath();q.moveTo(0,0);q.quadraticCurveTo(Math.cos(a-.62)*r,Math.sin(a-.62)*r,Math.cos(a)*r*1.18,Math.sin(a)*r*1.18);q.quadraticCurveTo(Math.cos(a+.62)*r,Math.sin(a+.62)*r,0,0);q.closePath();q.fill()}q.beginPath();q.arc(0,0,r*.28,0,7);q.fill();q.restore()};
  const scroll=(q,X,Y,r,dir)=>{q.beginPath();let px=X,py=Y;q.moveTo(px,py);for(let a=0;a<2.7;a+=.2){const rr2=r*(1-a/3.6),aa=dir*(a+.6);px=X+Math.cos(aa)*rr2;py=Y+Math.sin(aa)*rr2;q.lineTo(px,py)}q.lineWidth=Math.max(.16,r*.16);q.stroke();q.beginPath();q.arc(px,py,Math.max(.1,r*.12),0,7);q.fill()};
  const cvs=(): [HTMLCanvasElement, CanvasRenderingContext2D] =>{const k=document.createElement('canvas');k.width=Wt;k.height=Ht;const q=k.getContext('2d') as CanvasRenderingContext2D;q.setTransform(u,0,0,u,0,0);return [k,q] as [HTMLCanvasElement, CanvasRenderingContext2D]};
  /* ---------- 3 · hot-foil stamping: pressed recess + lip highlight + brushed gold face ---------- */
  const foil=(draw,grav=.5)=>{const[m,mc]=cvs();mc.fillStyle=mc.strokeStyle='#000';mc.lineJoin=mc.lineCap='round';draw(mc);
    x.save();x.setTransform(1,0,0,1,0,0);
    x.shadowColor='rgba(102,73,35,.28)';x.shadowBlur=u*.065;x.shadowOffsetX=0;x.shadowOffsetY=u*.08;x.drawImage(m,0,0);
    x.shadowColor='rgba(222,171,101,.16)';x.shadowBlur=u*.08;x.shadowOffsetX=0;x.shadowOffsetY=-u*.04;x.drawImage(m,0,0);x.restore();
    const[f,fc]=cvs();fc.setTransform(1,0,0,1,0,0);fc.drawImage(m,0,0);fc.globalCompositeOperation='source-in';fc.setTransform(u,0,0,u,0,0);fc.fillStyle=GOLD(fc);fc.fillRect(0,0,100,Hu);
    fc.globalCompositeOperation='source-atop';fc.setTransform(1,0,0,1,0,0);
    if(grav>0){fc.setTransform(u,0,0,u,0,0);const e=fc.createLinearGradient(0,0,0,Hu);e.addColorStop(0,'rgba(255,244,205,0)');e.addColorStop(1,'rgba(43,24,4,'+grav*.22+')');fc.fillStyle=e;fc.fillRect(0,0,100,Hu)}
    x.save();x.setTransform(1,0,0,1,0,0);x.drawImage(f,0,0);x.restore();m.width=m.height=f.width=f.height=1};
  const band=(q,X,Y,len,thk,horiz)=>{ // one symmetric sequence; same construction on all sides
    q.save();q.translate(X,Y);if(!horiz)q.rotate(PI/2);q.lineCap='round';q.lineWidth=.3;
    q.beginPath();q.moveTo(0,0);q.lineTo(len,0);q.stroke();
    let n=Math.max(3,Math.round(len/6.6));if(n%2===0)n++;const step=len/n;
    for(let i=0;i<n;i++){const j=Math.min(i,n-1-i);q.save();q.translate((i+.5)*step,0);q.scale(i>(n-1)/2?-1:1,1);
      if(j%2===0)palmette(q,0,0,thk*.42,j%4===0?-PI/2:PI/2);
      else{star(q,0,0,thk*.34,8,.6,PI/8);q.fill();q.globalCompositeOperation='destination-out';star(q,0,0,thk*.15,8,.6,PI/8);q.fill();q.globalCompositeOperation='source-over'}
      q.restore();if(i<n-1){q.beginPath();q.arc((i+1)*step,0,thk*.09,0,2*PI);q.fill()}}
    q.restore();
  };
  const spandrel=(q,X,Y,sx,sy)=>{ /* quarter rosette at the inner frame corners */
    q.save();q.translate(X,Y);q.scale(sx,sy);
    [[2.1,.2],[3.2,.22],[4.3,.22],[5.1,.26]].forEach(([r,w])=>{q.lineWidth=w;q.beginPath();q.arc(0,0,r,0,PI/2);q.stroke()});
    for(let k=0;k<5;k++){const a=.18+k*(PI/2-.36)/4;q.save();q.rotate(a);q.beginPath();q.ellipse(3.2,0,.95,.36,0,0,7);q.fill();q.restore()}
    for(let k=0;k<5;k++){const a=.3+k*(PI/2-.6)/4;q.beginPath();q.arc(Math.cos(a)*4.3,Math.sin(a)*4.3,.22,0,7);q.fill()}
    trefoil(q,1.5,1.5,.85);
    q.restore()};
  /* ---------- 4 · frame: rules, arabesque bands, spandrels ---------- */
  foil(q=>{
    q.lineWidth=.62;rr(q,X0,FY0,FW,FYH,2.9);q.stroke();
    q.lineWidth=.22;rr(q,X0+1.15,FY0+1.15,FW-2.3,FYH-2.3,2.4);q.stroke();
    const bh=5.3,BX0=X0+1.85,BY0=FY0+1.85,BX1=X1-1.85,BY1=FY1-1.85;
    q.lineWidth=.26;rr(q,BX0,BY0,BX1-BX0,BY1-BY0,1.7);q.stroke();rr(q,BX0+bh,BY0+bh,BX1-BX0-2*bh,BY1-BY0-2*bh,1.3);q.stroke();
    band(q,BX0+bh,BY0+bh/2,BX1-BX0-2*bh,bh,true);q.save();q.translate(0,BY0+BY1);q.scale(1,-1);band(q,BX0+bh,BY0+bh/2,BX1-BX0-2*bh,bh,true);q.restore();
    band(q,BX0+bh/2,BY0+bh,BY1-BY0-2*bh,bh,false);q.save();q.translate(BX0+BX1,0);q.scale(-1,1);band(q,BX0+bh/2,BY0+bh,BY1-BY0-2*bh,bh,false);q.restore();
    q.lineWidth=.6;rr(q,IX0,IY0,IW,IY1-IY0,1.6);q.stroke();
    [[IX0,IY0,1,1],[IX1,IY0,-1,1],[IX0,IY1,1,-1],[IX1,IY1,-1,-1]].forEach(([Xc,Yc,a,b])=>spandrel(q,Xc,Yc,a,b));
  },0);
  /* ---------- 5 · maker's signature: no capsule; correct complete vocalisation ---------- */
  const pYw=IY1-4.6;
  foil(q=>{q.textAlign='center';q.textBaseline='alphabetic';q.direction='rtl';
    q.font='700 4.5px "Sakina Cover Title",serif';
    const text='سَكِينَة',m=q.measureText(text);
    q.fillText(text,cx-(m.actualBoundingBoxRight-m.actualBoundingBoxLeft)/2,pYw+(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2);
  },0);
  // The only retained raster is the explicitly approved cover logo, not a page.
  // Its exact geometry is used as a cream foil mask; white source paper is removed.
  const stampColor = theme().stamp.join(',');
  if (coverStamp && coverStampColor !== stampColor && typeof HTMLImageElement !== 'undefined' && coverArt instanceof HTMLImageElement) {
    coverStamp = makeCoverStamp(coverArt, theme().stamp);
    coverStampColor = stampColor;
  }
  if(coverStamp){
    const radius=Math.min(21.5,IW*.3),diameter=radius*2,artH=diameter*COVER_ART.h/COVER_ART.w;
    x.save();x.setTransform(u,0,0,u,0,0);x.shadowColor='rgba(96,60,23,.22)';x.shadowBlur=u*.08;x.shadowOffsetY=u*.06;
    x.drawImage(coverStamp,cx-radius,FYC-artH/2,diameter,artH);x.restore();
  }
  /* ---------- 6 · light: rolled edge, satin sheen, vignette, spine hinge ---------- */
  x.setTransform(u,0,0,u,0,0);
  g=x.createLinearGradient(0,0,100,Hu);g.addColorStop(0,'rgba(222,171,101,.12)');g.addColorStop(.4,'rgba(255,216,170,0)');g.addColorStop(.72,'rgba(0,0,0,0)');g.addColorStop(1,'rgba(43,26,16,.12)');x.strokeStyle=g;x.lineWidth=1.1;rr(x,.55,.55,98.9,Hu-1.1,3.1);x.stroke();
  g=x.createLinearGradient(0,0,100,Hu*.8);g.addColorStop(0,'rgba(255,230,195,0)');g.addColorStop(.3,'rgba(253,252,251,.006)');g.addColorStop(.44,'rgba(255,230,195,0)');g.addColorStop(1,'rgba(43,26,16,.04)');x.fillStyle=g;x.fillRect(0,0,100,Hu);
  g=x.createRadialGradient(45,Hu*.46,18,50,Hu*.5,Hu*.8);g.addColorStop(0,'rgba(253,252,251,0)');g.addColorStop(1,'rgba(134,93,49,.025)');x.fillStyle=g;x.fillRect(0,0,100,Hu);
  x.setTransform(1,0,0,1,0,0);g=x.createLinearGradient(Wt-u*9.4,0,Wt,0);g.addColorStop(0,'rgba(0,0,0,0)');g.addColorStop(.3,'rgba(134,93,49,.13)');g.addColorStop(.58,'rgba(255,245,220,.22)');g.addColorStop(1,'rgba(134,93,49,.1)');x.fillStyle=g;x.fillRect(Wt-u*9.4,0,u*9.4,Ht);
  return c;
}

export { paintCover };
