const {app,BrowserWindow}=require('electron');
const port=Number(process.argv.find(x=>x.startsWith('--studio-port='))?.split('=')[1]);
if(!Number.isInteger(port)||port<1||port>65535)throw Error('Run npm run desktop');
let win;
app.whenReady().then(async()=>{
 win=new BrowserWindow({width:1440,height:920,autoHideMenuBar:true,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.webContents.on('will-navigate',e=>e.preventDefault());
 await win.loadURL(`http://127.0.0.1:${port}/`);
}).catch(err=>{console.error(err);app.exit(1)});
app.on('window-all-closed',()=>app.quit());
