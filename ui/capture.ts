const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
const pairing=location.hash.substring(1);history.replaceState(null,'',location.pathname)
const socket=new WebSocket('ws://'+location.host+'/join')
const start=$<HTMLButtonElement>('start'),useMic=$<HTMLInputElement>('mic'),device=$<HTMLSelectElement>('device')
let active=false,paused=false,done=false,ctx:AudioContext|undefined
let streams:MediaStream[]=[]
let nodes:AudioNode[]=[]
function clean(){
  for(const s of streams)s.getTracks().forEach(t=>t.stop())
  for(const n of nodes)n.disconnect()
  ctx?.close().catch(()=>{});ctx=undefined
  streams=[];nodes=[]
}
function finish(message='Звук больше не передаётся. Можно закрыть эту вкладку.'){
  if(done)return;done=true;active=false;clean()
  if(socket.readyState===1)socket.send(JSON.stringify({op:'finish'}))
  socket.close()
  $('badge').textContent='Отключено';$('badge').className=''
  $('title').textContent='Захват остановлен';$('info').textContent=message
  for(const id of ['finish','setup','meters','bottom'])$(id).hidden=true
}
function track(stream:MediaStream,ch:number){
 const input=ctx!.createMediaStreamSource(new MediaStream([stream.getAudioTracks()[0]]))
 const work=new AudioWorkletNode(ctx!,'probe')
 const mute=ctx!.createGain();mute.gain.value=0
 input.connect(work).connect(mute).connect(ctx!.destination);nodes.push(input,work,mute)
 work.port.onmessage=({data})=>{
   if(!active||paused||socket.readyState!==1)return
   if(socket.bufferedAmount>300000){finish('Нет связи с приложением. Звук отключён.');return}
   const packet=new Uint8Array(data.pcm.byteLength+1);packet[0]=ch;packet.set(new Uint8Array(data.pcm),1)
   socket.send(packet)
   $<HTMLMeterElement>(ch===1?'guestLevel':'myLevel').value=data.level
 }
}
async function enumerate(){
 const devices=await navigator.mediaDevices.enumerateDevices().catch(()=>[])
 for(const dev of devices.filter(d=>d.kind==='audioinput'&&d.deviceId&&d.deviceId!=='default')){
   device.add(new Option(dev.label||'Микрофон '+device.options.length,dev.deviceId))
 }
}
useMic.onchange=()=>device.hidden=!useMic.checked
socket.onopen=()=>socket.send(JSON.stringify({token:pairing}))
socket.onclose=()=>finish('Приложение отключено или ссылка уже использована. Запустите новое подключение в Dot Persona.')
socket.onmessage=ev=>{
 const m=JSON.parse(ev.data)
 if(m.type==='paired'){
   $('badge').textContent=m.codex?'Codex Live':m.live?'GPT-Live':'Проверка звука'
   $('privacy').textContent=m.live?(m.codex?'Звук вкладки передаётся в OpenAI через Codex по подписке. ':'Звук вкладки идёт в OpenAI API. ')+(m.transcribe?'При включении микрофон отдельно передаётся в OpenAI для расшифровки.':'Микрофон нужен только для индикатора. Ваша речь не заглушает подсказку.')+' Используйте наушники.':'Проверка индикаторов без передачи в OpenAI. Расшифровка и подсказки отключены.'
   useMic.checked=!!m.transcribe;device.hidden=!useMic.checked
   start.disabled=false;enumerate()
 }
 if(m.type==='finish')finish()
 if(m.type==='pause'){
   paused=m.paused
   streams.forEach(s=>s.getAudioTracks().forEach(t=>t.enabled=!paused))
   $('badge').textContent=paused?'Пауза':'Идёт передача'
   for(const id of ['guestLevel','myLevel'])$<HTMLMeterElement>(id).value=0
 }
}
start.onclick=async()=>{
  start.disabled=true;$('err').textContent=''
  try{
    const tab=await navigator.mediaDevices.getDisplayMedia({video:true,audio:{suppressLocalAudioPlayback:false},
      selfBrowserSurface:'exclude',surfaceSwitching:'exclude',systemAudio:'exclude',monitorTypeSurfaces:'exclude'} as DisplayMediaStreamOptions)
    streams.push(tab)
    const v=tab.getVideoTracks()[0]
    if(!v||v.getSettings().displaySurface!=='browser')throw new Error('Выберите именно вкладку звонка.')
    v.enabled=false
    if(!tab.getAudioTracks().length)throw new Error('Во вкладке не включена передача звука. Выберите её ещё раз и поставьте галочку звука.')
    if(done){clean();return}
    const end=()=>finish()
    v.onended=end;tab.getAudioTracks()[0].onended=end
    let mic:MediaStream|undefined,micFailed=false
    if(useMic.checked){
      try{
        mic=await navigator.mediaDevices.getUserMedia({video:false,audio:{echoCancellation:true,noiseSuppression:true,
          deviceId:device.value?{exact:device.value}:undefined}})
        streams.push(mic)
        mic.getAudioTracks()[0].onended=()=>{
          mic=undefined;micFailed=true;$('yourRow').style.display='none'
          if(!done&&active&&socket.readyState===1)socket.send(JSON.stringify({op:'micEnded'}))
        }
      }catch{mic=undefined;micFailed=true}
    }
    if(done||socket.readyState!==1){clean();return}
    ctx=new AudioContext({sampleRate:48000});await ctx.audioWorklet.addModule('/input.js')
    await ctx.resume();track(tab,1);if(mic)track(mic,2)
    socket.send(JSON.stringify({op:'attached',mic:!!mic,micFailed,device:mic?.getAudioTracks()[0].label||''}))
    active=true
    $('badge').textContent='Идёт передача';$('badge').className='on'
    $('title').textContent='Звук подключён'
    $('info').textContent='Вернитесь в Dot Persona. Оставьте эту вкладку открытой до конца разговора.'
    $('setup').hidden=true;$('meters').hidden=false;$('yourRow').style.display=mic?'grid':'none';$('finish').hidden=false
  }catch(e){
    clean()
    if(!done)$('err').textContent=e instanceof DOMException?'Выбор отменён или нет разрешения. Попробуйте ещё раз.':String((e as Error).message)
    start.disabled=false
  }
}
$('finish').onclick=()=>finish()
window.addEventListener('pagehide',()=>finish())
export {}
