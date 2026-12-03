// Pure processing module: no DOM, network or patient data. Reusable in SaaS.
export const W=80,H=62,N=W*H,OW=960,OH=744,S=12;
export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const palettes={classic:[[16,14,52],[88,48,156],[204,50,108],[253,140,39],[255,245,174]],iron:[[15,12,42],[77,34,128],[172,38,112],[239,92,47],[255,176,48],[255,250,188]],inferno:[[0,0,4],[40,11,84],[101,21,110],[159,42,99],[212,72,66],[245,125,21],[250,193,39],[252,255,164]],gray:[[0,0,0],[255,255,255]],rainbow:[[0,0,100],[0,80,255],[0,220,255],[0,220,80],[255,240,0],[255,40,0],[120,0,0]]};
export function normalize(d){let g=d.grid;if(Array.isArray(g)&&Array.isArray(g[0])){if(g.length!==H||!g.every(r=>Array.isArray(r)&&r.length===W))throw Error('Dimensões incompatíveis');g=g.flat()}if(!Array.isArray(g)||g.length!==N||!g.every(Number.isFinite))throw Error('Quadro inválido: esperados 4.960 valores');let min=Infinity,max=-Infinity,sum=0,hot=0;for(let i=0;i<N;i++){let v=g[i];if(v<min)min=v;if(v>max){max=v;hot=i}sum+=v}return {grid:Float32Array.from(g),min,max,avg:sum/N,x:hot%W,y:Math.floor(hot/W)}}
// Filters operate on native samples only. Never mutate the input frame.
export function denoise(a,mode,strength){
  strength=clamp(strength,0,1);
  if(!strength||mode==='none')return a;
  const b=new Float32Array(N),sorted=Array.from(a).sort((x,y)=>x-y);
  const sigma=Math.max(.25,(sorted[Math.floor(N*.95)]-sorted[Math.floor(N*.05)])*.11),inv=1/(2*sigma*sigma);
  const patch=new Float32Array(9);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const k=y*W+x,c=a[k];let sum=0,ws=0,idx=0;
    for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
      const z=a[clamp(y+j,0,H-1)*W+clamp(x+i,0,W-1)];
      patch[idx++]=z;
      const w=(i===0?2:1)*(j===0?2:1)*(mode==='bilateral'?Math.exp(-((z-c)**2)*inv):1);
      sum+=z*w;ws+=w;
    }
    let f=sum/ws;
    if(mode==='median'||mode==='hybrid'){
      patch.sort();const med=patch[4];
      if(mode==='median')f=med;
      else{
        // Remove only isolated impulses: require a locally consistent majority.
        const spread=patch[6]-patch[2];
        const isolated=Math.abs(c-med)>Math.max(.45,2.5*spread);
        f=isolated?med:f;
      }
    }
    b[k]=c+(f-c)*strength;
  }
  return b;
}
export function temporal(prev,a,strength){if(!prev||!strength)return Float32Array.from(a);let b=new Float32Array(N);for(let i=0;i<N;i++){let alpha=strength*Math.exp(-Math.abs(a[i]-prev[i])/1.5);b[i]=alpha*prev[i]+(1-alpha)*a[i]}return b}
const cubic=(a,b,c,d,t)=>b+.5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*(b-c)+d-a)));
// Monotone cubic Hermite interpolation: continuous slopes and no overshoot.
// Harmonic-mean slopes vanish at extrema, avoiding halos and hard clipping.
function slope(a,b){return a*b>0?2*a*b/(a+b):0;}
function monotone(a,b,c,d,t){
  const delta=c-b,m0=slope(b-a,delta),m1=slope(delta,d-c);
  return b+t*(m0+t*(3*delta-2*m0-m1+t*(-2*delta+m0+m1)));
}
function axis(n,size){
  const p=new Int32Array(n),q=new Int32Array(n),r=new Int32Array(n),s=new Int32Array(n),t=new Float64Array(n);
  for(let i=0;i<n;i++){const f=clamp((i+.5)/S-.5,0,size-1),k=Math.floor(f);p[i]=Math.max(0,k-1);q[i]=k;r[i]=Math.min(size-1,k+1);s[i]=Math.min(size-1,k+2);t[i]=f-k;}
  return {p,q,r,s,t};
}
const xs=axis(OW,W),ys=axis(OH,H);
export class ThermalEngine{
  constructor(){this.horiz=new Float32Array(OW*H);this.out=new Float32Array(OW*OH);}
  upscale(a,mode='smooth'){
    if(a.length!==N)throw Error('Dimensões incompatíveis');
    const h=this.horiz,o=this.out;
    if(mode==='raw'){for(let y=0;y<OH;y++)for(let x=0;x<OW;x++)o[y*OW+x]=a[Math.floor(y/S)*W+Math.floor(x/S)];return o;}
    const linear=mode==='linear',smooth=mode==='smooth',adaptive=mode==='adaptive';
    for(let y=0;y<H;y++){
      const k=y*W,offset=y*OW;
      for(let x=0;x<OW;x++){
        const b=a[k+xs.q[x]],c=a[k+xs.r[x]],t=xs.t[x];
        h[offset+x]=linear?b+(c-b)*t:smooth?monotone(a[k+xs.p[x]],b,c,a[k+xs.s[x]],t):cubic(a[k+xs.p[x]],b,c,a[k+xs.s[x]],t);
      }
    }
    for(let y=0;y<OH;y++){
      const q=ys.q[y],r=ys.r[y],t=ys.t[y],po=ys.p[y]*OW,qo=q*OW,ro=r*OW,so=ys.s[y]*OW;
      for(let x=0;x<OW;x++){
        const b=h[qo+x],c=h[ro+x];
        if(linear){o[y*OW+x]=b+(c-b)*t;continue;}
        const i=xs.q[x],j=xs.r[x],u=xs.t[x]; // fractional position, NOT the 4th sample index
        const m=a[q*W+i],n=a[q*W+j],v=a[r*W+i],z=a[r*W+j];
        const lo=Math.min(m,n,v,z),hi=Math.max(m,n,v,z);
        let value=smooth?monotone(h[po+x],b,c,h[so+x],t):cubic(h[po+x],b,c,h[so+x],t);
        value=clamp(value,lo,hi);
        if(adaptive){
          const gx=Math.abs(n-m)+Math.abs(z-v),gy=Math.abs(v-m)+Math.abs(z-n),g=Math.max(gx,gy);
          const w=g/(g+3),bil=(m+(n-m)*u)*(1-t)+(v+(z-v)*u)*t;
          value=value*(1-w)+bil*w;
        }
        o[y*OW+x]=clamp(value,lo,hi);
      }
    }
    return o;
  }
}
export function colorize(values,rgba,lo,hi,palette,contrast){let pal=palettes[palette],lut=new Uint8ClampedArray(3072);for(let j=0;j<1024;j++){let u=clamp((j/1023-.5)*contrast+.5,0,1)*(pal.length-1),i=Math.min(pal.length-2,Math.floor(u)),t=u-i;for(let c=0;c<3;c++)lut[j*3+c]=pal[i][c]+(pal[i+1][c]-pal[i][c])*t}for(let i=0;i<values.length;i++){let k=Math.round(clamp((values[i]-lo)/(hi-lo),0,1)*1023)*3,p=i*4;rgba[p]=lut[k];rgba[p+1]=lut[k+1];rgba[p+2]=lut[k+2];rgba[p+3]=255}return lut}
export function roiStats(a,r){let min=Infinity,max=-Infinity,sum=0,n=0;for(let y=r.y1;y<=r.y2;y++)for(let x=r.x1;x<=r.x2;x++){let v=a[y*W+x];min=Math.min(min,v);max=Math.max(max,v);sum+=v;n++}return {min,max,avg:sum/n,n}}
