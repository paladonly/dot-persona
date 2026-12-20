import {Mode,Preferences,Line,now} from './types'
let token=''
export async function api(op:string,body:any={},blob=false){
 const r=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json','X-Persona':token},body:JSON.stringify({op,...body})})
 if(r.ok)return blob?r.blob():r.json()
 let msg='Локальный сервер недоступен. Перезапустите приложение.'
 try{msg=(await r.json()).error||msg}catch{}
 throw Error(msg)
}
export class Wire{
 socket?:WebSocket
 connected=false
 async start(onmessage:(m:any)=>void,onClose:()=>void){
   token=await window.desktop.auth()
   const channel=this.socket=new WebSocket('ws://'+location.host+'/ws')
   channel.binaryType='arraybuffer'
   channel.onopen=()=>channel.send(JSON.stringify({token}))
   channel.onmessage=e=>{this.connected=true;onmessage(e.data instanceof ArrayBuffer? e.data:JSON.parse(e.data))}
   channel.onclose=()=>{this.connected=false;onClose()}
 }
 send(data:any){if(this.socket?.readyState===1)this.socket.send(data instanceof ArrayBuffer||data instanceof Uint8Array?data:JSON.stringify(data))}
}
export class Output {
 private serial=0
 current:HTMLAudioElement|null=null
 url=''
 agent=false
 ctx?:AudioContext
 analyzer?:AnalyserNode
 gain?:GainNode
 warning:(s:string)=>void
 constructor(warning:(s:string)=>void){this.warning=warning}
 measure(){
    if(!this.current||this.current.paused)return 0
    if(!this.analyzer)return .18
    const a=new Float32Array(this.analyzer.fftSize);this.analyzer.getFloatTimeDomainData(a)
    return Math.min(1,Math.sqrt(a.reduce((s,n)=>s+n*n,0)/a.length)*7)
 }
 configure(p:Preferences){
    if(this.current&&this.agent){
      this.current.volume=p.mute?0:p.volume
      this.current.playbackRate=p.speed
    }
 }
 stop(){
   this.serial++
   if(this.current){this.current.pause();this.current.removeAttribute('src');this.current=null}
   if(this.url)URL.revokeObjectURL(this.url)
   this.url='';this.analyzer?.disconnect();this.analyzer=undefined
 }
 async play(text:string,p:Preferences,assistant=true,started?:()=>void,finished?:()=>void){
    this.stop()
    if(assistant&&p.mute)return
    const seq=this.serial
    try{
       const wav=await api('voice',{text,voice:assistant?p.voice:0,rate:assistant?2:1},true)
       if(this.serial!==seq)return
       this.agent=assistant
       this.url=URL.createObjectURL(wav)
       const a=this.current=new Audio(this.url)
       if(p.device&&assistant&&a.setSinkId)await a.setSinkId(p.device)
       if(this.serial!==seq)return
       if(assistant){
          this.configure(p)
          const ctx=this.ctx??=new AudioContext()
          await ctx.resume()
          if(this.serial!==seq)return
          // Measure a copy without routing synthesized speech to the conference.
          if(!p.device){
            const node=ctx.createMediaElementSource(a)
            const ana=this.analyzer=ctx.createAnalyser()
            ana.fftSize=512;node.connect(ana).connect(ctx.destination)
          }
       }
       a.onended=()=>{if(this.serial===seq){this.stop();finished?.()}}
       a.onplaying=()=>{started?.()}
       await a.play()
    }catch{if(this.serial===seq)this.warning('Не удалось воспроизвести голос. Проверьте устройство вывода и русские голоса Windows.')}
 }
}

// Transcript grouping changes presentation only. The transport is never gated on these fragments.
export function addDelta(lines:Line[],ev:any){
 const who=ev.type==='session.input_transcript.delta'?'guest':'assistant'
 const copy=[...lines]
 let i=copy.length-1
 while(i>=0&&copy[i].who!==who)i--
 const last=copy[i]
 if(last&&last.end!==undefined&&ev.start_ms-last.end<950&&last.text.length<760){
   copy[i]={...last,text:last.text+ev.delta,end:ev.end_ms}
 }else copy.push({who,text:ev.delta,time:now(),start:ev.start_ms,end:ev.end_ms})
 return copy.slice(-800)
}

export class LiveConnection{
 private pc=new RTCPeerConnection()
 private events:RTCDataChannel
 private ac=new AudioContext({sampleRate:48000})
 private dest=this.ac.createMediaStreamDestination()
 private node?:AudioWorkletNode
 private output=new Audio()
 private prior: ArrayBuffer[]=[]
 private analyzer?:AnalyserNode
 private watchdog=0
 private stopped=false
 private accepted=false
 private silenceUntil=0
 private near=false
 private paused=false
 private deadlineTimer=0
 constructor(private id:string,private settings:Preferences,private onEvent:(m:any)=>void,private onFail:(m:string)=>void){
   const pc=this.pc
   this.events=pc.createDataChannel('oai-events')
   this.events.onmessage=e=>{
     if(this.stopped)return
     try{
       const msg=JSON.parse(e.data)
       if(msg.type==='session.started'){
          this.accepted=true;window.clearTimeout(this.watchdog)
       }
       if(msg.type==='session.closed'){
          this.onFail('Голосовая сессия завершена.')
          return
       }
       if(msg.type==='error'&&!this.accepted){this.onFail('GPT-Live отклонил сессию. Проверьте доступ к модели.');return}
       this.onEvent(msg)
     }catch{}
   }
   this.events.onclose=()=>{if(!this.stopped)this.onFail('Связь с GPT-Live прервана. Автопереподключение выключено.')}
   pc.onconnectionstatechange=()=>{if(!this.stopped&&['failed','closed'].includes(pc.connectionState))this.onFail('Голосовое соединение потеряно.')}
   pc.ontrack=async e=>{
     if(this.stopped)return
     const stream=new MediaStream([e.track]);this.output.srcObject=stream
     try{
       if(this.settings.device&&this.output.setSinkId)await this.output.setSinkId(this.settings.device)
       if(this.stopped)return
       const src=this.ac.createMediaStreamSource(stream)
       this.analyzer=this.ac.createAnalyser();this.analyzer.fftSize=512;src.connect(this.analyzer)
       this.volume();await this.output.play()
     }catch{this.onFail('Проверьте выбранное устройство для подсказок.')}
   }
 }
 meter(){
    if(!this.analyzer||this.output.paused||!this.output.volume)return 0
    const a=new Float32Array(512);this.analyzer.getFloatTimeDomainData(a)
    return Math.min(1,Math.sqrt(a.reduce((s,n)=>s+n*n,0)/512)*8)
 }
 private volume(){this.output.volume=this.settings.mute||this.near||this.paused||performance.now()<this.silenceUntil?0:this.settings.volume}
 configure(p:Preferences){this.settings=p;this.volume()}
 interrupt(talking:boolean){this.near=talking&&this.settings.interrupt;this.volume()}
 pause(b:boolean){
    this.paused=b;this.near=false;this.prior=[]
    this.node?.port.postMessage(null)
    if(b)this.silenceUntil=0
    this.volume()
 }
 cut(){this.silenceUntil=performance.now()+3800;this.volume();setTimeout(()=>this.volume(),3900)}
 frame(data:ArrayBuffer){
   if(this.stopped||this.paused)return
   if(!this.node){if(this.prior.length<30)this.prior.push(data);return}
   this.node.port.postMessage(data,[data])
 }
 async start(){
   await this.ac.audioWorklet.addModule('/input.js')
   if(this.stopped)return
   await this.ac.resume()
   const pc=this.pc
   this.node=new AudioWorkletNode(this.ac,'outgoing',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[1]})
   this.node.connect(this.dest)
   this.prior.forEach(p=>this.frame(p));this.prior=[]
   pc.addTrack(this.dest.stream.getAudioTracks()[0],this.dest.stream)
   await pc.setLocalDescription(await pc.createOffer())
   const start=Date.now()
   while(pc.iceGatheringState!=='complete'){
      if(this.stopped)return
      if(Date.now()-start>10000)throw Error('Нет готового соединения WebRTC.')
      await new Promise(r=>setTimeout(r,60))
   }
   if(this.stopped)return
   this.watchdog=window.setTimeout(()=>this.onFail('GPT-Live не подтвердил запуск. Сессия закрыта.'),32000)
   this.deadlineTimer=window.setTimeout(()=>this.onFail('Лимит времени достигнут.'),this.settings.minutes*60000)
   const result=await api('live',{id:this.id,sdp:pc.localDescription?.sdp})
   if(!this.stopped)await pc.setRemoteDescription({type:'answer',sdp:result.sdp})
 }
 fact(text:string){
    if(!this.stopped&&!this.paused&&this.accepted&&this.events.readyState==='open'){
       this.events.send(JSON.stringify({type:'session.thinking.append',event_id:crypto.randomUUID(),delegation_id:null,content:text.slice(0,480)}))
    }
 }
 close(){
   if(this.stopped)return
   this.stopped=true;this.output.pause();this.output.srcObject=null
   clearTimeout(this.watchdog);clearTimeout(this.deadlineTimer)
   this.node?.disconnect()
   this.dest.stream.getTracks().forEach(t=>t.stop())
   this.ac.close().catch(()=>{})
   if(this.events.readyState==='open'){
      this.events.onmessage=ev=>{try{if(JSON.parse(ev.data).type==='session.closed')this.pc.close()}catch{}}
      this.events.send(JSON.stringify({type:'session.close'}))
      setTimeout(()=>this.pc.close(),2500)
   }else this.pc.close()
 }
}

export async function fakeCall(text:string,wire:Wire,testVoice:Output,p:Preferences,signal:AbortSignal){
  // Route the actual spoken demo through the same PCM/VAD/ASR path as tab capture.
  const blob=await api('voice',{text,voice:0,rate:1},true)
  if(signal.aborted)return
  const buffer=await new OfflineAudioContext(1,48000,48000).decodeAudioData(await blob.arrayBuffer())
  if(signal.aborted)return
  const samples=buffer.getChannelData(0)
  const start=performance.now()
  if(!p.mute)testVoice.play(text,p,false)
  for(let i=0;i<samples.length+48000;i+=1536){
    if(signal.aborted)return
    const frame=new Int16Array(1536)
    for(let j=0;j<frame.length;j++)frame[j]=Math.max(-32768,Math.min(32767,(samples[i+j]||0)*32767))
    const bytes=new Uint8Array(3073);bytes[0]=1;bytes.set(new Uint8Array(frame.buffer),1)
    wire.send(bytes)
    await new Promise(r=>setTimeout(r,Math.max(0,start+i/48+32-performance.now())))
  }
}
