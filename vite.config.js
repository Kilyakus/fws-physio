import {defineConfig} from 'vite';
import {viteSingleFile} from 'vite-plugin-singlefile';
import {fileURLToPath} from 'node:url';

// Every launch uses a NEW port (explicit PORT env wins): a fresh origin
// can never serve the browser a cached copy of previous modules.
const freshPort=(base)=>Number(process.env.PORT)||(base+Math.floor(Math.random()*400));
export default defineConfig(({mode})=>({
  root:fileURLToPath(new URL('./src/web/',import.meta.url)),
  base:'./',
  plugins:mode==='standalone'?[viteSingleFile()]:[],
  server:{host:'0.0.0.0',port:freshPort(5300),strictPort:false,allowedHosts:true,headers:{'Cache-Control':'no-store'}},
  preview:{host:'0.0.0.0',port:freshPort(4300),strictPort:false,allowedHosts:true,headers:{'Cache-Control':'no-store'}},
  resolve:{dedupe:['three','uix-preparatorio','framework-preparatorio','cannon-es']},
  build:{target:'esnext',outDir:fileURLToPath(new URL(mode==='standalone'?'./standalone/':'./dist/',import.meta.url)),emptyOutDir:true},
}));
