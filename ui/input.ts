import {SpeechPacer,SpeechSettings} from './speech'

declare class AudioWorkletProcessor { port: MessagePort; }
declare function registerProcessor(name:string,klass:any):void;
// 32 ms, 48 kHz mono. Stream type 1 is the meeting and 2 is the local microphone.
class Probe extends AudioWorkletProcessor {
 buffer=new Float32Array(1536); at=0;
 process(input:Float32Array[][]){
   const tracks=input[0];if(!tracks?.[0])return true
   for(let i=0;i<tracks[0].length;i++){
     this.buffer[this.at++]=tracks.length>1?(tracks[0][i]+tracks[1][i])*.5:tracks[0][i]
     if(this.at===1536){
       let pcm=new Int16Array(1536);let v=0
       for(let j=0;j<1536;j++){let x=Math.max(-1,Math.min(1,this.buffer[j]));pcm[j]=x*32767;v+=x*x}
       this.port.postMessage({pcm:pcm.buffer,level:Math.min(1,Math.sqrt(v/1536)*7)},[pcm.buffer])
       this.at=0
     }
   }
   return true
 }
}
class ToLive extends AudioWorkletProcessor {
 queue:Float32Array[]=[];offset=0
 constructor(){
  super()
  this.port.onmessage=e=>{
   if(!e.data){this.queue=[];this.offset=0;return}
   const x=new Int16Array(e.data);let data=new Float32Array(x.length)
   for(let i=0;i<x.length;i++)data[i]=x[i]/32768
   this.queue.push(data)
   if(this.queue.length>8){this.queue.shift();this.offset=0}
  }
 }
 process(_:unknown,out:Float32Array[][]){
    const channel=out[0][0]
    for(let i=0;i<channel.length;i++){
      const segment=this.queue[0]
      if(!segment)break
      channel[i]=segment[this.offset++]
      if(this.offset>=segment.length){this.offset=0;this.queue.shift()}
    }
    for(let i=1;i<out[0].length;i++)out[0][i].set(channel)
    return true
 }
}
registerProcessor('probe',Probe)
registerProcessor('outgoing',ToLive)

class Earpiece extends AudioWorkletProcessor{
 private voice:SpeechPacer
 private gated=false
 constructor(opts:{processorOptions:SpeechSettings}){
   super()
   this.voice=new SpeechPacer(opts.processorOptions)
   this.port.onmessage=({data})=>{
      if(data==='sentence')this.voice.sentence()
      if(data==='interrupt'&&!this.gated&&this.voice.buffered>.15)this.voice.reset()
      if(typeof data==='boolean'){
          this.gated=data
          this.voice.reset()
      }
   }
 }
 process(input:Float32Array[][],output:Float32Array[][]){
    if(!this.gated)this.voice.process(input[0]?.[0],output[0][0])
    return true
 }
}
registerProcessor('earpiece',Earpiece)
export {}
