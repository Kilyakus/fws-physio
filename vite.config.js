import {defineConfig} from 'vite';
import {viteSingleFile} from 'vite-plugin-singlefile';
import {fileURLToPath} from 'node:url';

export default defineConfig(({mode})=>({
  root:fileURLToPath(new URL('./src/web/',import.meta.url)),
  base:'./',
  plugins:mode==='standalone'?[viteSingleFile()]:[],
  server:{host:'0.0.0.0',port:5177,strictPort:false,allowedHosts:true},
  preview:{host:'0.0.0.0',port:4177,strictPort:false,allowedHosts:true},
  resolve:{dedupe:['three','uix-preparatorio','framework-preparatorio','cannon-es','fws-evolvia']},
  build:{outDir:fileURLToPath(new URL(mode==='standalone'?'./standalone/':'./dist/',import.meta.url)),emptyOutDir:true},
}));
