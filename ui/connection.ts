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
// Transcript grouping changes presentation only. The transport is never gated on these fragments.
export function joinCaption(gap:number,part:string){
 // V3 frequently sends the period of the previous clause at the start of the next one.
 return gap<950||gap<2500&&/^\s*[,.;:!?…]/.test(part)
}
export function addDelta(lines:Line[],ev:any){
 const who=ev.type==='session.input_transcript.delta'?'guest':'assistant'
 const copy=[...lines]
 let i=copy.length-1
 while(i>=0&&copy[i].who!==who)i--
 const last=copy[i]
 if(last&&last.end!==undefined&&joinCaption(ev.start_ms-last.end,ev.delta)&&last.text.length<760){
   const gap=(/[а-яё][.!?…]$/u.test(last.text)&&/^[А-ЯЁ]/u.test(ev.delta)||/[,;:!?…]$/u.test(last.text)&&/^[А-Яа-яЁё]/u.test(ev.delta))?' ':''
   copy[i]={...last,text:(last.text+gap+ev.delta).replace(/ +([,.;:!?…])/g,'$1'),end:ev.end_ms}
 }else{
   const text=ev.delta.replace(/^\s*[,.;:!?…]+\s*/,'').trimStart()
   if(text)copy.push({who,text,time:now(),start:ev.start_ms,end:ev.end_ms})
 }
 return copy.slice(-800)
}

// Native Codex and the API emit different event schemas. Keep one transcript per speaker.
export function nativeDelta(msg:any){
 const input=msg.type==='input_transcript.added'
 if(!input&&msg.type!=='output_transcript.added')return
 if(typeof msg.item?.text!=='string'||!msg.item.text)return
 const start=Number.isFinite(msg.start_ms)?msg.start_ms:performance.now()
 return {type:input?'session.input_transcript.delta':'session.output_transcript.delta',
   start_ms:start,end_ms:Number.isFinite(msg.end_ms)?msg.end_ms:start,delta:msg.item.text}
}

export class LiveConnection{
 private pc=new RTCPeerConnection()
 private events:RTCDataChannel
 private ac=new AudioContext({sampleRate:48000})
 private dest=this.ac.createMediaStreamDestination()
 private node?:AudioWorkletNode
 private earpiece?:AudioWorkletNode
 private spoken?:MediaStreamAudioDestinationNode
 private remoteSink?:HTMLAudioElement
 private gated=false
 private lastGuest=0
 private lastAnswer=0
 private pendingTurn=false
 private output=new Audio()
 private prior: ArrayBuffer[]=[]
 private analyzer?:AnalyserNode
 private watchdog=0
 private stopped=false
 private accepted=false
 private silenceUntil=0
 private paused=false
 private deadlineTimer=0
 private sources:Record<string,'rtc'|'cli'>={}
 private fallbackTimers=new Set<number>()
 private readonly native:boolean
 constructor(private id:string,private settings:Preferences,private onEvent:(m:any)=>void,private onFail:(m:string)=>void,mode:Mode='live',private epoch=0){
   this.native=mode==='codex'
   const pc=this.pc
   this.events=pc.createDataChannel('oai-events')
   this.events.onmessage=e=>{
     if(this.stopped)return
     try{
       const msg=JSON.parse(e.data)
       if(this.native){
          const evt=nativeDelta(msg)
          if(evt){
            const role=evt.type.includes('input')?'user':'assistant'
            if(!this.paused&&this.sources[role]!=='cli'){
              this.sources[role]='rtc'
              this.deliver(evt)
            }
            return
          }
          if(msg.type==='session.context.appended')this.onEvent({type:'context.received'})
       }
       if(msg.type==='session.started'){
          this.accepted=true;window.clearTimeout(this.watchdog)
       }
       if(msg.type==='session.closed'){
          this.onFail('Голосовая сессия завершена.')
          return
       }
       if(msg.type==='error'&&!this.accepted){this.onFail('GPT-Live отклонил сессию. Проверьте доступ к модели.');return}
       if(!this.paused||!String(msg.type).includes('transcript'))this.deliver(msg)
     }catch{}
   }
   this.events.onclose=()=>{if(!this.stopped)this.onFail('Связь с GPT-Live прервана. Автопереподключение выключено.')}
   pc.onconnectionstatechange=()=>{if(!this.stopped&&['failed','closed'].includes(pc.connectionState))this.onFail('Голосовое соединение потеряно.')}
   pc.ontrack=async e=>{
     if(this.stopped)return
     const stream=new MediaStream([e.track]);this.output.volume=0
     try{
       if(this.settings.device){if(!this.output.setSinkId)throw Error('Missing audio output');await this.output.setSinkId(this.settings.device)}
       if(this.stopped)return
       const src=this.ac.createMediaStreamSource(stream)
       this.analyzer=this.ac.createAnalyser();this.analyzer.fftSize=512
       if(this.settings.pace==='slow'||this.settings.sentencePause!=='short'){
          // Chromium needs an attached remote element to clock WebRTC audio.
          // It stays silent; only the processed downstream stream is audible.
          const sink=this.remoteSink=new Audio()
          sink.muted=true;sink.volume=0;sink.srcObject=stream
          await sink.play()
          if(this.stopped)return
          const voice=this.earpiece=new AudioWorkletNode(this.ac,'earpiece',{
            numberOfInputs:1,numberOfOutputs:1,channelCount:1,channelCountMode:'explicit',outputChannelCount:[1],
            processorOptions:{pace:this.settings.pace,sentencePause:this.settings.sentencePause}
          })
          const out=this.spoken=this.ac.createMediaStreamDestination()
          out.channelCount=1
          src.connect(voice)
          voice.connect(out);voice.connect(this.analyzer)
          voice.onprocessorerror=()=>{if(!this.stopped)this.onFail('Сбой воспроизведения. Перезапустите разговор.')}
          this.output.srcObject=out.stream
          this.gated=false
       }else{
          src.connect(this.analyzer)
          this.output.srcObject=stream
       }
       this.volume();await this.output.play()
     }catch{if(!this.stopped)this.onFail('Проверьте выбранное устройство для подсказок.')}
   }
 }
 private deliver(msg:any){
    const type=msg.type
    const at=performance.now()
    if(type==='session.output_transcript.delta'){
       this.lastAnswer=at
       if(/[.!?…](?!\d)/u.test(msg.delta))this.earpiece?.port.postMessage('sentence')
    }else if(type==='session.input_transcript.delta'){
       // Only the remote speaker may supersede a queued answer. The wearer's
       // microphone is a separate channel and never passes through here.
       // Late punctuation and short acknowledgements may arrive in separate
       // packets. Wait for the first meaningful word of a new question.
       const words=String(msg.delta).toLowerCase().match(/[\p{L}\p{N}]+/gu)
       if(words){
           if(this.lastAnswer>this.lastGuest&&at-this.lastGuest>1200)this.pendingTurn=true
           if(this.pendingTurn&&words.some(w=>!/^(угу|ага|м+|хм+|да|ну|а|так|вот|понятно|хорошо|ок)$/u.test(w))){
              this.earpiece?.port.postMessage('interrupt')
              this.pendingTurn=false
           }
           this.lastGuest=at
       }
    }else if(type==='output_audio_buffer.cleared'||type==='session.output_audio_buffer.cleared'){
       this.earpiece?.port.postMessage('interrupt')
       this.pendingTurn=false
    }
    this.onEvent(msg)
 }
 // The CLI sideband sometimes omits transcripts. Prefer the timed WebRTC stream.
 caption(role:'user'|'assistant',delta:string){
    if(!this.native||this.stopped||this.paused||this.sources[role]==='rtc'||!delta)return
    const at=performance.now()
    const emit=()=>{
       if(this.stopped||this.paused||this.sources[role]==='rtc')return
       this.sources[role]='cli'
       this.deliver({type:role==='user'?'session.input_transcript.delta':'session.output_transcript.delta',delta,start_ms:at,end_ms:at})
    }
    const timer=window.setTimeout(()=>{this.fallbackTimers.delete(timer);emit()},180)
    this.fallbackTimers.add(timer)
 }
 private resetPending(){for(const t of this.fallbackTimers)clearTimeout(t);this.fallbackTimers.clear()}
 meter(){
    if(!this.analyzer||this.output.paused||!this.output.volume)return 0
    const a=new Float32Array(512);this.analyzer.getFloatTimeDomainData(a)
    return Math.min(1,Math.sqrt(a.reduce((s,n)=>s+n*n,0)/512)*8)
 }
 // Microphone activity is a meter only. It must not mute the earpiece.
 private volume(){
    const muted=this.settings.mute||this.paused||performance.now()<this.silenceUntil||!this.settings.volume
    if(muted!==this.gated){this.gated=muted;this.earpiece?.port.postMessage(muted)}
    this.output.volume=muted?0:this.settings.volume
 }
 configure(p:Preferences){this.settings=p;this.volume()}
 pause(b:boolean){
    this.paused=b;this.prior=[];this.resetPending();this.pendingTurn=false
    this.node?.port.postMessage(null)
    if(b)this.silenceUntil=0
    this.volume()
 }
 cut(){this.silenceUntil=performance.now()+3800;this.volume();setTimeout(()=>this.volume(),3900)}
 frame(data:ArrayBuffer){
   if(this.stopped||this.paused||this.native&&!this.accepted)return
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
   this.watchdog=window.setTimeout(()=>this.onFail('GPT-Live не подтвердил запуск. Сессия закрыта.'),this.native?75000:32000)
   this.deadlineTimer=window.setTimeout(()=>this.onFail('Лимит времени достигнут.'),this.settings.minutes*60000)
   const result=await api('live',{id:this.id,sdp:pc.localDescription?.sdp,epoch:this.epoch})
   if(!this.stopped)await pc.setRemoteDescription({type:'answer',sdp:result.sdp})
 }
 fact(text:string){
    if(!this.native&&!this.stopped&&!this.paused&&this.accepted&&this.events.readyState==='open'){
       this.events.send(JSON.stringify({type:'session.thinking.append',event_id:crypto.randomUUID(),delegation_id:null,content:text.slice(0,1400)}))
       return true
    }
    return false
 }
 close(){
   if(this.stopped)return
   this.stopped=true;this.resetPending();this.output.pause();this.output.srcObject=null
   if(this.remoteSink){this.remoteSink.pause();this.remoteSink.srcObject=null}
   clearTimeout(this.watchdog);clearTimeout(this.deadlineTimer)
   this.node?.disconnect()
   this.earpiece?.disconnect()
   this.spoken?.stream.getTracks().forEach(t=>t.stop())
   this.dest.stream.getTracks().forEach(t=>t.stop())
   this.ac.close().catch(()=>{})
   if(!this.native&&this.events.readyState==='open'){
      this.events.onmessage=ev=>{try{if(JSON.parse(ev.data).type==='session.closed')this.pc.close()}catch{}}
      this.events.send(JSON.stringify({type:'session.close'}))
      setTimeout(()=>this.pc.close(),2500)
   }else this.pc.close()
 }
}
