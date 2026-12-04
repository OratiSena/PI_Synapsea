import assert from 'node:assert/strict';
import { W,H,N,OW,OH,S,normalize,denoise,temporal,ThermalEngine,colorize,roiStats } from './web/engine.js';
const e=new ThermalEngine();const modes=['raw','linear','cubic','adaptive','smooth'], filters=['none','gaussian','median','bilateral','hybrid'];
const make=f=>Float32Array.from({length:N},(_,i)=>f(i%W,Math.floor(i/W)));
const constant=make(()=>27.5),ramp=make((x,y)=>20+.12*x+.17*y),step=make(x=>x<40?22:35), noisy=make((x,y)=>24+10*Math.exp(-((x-40)**2/200+(y-30)**2/300))+.8*Math.sin(x*7+y*11));
const original=Float32Array.from(noisy),rgba=new Uint8ClampedArray(OW*OH*4);
for(const mode of modes){
 const out=e.upscale(constant,mode);assert.equal(out.length,OW*OH);assert(out.every(v=>v===27.5));
 const edge=e.upscale(step,mode);assert(edge.every(v=>v>=22&&v<=35));
 for(let y=0;y<OH;y+=31){for(let x=1;x<OW;x++){assert(edge[y*OW+x]>=edge[y*OW+x-1]-1e-5,'edge must remain monotonic');}}
 if(mode!=='raw'){
  const data=e.upscale(ramp,mode);let maxErr=0;
  for(let y=24;y<OH-24;y++)for(let x=24;x<OW-24;x++){const ref=20+.12*((x+.5)/S-.5)+.17*((y+.5)/S-.5);maxErr=Math.max(maxErr,Math.abs(data[y*OW+x]-ref));}
  assert(maxErr<1e-4,`ramp error ${mode} ${maxErr}`);console.log(mode,'max interior ramp error',maxErr.toExponential(2));
 }
 for(const filter of filters){const a=denoise(noisy,filter,.4);const z=e.upscale(a,mode);assert(z.every(Number.isFinite));const [lo,hi]=[Math.min(...a),Math.max(...a)];assert(z.every(v=>v>=lo-1e-4&&v<=hi+1e-4));rgba.fill(0);colorize(z,rgba,lo,hi,'iron',1);for(let i=3;i<rgba.length;i+=4)assert.equal(rgba[i],255);}
}
assert.deepEqual(noisy,original);const f=normalize({grid:Array.from(noisy)});assert.equal(f.grid.length,N);assert.equal(roiStats(f.grid,{x1:0,y1:0,x2:79,y2:61}).n,N);assert.deepEqual(temporal(null,noisy,.2),noisy);
// Check new filter attenuates impulse while preserving a constant field and never mutating raw input.
const impulse=make(()=>25);impulse[100]=35;const filtered=denoise(impulse,'hybrid',.4);assert.equal(impulse[100],35);assert(filtered[100]<35);assert.equal(filtered[1000],25);
console.log('PASS: 25 mode/filter combinations; constant, monotonic step, linear ramp, full RGBA, raw immutability, ROI, isolated impulse.');
