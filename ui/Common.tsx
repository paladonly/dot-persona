import React,{useEffect,useRef,useState} from 'react'
import {ArrowUpRight,Check,ChevronDown,ChevronUp,FileText,Mic,Monitor,MessageSquare,Volume2,X} from 'lucide-react'
import {Line,labels,Meter} from './types'
import {Store} from './state'
export const model=new Store()
export const Icon=({name='mark',size=30}:{name?:string,size?:number})=><img className="logo" src="/mark.svg" width={size} height={size} alt=""/>
export function Dialog({title,close,children}:{title:string,close:()=>void,children:React.ReactNode}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close()},[])
 return <dialog ref={ref} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===ref.current)close()}}>
   <div className="dialogbody"><div className="split"><h2>{title}</h2><button className="square" onClick={close} title="Закрыть"><X/></button></div>{children}</div>
 </dialog>
}
export function Toggle({label,blurb,on,set,disabled}:{label:string,blurb?:string,on:boolean,set:(b:boolean)=>void,disabled?:boolean}){
 return <label className="toggle"><div><strong>{label}</strong>{blurb&&<span>{blurb}</span>}</div><input type="checkbox" role="switch" checked={on} onChange={e=>set(e.target.checked)} disabled={disabled}/></label>
}
export function CheckBox({on,set,children}:{on:boolean,set:(b:boolean)=>void,children:React.ReactNode}){
 return <label className="check"><input type="checkbox" checked={on} onChange={e=>set(e.target.checked)}/><span>{children}</span></label>
}
export function Wave({level=0}:{level?:number}){
 return <svg viewBox="0 0 480 106" className={'wave'+(level>.015?' pulsing':'')} role="img" aria-label="Уровень звука">
   <defs><linearGradient id="waveFill"><stop stopColor="#a992eb"/><stop offset=".46" stopColor="#7656ee"/><stop offset=".72" stopColor="#5a78ea"/><stop offset="1" stopColor="#59b9c0"/></linearGradient></defs>
   <g fill="url(#waveFill)">{Array.from({length:80},(_,i)=>{
    const x=i/80
    const base=3+Math.pow(Math.sin(Math.PI*x),1.4)*(34+15*Math.sin(x*22)+10*Math.sin(x*37))
    const h=(level>.015?level*1.35+.3:1)*base*(.55+Math.abs(Math.sin(i*3.67)*Math.cos(i*1.87))*.93)
    return <rect key={i} style={{animationDelay:-i*.096+'s'}} width="3.5" height={Math.min(96,h)} x={i*6+1} y={53-Math.min(96,h)/2} rx="1.75" opacity={.35+.65*Math.sin(Math.PI*x)}/>
   })}</g>
 </svg>
}
export function Channels({values,windows=false,compact=false,mic='Микрофон',source='Звук вкладки',output='Наушники'}:{values:Meter,windows?:boolean,compact?:boolean,mic?:string,source?:string,output?:string}){
 const icons=[Monitor,Mic,Volume2]
 return <div className={'meters'+(compact?' compact':'')+(windows?' system':'')}>{[windows?'Windows':'Собеседник','Вы','Подсказка'].map((name,i)=>{
  if(i===1&&windows)return null
  const I=icons[i]
  return <div key={i} className={'channel ch'+i}><I size={compact?13:16}/><div className="grow">
   <div className="split"><b>{name}</b>{!compact&&<span className="dim ellip" title={[source,mic,output][i]}>{[source,mic,output][i]}</span>}</div>
   <div className="bar" role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(values[i]*100)}>
   {Array.from({length:compact?13:24},(_,n)=><i key={n} className={n<(values[i]*(compact?13:24))?'lit':''}/>)}</div></div></div>
 })}</div>
}
function Copy({text}:{text:string}){
 const [done,set]=useState(false)
 return <button className="tiny" title="Скопировать" onClick={async()=>{await navigator.clipboard.writeText(text);set(true);setTimeout(()=>set(false),1200)}}>{done?<Check size={14}/>:<CopyIcon/>}</button>
}
function CopyIcon(){return <svg viewBox="0 0 24 24" width="14" height="14" strokeWidth="1.7" fill="none" stroke="currentColor"><rect x="8" y="8" width="13" height="13" rx="3"/><path d="M5 16a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>}
function Spoken({text}:{text:string}){
 // Keep the transcript verbatim. Split only complete groups as speech streams in.
 const groups:string[]=[]
 for(const sentence of text.split(/(?<=[а-яёA-Za-z][.!?])\s+(?=[А-ЯЁA-Z])/u)){
   const last=groups.length-1
   if(last<0||groups[last].length>=132)groups.push(sentence)
   else groups[last]+=' '+sentence
 }
 return <>{groups.map((part,i)=><span className="spoken" key={i}>{part}</span>)}</>
}
export function Lines({lines,mini=false,thinking=false}:{lines:Line[],mini?:boolean,thinking?:boolean}){
 const bottom=useRef<HTMLDivElement>(null),pinned=useRef(true)
 useEffect(()=>{
   const el=bottom.current!
   const resize=new ResizeObserver(()=>{if(pinned.current)el.scrollTop=el.scrollHeight})
   resize.observe(el)
   return ()=>resize.disconnect()
 },[])
 useEffect(()=>{const el=bottom.current;if(el&&pinned.current)el.scrollTop=el.scrollHeight},[lines.length,lines[lines.length-1]?.text,thinking])
 return <div ref={bottom} className={'lines'+(mini?' little':'')} onScroll={e=>{const el=e.currentTarget;pinned.current=el.scrollTop+el.clientHeight>=el.scrollHeight-60}}>
 {lines.map((l,i)=><div className={'entry '+l.who} key={i}>
    <div className="author">{l.who==='assistant'?<Icon size={mini?16:21}/>:l.who==='me'?<Mic size={14}/>:<MessageSquare size={14}/>}
    <b>{l.draft?'Черновик · проверить':l.who==='assistant'&&l.tip?.kind==='fact'?'Из профиля':labels[l.who]}</b>
    <time>{l.time}</time>{!mini&&l.text&&<Copy text={l.text}/>}</div>
    <div className="what">{l.text?l.who==='assistant'?<Spoken text={l.text}/>:l.text:<span className="throb">Обдумываю вопрос…</span>}</div>
    {l.tip&&(l.tip.points.length>0||l.tip.docs?.length>0)&&<details onToggle={e=>{if(e.currentTarget.open)pinned.current=false}}>
     <summary><FileText size={14}/>{l.tip.title}<ChevronDown size={14}/></summary>
     <div className="unfold">{l.tip.points.map((a,j)=><p key={j}>{a}</p>)}
     {l.tip.docs?.map(d=><div key={d.title} className="source"><b>Справка 1С · {d.title}</b><p>{d.summary}</p>{d.syntax&&<code>{d.syntax}</code>}</div>)}
     {!mini&&l.tip.links.map(k=><button key={k.title} className="link" onClick={()=>window.desktop.visit(k.url)}>{k.title}<ArrowUpRight size={13}/></button>)}</div>
    </details>}
  </div>)}
 {thinking&&lines.at(-1)?.text&&<span className="dim throb">Дополняю ответ…</span>}
 </div>
}
export function Range({name,value,min,max,step,onChange,fmt}:{name:string,value:number,min:number,max:number,step:number,onChange:(n:number)=>void,fmt:string}){
 return <label className="range"><div className="split"><span>{name}</span><b>{fmt}</b></div>
 <input type="range" min={min} max={max} step={step} value={value} onChange={e=>onChange(Number(e.target.value))} style={{'--progress':100*(value-min)/(max-min)+'%'} as React.CSSProperties}/></label>
}
