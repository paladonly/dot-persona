// Chrome reads only the synthetic QA tab. The mic stream is silent and generated locally.
const {base,token,player}=JSON.parse(require('node:fs').readFileSync(0,'utf-8'));
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
async function run(){
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:true,
   ignoreDefaultArgs:['--mute-audio'],args:['--disable-background-networking','--autoplay-policy=no-user-gesture-required','--auto-select-tab-capture-source-by-title=DP Python QA Tab 27AS','--enable-usermedia-screen-capturing','--disable-audio-output']});
 const external=[],errors=[];
 try{
   const ctx=await browser.newContext({viewport:{width:1300,height:875}});
   await ctx.route('**/*',r=>{
     const url=r.request().url();
     if(!url.startsWith(base+'/')&&url!==new URL(player).href){external.push(new URL(url).hostname);return r.abort()}
     return r.continue();
   });
   const guest=await ctx.newPage();await guest.goto(player);
   assert.equal(await guest.title(),'Dot Persona · Вопросы для Live');
   // Use an ASCII title for Chromium's command-line tab picker on Windows.
   await guest.evaluate(()=>document.title='DP Python QA Tab 27AS');
   const app=await ctx.newPage();
   app.on('pageerror',e=>errors.push(e.message));
   await app.addInitScript(token=>{window.desktop={auth:async()=>token,visit:async url=>window.pair=url,overlay:async()=>{},keys:async()=>[],onAction(){},push:view=>window.pip=view,exportDocs:()=>{}}},token);
   await app.goto(base+'/');
   await app.locator('[data-testid="demo"]:enabled').waitFor();
   await app.getByTestId('profiles').click();
   await app.locator('.profiles button').filter({hasText:'QA · Пульс'}).click();
   await app.locator('.profile').filter({hasText:'QA · Пульс'}).waitFor();
   if(process.env.TEST_DELAY){
      await app.getByTestId('nav-settings').click();
      const delay=app.locator('label.range').filter({hasText:'Пауза до распознавания'}).locator('input');
      await delay.evaluate((el,val)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,val);el.dispatchEvent(new Event('input',{bubbles:true}))},process.env.TEST_DELAY);
      console.log('pause',await delay.inputValue());
      await app.getByTestId('nav-call').click();
   }
   await app.getByTestId('offline').click();await app.getByTestId('connect').click();
   await app.locator('dialog').waitFor();
   assert(await app.getByTestId('start-capture').isDisabled());
   await app.locator('dialog .check input').nth(0).check();
   await app.getByTestId('start-capture').click();
   await app.waitForFunction(()=>window.pair);
   const bridge=await ctx.newPage();
   bridge.on('pageerror',e=>errors.push(e.message));
   await bridge.addInitScript(()=>{
     const capture=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
     navigator.mediaDevices.getDisplayMedia=async options=>{options.audio.suppressLocalAudioPlayback=true;return capture(options)};
     navigator.mediaDevices.getUserMedia=async()=>{const ctx=new AudioContext({sampleRate:48000});await ctx.resume();return ctx.createMediaStreamDestination().stream};
   });
   await bridge.goto(await app.evaluate(()=>window.pair));
   await bridge.locator('#start:enabled').click();
   await app.waitForFunction(()=>window.pip?.stage==='listening',null,{timeout:15000}).catch(async e=>{console.log('stage',await app.evaluate(()=>window.pip?.stage),await bridge.locator('#badge').innerText(),errors);throw e});
   await guest.bringToFront();
   await guest.click('[data-run=A]');
   for(const [id,expected] of [['P1','Мария'],['P2','пул потоков'],['T2','']]){
      await guest.click('[data-id='+id+']');
      await guest.waitForFunction(()=>current.row.playback==='ended');
      const marker=({P1:'отказоустойчив',P2:'медленн',T2:'вычислен'})[id];
      await app.waitForFunction(marker=>window.pip.lines.some(x=>x.who==='guest'&&x.text.toLowerCase().includes(marker)),marker,{timeout:12500}).catch(async e=>{console.log('Transcript',await app.evaluate(()=>window.pip.lines.map(x=>[x.who,x.text.slice(0,200)])));throw e});
      await app.waitForFunction(marker=>{const i=window.pip.lines.findLastIndex(x=>x.who==='guest'&&x.text.toLowerCase().includes(marker));return i>=0&&window.pip.lines.slice(i+1).some(x=>x.who==='assistant'&&x.text.length>=18)},marker,{timeout:18000}).catch(async e=>{console.log('replies',await app.evaluate(()=>window.pip.lines.map(x=>[x.who,x.text.slice(0,200)])));throw e});
      if(id==='T2')await app.waitForFunction(()=>!window.pip.thinking,null,{timeout:30000});
      const view=await app.evaluate(()=>window.pip.lines.map(x=>[x.who,x.text]));
      if(id==='T2')console.log('Guest turns',view.filter(x=>x[0]==='guest'));
      console.log(id,view.slice(-2));
      if(expected){
        assert.ok(view.at(-1)[1].includes(expected));
        assert.equal(view.filter(x=>x[0]==='assistant'&&x[1].includes(expected)).length,1,'Duplicate local profile answer');
      }
      else assert.doesNotMatch(view.at(-1)[1],/Я вынес синхронный ввод-вывод|Инженер Мария/);
      await guest.waitForTimeout(3200);
   }
   await app.getByTestId('stop').click();await bridge.waitForFunction(()=>document.querySelector('#badge').textContent==='Отключено');
   assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
   console.log('OK: release player P1 P2 T2 → captured tab → local ASR → profile memory + new task → stop. No OpenAI calls.');
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e.message.slice(0,480));process.exitCode=1;});
