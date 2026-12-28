import {build,preview} from 'vite';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
const desktop=process.argv.includes('--desktop');
const port=Number(process.env.PORT || 5300),host=desktop?'127.0.0.1':process.env.HOST||'127.0.0.1';
if(!Number.isInteger(port)||port<1||port>65535)throw Error('PORT must be between 1 and 65535');
if(!existsSync('dist/index.html')||process.argv.includes('--build'))await build();
// Vite binds the first available port. Use the actual address, not the requested one.
const server=await preview({preview:{port,host,open:false,strictPort:false,allowedHosts:['.e2b.app']}});
const actual=server.httpServer.address().port;
server.printUrls();console.log('Studio ready:',actual);
if(desktop){
 try{
  const exe=createRequire(import.meta.url)('electron');
  const child=spawn(exe,['.',`--studio-port=${actual}`],{stdio:'inherit'});
  const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve)});
  process.exitCode=code??1;
 }finally{await server.close()}
}
