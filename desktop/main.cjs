const {app, BrowserWindow, ipcMain, dialog, shell, globalShortcut, screen}=require('electron');
const {spawn}=require('node:child_process');
const path=require('node:path');
const fs=require('node:fs');
const {createInterface}=require('node:readline');
const {randomBytes}=require('node:crypto');
const root=path.join(__dirname,'..');
const smoke=process.argv.includes('--persona-smoke');
const noBook=process.argv.includes('--no-book');
const isTesting=smoke||process.argv.includes('--persona-test');
const product='Dot Persona';
app.setName(product);
app.setAppUserModelId('DotPersona.Desktop');
if(isTesting) app.setPath('userData',path.join(root,'runtime','test-electron'));
if(smoke) app.commandLine.appendSwitch('mute-audio');
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.disableHardwareAcceleration();
let main, overlay, service, origin, token, lastOverlay, leaving=false;
const FILES=path.join(root,'static');
const icon=path.join(FILES,'icon.ico');
function bookArgument(argv){
 const pos=argv.indexOf('--book');
 const file=pos<0?'':argv[pos+1];
 return typeof file==='string'&&/^[a-z]:[\\/]/i.test(file)&&/\.(pdf|rar|zip)$/i.test(file)?file:'';
}
let startupBook=noBook?'':bookArgument(process.argv);
function queueBook(file){
 if(noBook||!file||leaving)return;
 if(!service?.stdin?.writable||!origin){startupBook=file;return}
 service.stdin.write(JSON.stringify({books:[file]})+'\n');
}
function child(){
 const installed=path.join(root,'runtime','python','python.exe');
 const py=installed;
 if(!fs.existsSync(py)) throw new Error('В комплекте не найден Python 3.12.');
 const env={...process.env,PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8',PYTHONNOUSERSITE:'1',PYTHONDONTWRITEBYTECODE:'1'};
 for(const k of Object.keys(env))if(k.startsWith('OPENAI_')||['PYTHONPATH','PYTHONHOME','PERSONA_DATA','DP_BOOK'].includes(k))delete env[k];
 if(isTesting)env.PERSONA_DATA=smoke?fs.mkdtempSync(path.join(root,'runtime','desktop-test-')):path.join(root,'runtime','desktop-test-data');
 service=spawn(py,['-u','-X','utf8','server.py',...(isTesting?['--test']:[]),...(noBook?['--no-book']:[])],{cwd:root,env,windowsHide:true,stdio:['pipe','pipe','pipe']});
 service.stderr.on('data',d=>{if(isTesting)process.stderr.write(d)});
 service.on('exit',()=>{if(!leaving)fail('Локальный процесс завершён. Откройте Dot Persona заново.')});
 return new Promise((ok,no)=>{
  service.once('error',no);
  const timeout=setTimeout(()=>no(new Error('Локальный сервер не ответил за минуту.')),60000);
  const rl=createInterface({input:service.stdout});
  rl.on('line',line=>{
   try{
    const msg=JSON.parse(line);
    if(!/^127\.0\.0\.1:\d+$/.test(msg.address)||!msg.token)return;
    clearTimeout(timeout);origin='http://'+msg.address;token=msg.token;ok();
   }catch{}
  });
 });
}
function fail(text){if(leaving)return;leaving=true;if(isTesting)console.error(text);else dialog.showErrorBox(product,text);app.exit(1)}
function send(target,channel,payload){if(target&&!target.isDestroyed())target.webContents.send(channel,payload)}
function locked(win){
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.webContents.on('will-navigate',e=>e.preventDefault());
 win.webContents.on('will-attach-webview',e=>e.preventDefault());
 win.setMenu(null);
}
function options(pip){
 return {show:false,icon,title:product,autoHideMenuBar:true,backgroundColor:pip?'#151922':'#f6f7fa',
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,
     sandbox:true,nodeIntegration:false,webSecurity:true,backgroundThrottling:false,spellcheck:false,
     partition:'persona-temp',devTools:!app.isPackaged}};
}
async function toggle(show){
 if(overlay&&!overlay.isDestroyed()){if(!show){overlay.close();return}if(!smoke)overlay.showInactive();return}
 if(!show)return;
 const area=screen.getDisplayMatching(main.getBounds()).workArea;
 const prefs=lastOverlay?.prefs;
 const w=Math.min(448,area.width-22),h=Math.min(prefs?.compact?293:590,area.height-40);
 overlay=new BrowserWindow({...options(true),frame:false,alwaysOnTop:true,skipTaskbar:true,resizable:true,
    x:area.x+area.width-w-18,y:area.y+22,width:w,height:h,minHeight:262,minWidth:348,maxWidth:950});
 locked(overlay);
 overlay.setOpacity(Math.max(.45,Math.min(1,Number(prefs?.overlayOpacity)||.96)));
 overlay.setAlwaysOnTop(true,'floating');
 overlay.on('closed',()=>{overlay=null;send(main,'action','pip-closed')});
 overlay.on('ready-to-show',()=>{if(overlay&&!smoke)overlay.showInactive()});
 await overlay.loadURL(origin+'/?view=overlay');
}
function command(n){return (e,...args)=>{if(main&&e.sender===main.webContents)return n(...args);throw new Error('Denied')}}
function bind(){
 ipcMain.handle('auth',command(()=>token));
 ipcMain.handle('pick-books',command(async()=>{
   if(noBook||isTesting||!service?.stdin?.writable)return false;
   const chosen=await dialog.showOpenDialog(main,{title:'Книга 1С · один архив или один–два тома PDF',
     properties:['openFile','multiSelections'],filters:[{name:'Книга 1С',extensions:['pdf','rar','zip']}]});
   if(chosen.canceled)return false;
   if(!chosen.filePaths.length||chosen.filePaths.length>2)throw Error('Выберите один архив или два тома PDF.');
   service.stdin.write(JSON.stringify({books:chosen.filePaths})+'\n');
   return true;
 }));
 ipcMain.handle('help',command(async()=>{
   if(isTesting)return;
   const guide=app.isPackaged?path.join(path.dirname(process.execPath),'Как пользоваться.html'):path.join(root,'guide.html');
   if(!fs.existsSync(guide))throw Error('Руководство недоступно.');
   const error=await shell.openPath(guide);
   if(error)throw Error('Не удалось открыть руководство.');
 }));
 ipcMain.handle('visit',command(async url=>{
   let u=new URL(url);
   if(u.origin===origin&&u.pathname==='/capture.html'&&/^#[a-zA-Z0-9_-]+$/.test(u.hash)){
     if(!isTesting)await shell.openExternal(u.href);
   }else if(u.origin==='https://github.com'&&!u.username&&!u.password&&!u.search&&
      /^\/(?:Kelll31\/1C-Roadmap|yakimka\/python_interview_questions)\/blob\/[0-9a-f]{40}\/(?:08_Interview|questions)\.md$/.test(u.pathname)&&
      (!u.hash||/^#L[0-9]{1,6}$/.test(u.hash))){
     if(!isTesting)await shell.openExternal(u.href);
   }else if(u.protocol==='https:'&&!u.port&&/^(?:(?:[a-z0-9-]+\.)*(?:1c\.ru|1c-dn\.com|postgresql\.org|rabbitmq\.com|redis\.io)|(?:docs|peps|www|packaging)\.python\.org|docs\.pytest\.org|datatracker\.ietf\.org|www\.rfc-editor\.org|docs\.djangoproject\.com|fastapi\.tiangolo\.com|learn\.microsoft\.com|docs\.aws\.amazon\.com|developer\.mozilla\.org|kafka\.apache\.org|help\.openai\.com|platform\.openai\.com|developers\.openai\.com)$/.test(u.hostname)&&!u.username&&!u.password){
     if(!isTesting)await shell.openExternal(u.href);
   }else throw Error('Адрес вне списка разрешённых источников.');
 }));
 ipcMain.handle('overlay',command(toggle));
 ipcMain.on('pip-state',(e,m)=>{if(main&&e.sender===main.webContents){lastOverlay=m;send(overlay,'pip-state',m)}});
 ipcMain.on('pip-cmd',(e,cmd,value)=>{
  if(!overlay||overlay.isDestroyed()||e.sender!==overlay.webContents)return;
  if(cmd==='refresh')send(overlay,'pip-state',lastOverlay);
  else if(['alpha','scale'].includes(cmd)&&Number.isFinite(value)){
    if(cmd==='alpha')overlay.setOpacity(Math.max(.45,Math.min(1,value)));
    send(main,'action','appearance/'+(cmd==='alpha'?'overlayOpacity':'overlayScale')+'/'+value);
  }
  else if(['compact','quiet'].includes(cmd)&&typeof value==='boolean'){
    if(cmd==='compact'){
      const area=screen.getDisplayMatching(overlay.getBounds()).workArea;
      const current=overlay.getBounds(),height=value?293:Math.min(590,area.height-40);
      overlay.setBounds({...current,y:Math.max(area.y,Math.min(current.y,area.y+area.height-height)),height});
    }
    send(main,'action','appearance/'+(cmd==='compact'?'compact':'quietOverlay')+'/'+value);
  }
  else if(cmd==='close')overlay.close();
  else if(cmd==='main'){main.show();main.focus()}
  else if(['mute','stop','pause','cut'].includes(cmd))send(main,'action',cmd);
 });
 ipcMain.handle('keys',command((on,live)=>{
   globalShortcut.unregisterAll();
   if(!on||isTesting)return [];
   const missing=[];
   for(const [key,act] of Object.entries({'Control+F7':'listen-off','Control+F8':'listen-on','F9':'cut','Control+F9':'mute'})){
    try{if(!globalShortcut.register(key,()=>send(main,'action',act)))missing.push(key)}catch{missing.push(key)}
   }
   return missing;
 }));
 ipcMain.handle('export',command(async docs=>{
   if(isTesting)return '';
   const pick=await dialog.showOpenDialog(main,{title:'Куда сохранить открытые копии материалов',properties:['openDirectory','createDirectory']});
   if(pick.canceled)return '';
   const dir=path.join(pick.filePaths[0],'Dot Persona '+new Date().toISOString().slice(0,10)+' '+randomBytes(3).toString('hex'));
   fs.mkdirSync(dir);
   for(const [name,value] of Object.entries(docs).slice(0,25)){
     if(!/^[А-Яа-яЁё\w .·-]+\.md$/.test(name)||typeof value!=='string') continue;
     fs.writeFileSync(path.join(dir,name),value,{encoding:'utf8',flag:'wx'});
   }
   await shell.openPath(dir);
   return dir;
 }));
}
async function start(){
 main=new BrowserWindow({...options(false),width:1300,height:875,minWidth:900,minHeight:610,titleBarStyle:'hidden',
        titleBarOverlay:{color:'#f9fafc',symbolColor:'#222939',height:36}});
 locked(main);
 const speakers=(wc,perm)=>!!main&&!main.isDestroyed()&&wc===main.webContents&&perm==='speaker-selection'&&
        !!origin&&main.webContents.getURL()===origin+'/';
 main.webContents.session.setPermissionRequestHandler((wc,perm,cb)=>cb(speakers(wc,perm)));
 main.webContents.session.setPermissionCheckHandler(speakers);
 main.once('ready-to-show',()=>{if(!smoke)main.show()});
 main.on('closed',()=>app.quit());
 await Promise.all([child(),main.loadFile(path.join(FILES,'loading.html'))]);
 if(leaving)return;
 if(startupBook){queueBook(startupBook);startupBook=''}
 bind();
 await main.loadURL(origin+'/');
 if(smoke)await require('./smoke.cjs')(main,()=>overlay,root,app);
}
app.on('before-quit',()=>{leaving=true;globalShortcut.unregisterAll();if(service&&service.stdin.writable)service.stdin.end('q')});
app.on('window-all-closed',()=>app.quit());
if(!app.requestSingleInstanceLock({book:startupBook,noBook})){app.quit()}
else{
 app.on('second-instance',(_event,argv,_cwd,extra)=>{
    if(main&&!main.isDestroyed()){main.restore();main.show();main.focus()}
    const file=bookArgument(['--book',extra?.book])||bookArgument(argv);
    if((!noBook&&(extra?.noBook||argv.includes('--no-book')))||(noBook&&file)){
       if(!isTesting)dialog.showMessageBox({type:'info',title:product,
         message:'Dot Persona уже запущена. Чтобы сменить режим книги, завершите разговор, закройте приложение и повторите запуск.'});
       return;
    }
    queueBook(file);
 });
 app.whenReady().then(start).catch(e=>fail(String(e.message)));
}
