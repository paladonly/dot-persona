import React,{useEffect,useState} from 'react'
import {ArrowUpRight,AudioLines,ChevronDown,ChevronsDownUp,ChevronsUpDown,Minus,Pause,Play,RotateCcw,Square,Volume2,VolumeX,X} from 'lucide-react'
import {View,active,clock,phase} from './types'
import {Channels,Icon,Lines,Range} from './Common'
export function Overlay(){
 const [v,set]=useState<View>(),[compact,small]=useState(false),[opacity,alpha]=useState(.96),[scale,size]=useState(15),[opts,options]=useState(false)
 useEffect(()=>{const off=window.desktop.onState(set);window.desktop.command('refresh');window.desktop.command('alpha',.96);return off},[])
 const send=window.desktop.command
 if(!v)return <div className="overlay">Dot Persona</div>
 return <main className={'overlay'+(compact?' small':'')} style={{'--chat':scale+'px'} as React.CSSProperties}>
  <header><Icon size={23}/><b>Dot Persona</b><span className={'pipstat '+v.stage}>{phase[v.stage]}</span><time>{clock(v.seconds)}</time>
   <button title="Открыть главное окно" onClick={()=>send('main')}><ArrowUpRight/></button>
   <button title="Компактный режим" onClick={()=>{small(!compact);send('compact',!compact)}}>{compact?<ChevronsUpDown/>:<ChevronsDownUp/>}</button>
   <button title="Скрыть окно" onClick={()=>send('close')}><X/></button></header>
   <Channels values={v.meters} compact/>
   {v.error&&<div className="alert">{v.error}</div>}
   {v.mode==='live'&&v.stage==='paused'&&<div className="alert">Звук на паузе. Оплата сеанса продолжается.</div>}
   {opts&&<div className="opts"><Range name="Прозрачность" min={.45} max={1} value={opacity} step={.01} fmt={Math.round(100*opacity)+'%'} onChange={n=>{alpha(n);send('alpha',n)}}/><Range name="Текст" min={13} max={25} value={scale} step={1} fmt={scale+' px'} onChange={size}/></div>}
   {v.lines.length?<Lines lines={v.lines} mini thinking={v.thinking}/>:<div className="quiet">{v.stage==='listening'?'Здесь появятся реплики и подсказки':v.name}</div>}
   <footer><button title="Прозрачность и размер текста" onClick={()=>options(!opts)} className={opts?'tinted':''}>Аа</button>
    <button title="Выключить или включить голос" onClick={()=>send('mute')}>{v.prefs.mute?<VolumeX/>:<Volume2/>}</button>
    <button title="Остановить подсказку" onClick={()=>send('cut')}><AudioLines/></button>
    <button title="Повторить" onClick={()=>send('replay')}><RotateCcw/></button>
    <span className="grow"/>
    {['listening','paused'].includes(v.stage)&&<button title={v.mode==='live'?'Пауза звука · оплата продолжается':'Пауза'} onClick={()=>send('pause')}>{v.stage==='paused'?<Play/>:<Pause/>}</button>}
    {active(v.stage)&&<button className="danger" title="Завершить" onClick={()=>send('stop')}><Square fill="currentColor" size={14}/>Стоп</button>}
   </footer>
 </main>
}
