// Mono, 48 kHz. Only the assistant's downstream track enters this processor.
// Time stretching with waveform-similarity overlap/add (WSOLA) keeps pitch.
// All large arrays are allocated once, outside the real-time render callback.
const SECOND=48000, HOP=960, OVERLAP=576, SEEK=432
const GUARD=HOP+OVERLAP+SEEK+128, SIZE=1<<19, MASK=SIZE-1
const ramp=Float32Array.from({length:OVERLAP},(_,i)=>(1-Math.cos(i*Math.PI/(OVERLAP-1)))/2)
export type SpeechSettings={pace?:string;sentencePause?:string}

export class SpeechPacer {
 private ring=new Float32Array(SIZE)
 private block=new Float32Array(HOP)
 private tail=new Float32Array(OVERLAP)
 private rate:number
 private pause:number
 private write=0
 private read=0
 private at=HOP
 private tailEnergy=0
 private silence=0
 private talked=0
 private gapDone=false
 private hold=0
 private marks:number[]=[]
 private initialized=false

 constructor(settings:SpeechSettings){
   this.rate=settings.pace==='slow' ? .83 : 1
   this.pause=settings.sentencePause==='long' ? .90 : settings.sentencePause==='short' ? 0 : .59
 }

 reset(){
   this.read=this.write=0
   this.at=HOP
   this.silence=this.hold=this.talked=this.tailEnergy=0
   this.gapDone=this.initialized=false
   this.marks.length=0
   this.tail.fill(0)
 }

 // Captions can precede speech by several hundred ms. A punctuation event
 // authorizes a pause near a quiet interval, never at the event itself.
 sentence(){
   if(!this.pause)return
   if(this.marks.length&&this.write-this.marks[this.marks.length-1]<.35*SECOND)return
   if(this.marks.length>=16)this.marks.shift()
   this.marks.push(this.write)
 }

 get buffered(){return Math.max(0,this.write-this.read-GUARD)/SECOND}

 private quiet(pos:number){
   let energy=0
   for(let j=0;j<HOP;j+=4){
     const x=this.ring[(pos+j)&MASK]
     energy+=x*x
   }
   return energy<(HOP/4)*.0042*.0042
 }

 private score(pos:number,offset:number){
   let sum=0,power=0
   for(let j=0;j<OVERLAP;j+=4){
     const y=this.ring[(pos+j)&MASK]
     sum+=y*this.tail[j]
     power+=y*y
   }
   // Limit drift in unvoiced speech. The denominator also discourages
   // pairing a loud transient with a soft consonant.
   return (2*sum)/(power+this.tailEnergy+1e-10)-.055*(offset/SEEK)**2
 }

 private align(pos:number){
   if(!this.initialized||this.rate===1||this.tailEnergy<.00012)return pos
   let best=0,quality=-2
   for(let d=-SEEK;d<=SEEK;d+=6){
     const score=this.score(pos+d,d)
     if(score>quality){quality=score;best=d}
   }
   const coarse=best
   for(let d=Math.max(-SEEK,coarse-5);d<=Math.min(SEEK,coarse+5);d++){
     const score=this.score(pos+d,d)
     if(score>quality){quality=score;best=d}
   }
   return pos+best
 }

 private stretchBreak(){
   if(!this.pause||this.gapDone||this.talked<.55*SECOND||this.buffered>6.5)return
   const gapStart=this.read-this.silence+HOP
   while(this.marks.length&&gapStart-this.marks[0]>1.45*SECOND)this.marks.shift()
   const marked=this.marks.length>0&&gapStart-this.marks[0]>=-.08*SECOND
   const threshold=marked ? .12 : .29
   if(this.silence<threshold*SECOND)return
   // Look only through quiet samples that have actually arrived. Do not cut
   // into the next voiced syllable, stretch consonants, or add time up front.
   let future=this.read+HOP
   while(future+HOP<=this.write&&future-this.read<SECOND&&this.quiet(future))future+=HOP
   const gap=this.silence+(future-this.read-HOP)
   const target=(marked?this.pause:this.pause*.79)*SECOND
   // If the silence has no known end yet, defer until we detect the next
   // sound. This also avoids a trailing pause when the answer ends.
   if(future+HOP>this.write&&gap<target)return
   this.gapDone=true
   if(marked)this.marks.shift()
   this.hold=Math.min(Math.round(.78*SECOND),Math.max(0,Math.round((target-gap)/HOP)*HOP))
   if(this.hold>0){
     for(let j=0;j<OVERLAP;j++){
       this.block[HOP-OVERLAP+j]*=1-ramp[j]
       this.tail[j]=0
     }
     this.tailEnergy=0
   }
 }

 private render(){
   const quiet=this.quiet(this.read)
   if(quiet)this.silence+=HOP
   else{
     if(this.gapDone||this.silence>.45*SECOND)this.talked=0
     this.gapDone=false
     this.silence=0
     this.talked+=HOP
   }
   // Catch up across sustained silence, never by dropping spoken frames.
   if(this.silence>=Math.max(.7,this.pause)*SECOND){
     for(let n=0;n<16&&this.write-this.read>=GUARD+HOP&&this.quiet(this.read+HOP);n++)this.read+=HOP
   }
   const pos=this.align(this.read)
   let energy=0
   for(let j=0;j<HOP;j++){
     const sample=this.ring[(pos+j)&MASK]
     this.block[j]=j<OVERLAP&&this.initialized?this.tail[j]*(1-ramp[j])+sample*ramp[j]:sample
     if(j<OVERLAP){
       const y=this.tail[j]=this.ring[(pos+HOP+j)&MASK]
       if(j%4===0)energy+=y*y
     }
   }
   this.tailEnergy=energy
   this.initialized=true
   if(quiet)this.stretchBreak()
   // During long monologues taper back to the original rate before the
   // bounded queue fills. Quiet gaps advance in real time, with an explicit
   // pause only if the sentence break was too short.
   const fraction=Math.min(1,Math.max(0,(this.buffered-5.5)/2.5))
   const speed=quiet?1:this.rate+(1-this.rate)*fraction
   this.read+=Math.round(HOP*speed)
   this.at=0
 }

 process(input:Float32Array|undefined,out:Float32Array){
   for(let n=0;n<out.length;n++)this.ring[(this.write++)&MASK]=input?.[n]||0
   let i=0
   while(i<out.length){
     if(this.at===HOP){
       if(this.hold>0){
         const size=Math.min(out.length-i,this.hold)
         out.fill(0,i,i+size);i+=size;this.hold-=size
         continue
       }
       if(this.write-this.read<GUARD){out.fill(0,i);break}
       this.render()
     }
     const size=Math.min(out.length-i,HOP-this.at)
     for(let j=0;j<size;j++)out[i++]=this.block[this.at++]
   }
 }
}
