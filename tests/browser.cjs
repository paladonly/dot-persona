const path=require('node:path');
const fs=require('node:fs');
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const nap=ms=>new Promise(r=>setTimeout(r,ms));
const fake=process.argv.includes('--synthetic');
const draft=process.argv.includes('--draft');
const tmp=path.resolve('runtime/screens');
fs.mkdirSync(tmp,{recursive:true});
const {base,token}=JSON.parse(fs.readFileSync(0,'utf-8'));
const headers={Origin:base,'X-Persona':token,'Content-Type':'application/json'};
const request=async (op,m={})=>{
 const resp=await fetch(base+'/api',{method:'POST',headers,body:JSON.stringify({op,...m})});
 assert.equal(resp.status,200,op);
 return op==='voice'?Buffer.from(await resp.arrayBuffer()):resp.json();
};
const start=async()=>{
 const {profiles}=await request('list');
 const meeting=await request('begin',{mode:'local',id:profiles.find(p=>p.name==='Пример · 1С').id,consent:true});
 const source='DotPersona Synthetic Conference 5H92';
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
   ignoreDefaultArgs:['--mute-audio'],args:['--disable-background-networking','--autoplay-policy=no-user-gesture-required','--auto-select-tab-capture-source-by-title='+source,'--enable-usermedia-screen-capturing','--disable-audio-output']});
 try{
   const ctx=await browser.newContext({viewport:{width:950,height:720}});
   await ctx.route('**/*',async r=>{
     const url=r.request().url();
     if(!url.startsWith(base+'/'))return r.abort();
     return r.continue();
   });
   const monitor=await ctx.newPage();
   monitor.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,200))});
   monitor.on('pageerror',e=>console.log(e.message));
   monitor.on('websocket',ws=>{console.log('ws connected');ws.on('close',()=>console.log('ws closed'));ws.on('socketerror',()=>console.log('ws error'))});
   await monitor.goto(base+'/call');
   await monitor.evaluate(({base,token,id})=>{
      const ws=window.ws=new WebSocket(base.replace('http:','ws:')+'/ws');
      window.msgs=[];window.metrics=[0,0];window.packetCount=0;
      ws.onopen=()=>ws.send(JSON.stringify({token}));
      ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.type==='level'){window.metrics[m.ch-1]=Math.max(window.metrics[m.ch-1],m.value);window.packetCount++}else window.msgs.push({type:m.type,who:m.who,text:m.text||m.tip?.cue,t:Date.now()})};
      window.send=(op,extra={})=>ws.send(JSON.stringify({op,id,...extra}));
   },{base,token,id:meeting.id});
   await monitor.waitForFunction(()=>window.msgs.length,null,{timeout:3500});
   const bridge=await ctx.newPage();
   bridge.on('pageerror',e=>console.log('failure',e.message));
   await bridge.addInitScript(fake=>{
      // Test microphone is always generated from a local WAV. No physical input is requested.
      async function stream(src){
        const ctx=new AudioContext({sampleRate:48000});await ctx.resume();
        const dest=ctx.createMediaStreamDestination();const b=ctx.createBufferSource();
        b.buffer=await ctx.decodeAudioData(await (await fetch(src)).arrayBuffer());
        b.connect(dest);
        window[src]=()=>b.start();
        return dest.stream;
      }
      navigator.mediaDevices.getUserMedia=async()=>stream('/mine.wav');
      const capture=navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getDisplayMedia=async options=>{
        options.audio.suppressLocalAudioPlayback=true;
        const tab=await capture(options);
        window.tabStream=tab;
        return tab;
      };
      if(fake){
        navigator.mediaDevices.getDisplayMedia=async()=>{
          const s=await stream('/guest.wav');
          const video=document.createElement('canvas').captureStream(1).getVideoTracks()[0];
          video.getSettings=()=>({displaySurface:'browser'});
          s.addTrack(video);return s;
        };
      }
   },fake);
   await bridge.goto(base+'/capture.html#'+meeting.pair);
   await bridge.locator('#start:enabled').waitFor({timeout:8000});
   await bridge.screenshot({path:path.join(tmp,'11-browser.png')});
   await bridge.locator('#start').click();
   await bridge.waitForFunction(()=>document.querySelector('#badge').textContent==='Идёт передача'||document.querySelector('#err').textContent,'',{timeout:14000});
   const err=await bridge.locator('#err').textContent();assert.equal(err,'');
   const start=Date.now();
   if(fake)await bridge.evaluate(()=>window['/guest.wav']());
   else await monitor.evaluate(async()=>{
     const a=document.querySelector('audio');
     const samples=(await new OfflineAudioContext(1,16000,16000).decodeAudioData(await (await fetch('/guest.wav')).arrayBuffer())).getChannelData(0);
     let last=samples.length-1;while(last>0&&Math.abs(samples[last])<.01)last--;
     a.onplaying=()=>{window.voiceEnd=Date.now()+Math.round(last/16)-Math.round(a.currentTime*1000)};
     await a.play();
   });
   await nap(1100);await bridge.evaluate(()=>window['/mine.wav']());await nap(450);
   await bridge.screenshot({path:path.join(tmp,'12-transmitting.png')});
   await monitor.waitForFunction(()=>window.msgs.some(m=>m.type==='tip')&&window.msgs.some(m=>m.who==='me'),null,{timeout:13000}).catch(()=>{});
   if(draft)await monitor.waitForFunction(()=>window.msgs.some(m=>m.type==='token'),null,{timeout:30000});
   const data=await monitor.evaluate(()=>({msgs:window.msgs,metrics:window.metrics,frames:window.packetCount,duration:document.querySelector('audio').duration}));
   console.log(JSON.stringify({kind:fake?'WebAudio test tracks':'getDisplayMedia real tab, synthetic voices',...data}));
   assert(data.metrics[0]>.05&&data.metrics[1]>.05);
   const line=data.msgs.find(m=>m.who==='guest');const me=data.msgs.find(m=>m.who==='me');
   assert.match(line.text,draft?/дважды|платёж|платеж/:/хранилищ/i);assert.match(me.text,/идентификатор/i);
   assert.equal(data.msgs.filter(m=>m.type==='tip').length,1);
   const cue=data.msgs.find(m=>m.type===(draft?'token':'tip'));
   if(!draft)assert.match(cue.text,/хранилища/);
   else assert(!data.msgs.find(m=>m.type==='tip').text);
   if(!fake)console.log('Estimated last audible sample (>1%) to backend text event in browser',cue.t-(await monitor.evaluate(()=>window.voiceEnd)),'ms');
   await monitor.evaluate(()=>window.send('pause',{pause:true}));
   await bridge.waitForFunction(()=>document.querySelector('#badge').textContent==='Пауза');
   await nap(250);const stopped=await monitor.evaluate(()=>window.packetCount);
   await nap(500);assert.equal(await monitor.evaluate(()=>window.packetCount),stopped);
   await monitor.evaluate(()=>window.send('pause',{pause:false}));await nap(450);
   assert((await monitor.evaluate(()=>window.packetCount))>stopped);
   await bridge.click('#finish');
   await monitor.waitForFunction(()=>window.msgs.some(m=>m.type==='detached'));
   console.log('OK: independent streams, no response to self, pause, resume, stop');
 }finally{await browser.close()}
};
start().catch(e=>{console.error(e.stack);process.exitCode=1});
