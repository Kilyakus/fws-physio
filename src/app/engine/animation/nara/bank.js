// Lossless byte-plane and temporal XOR coding. Mirrored takes reference
// the preceding take with swapped left/right channels, including contacts.
import meta from './data/motion.json' with {type:'json'};
import {width} from './src/motion/format.js';
const url=new URL('./data/motion.bin',import.meta.url);
async function read(){
 if(url.protocol==='file:'&&typeof process!=='undefined'&&process.versions?.node){
  const mod='node:fs/promises';return new Blob([await (await import(/* @vite-ignore */ mod)).readFile(url)]).stream();
 }
 const res=await fetch(url);if(!res.ok)throw Error('Nara Motion: '+res.status);return res.body;
}
async function decode(){
 const stream=(await read()).pipeThrough(new DecompressionStream('gzip'));
 const bytes=new Uint8Array(await new Response(stream).arrayBuffer());
 const {count,ranges}=meta,stride=width*4;
 if(bytes.length!==count*stride)throw Error('Invalid Nara bank');
 const raw=new Uint8Array(bytes.length),bits=new Uint32Array(raw.buffer);
 for(let c=0;c<stride;c++)for(let i=0;i<count;i++)raw[i*stride+c]=bytes[c*count+i];
 for(const [name,start,end] of ranges){
  const mirror=name.endsWith(' mirrored');
  for(let i=start+(mirror?0:1);i<end;i++)for(let j=0;j<width;j++){
   const index=mirror?(j<20?j:j<48?j+28:j<76?j-28:j<82?j:j^1):j;
   bits[i*width+j]^=bits[(i-(mirror?end-start:1))*width+index];
  }
 }
 return [new Float32Array(raw.buffer),ranges];
}
export const bank=await decode();
