const {contextBridge,ipcRenderer}=require('electron');
function on(channel,fn){const handler=(_e,data)=>fn(data);ipcRenderer.on(channel,handler);return ()=>ipcRenderer.removeListener(channel,handler)}
const bridge=location.search.includes('view=overlay')?{
  command:(name,value)=>ipcRenderer.send('pip-cmd',name,value),
  onState:fn=>on('pip-state',fn)
}:{
  systemAudio:process.platform==='win32',
  pickBooks:()=>ipcRenderer.invoke('pick-books'),
  auth:()=>ipcRenderer.invoke('auth'),visit:url=>ipcRenderer.invoke('visit',url),help:()=>ipcRenderer.invoke('help'),
  keys:(on,live)=>ipcRenderer.invoke('keys',on,live),overlay:on=>ipcRenderer.invoke('overlay',on),
  push:state=>ipcRenderer.send('pip-state',state),onAction:fn=>on('action',fn),
  exportDocs:docs=>ipcRenderer.invoke('export',docs)
};
if(location.protocol==='http:'&&location.hostname==='127.0.0.1')contextBridge.exposeInMainWorld('desktop',bridge);
