import React,{useEffect,useState} from 'react'
import {ArrowUpRight,AudioLines,ChevronsDownUp,ChevronsUpDown,MessagesSquare,Pause,Play,Square,Volume2,VolumeX,X} from 'lucide-react'
import {View,active,clock,phase} from './types'
import {Channels,Icon,Lines,Range} from './Common'
export function Overlay(){
 const [v,set]=useState<View>(),[opts,options]=useState(false)
 useEffect(()=>{const off=window.desktop.onState(set);window.desktop.command('refresh');return off},[])
 const send=window.desktop.command
 const [detail,showDetails]=useState(false)
 useEffect(()=>{if(!v?.reference)showDetails(false)},[v?.reference?.key])
 if(!v)return <div className="overlay">Dot Persona</div>
 const {compact,overlayOpacity:opacity,overlayScale:scale,quietOverlay:quiet}=v.prefs
 const live=v.stage==='listening',mic=v.hasMic?v.talking?'Вы говорите':v.transcribing?'Микрофон · текст':'Микрофон · уровень':'Микрофон выключен'
 const win=v.prefs.source==='windows',last=v.lines.at(-1),lines=quiet?(last?.who==='assistant'?[last]:[]):v.lines
 const note=v.stage==='paused'?(win?'Windows отключён'+(v.prefs.keys?' · Ctrl+F8 слушать':''):v.mode==='check'?'Пауза':'Звук на паузе · сеанс открыт'):live?(v.mode==='check'?'Проверка каналов':v.mode==='codex'?'Codex Live':'OpenAI API'):v.name
 return <main className={'overlay'+(compact?' small':'')} style={{'--chat':scale+'px'} as React.CSSProperties}>
  <header><Icon size={23}/><b>Dot Persona</b><span className={'pipstat '+v.stage}>{phase[v.stage]}</span><time>{clock(v.seconds)}</time>
   <button title="Открыть главное окно" onClick={()=>send('main')}><ArrowUpRight/></button>
   <button title="Компактный режим" aria-pressed={compact} onClick={()=>send('compact',!compact)}>{compact?<ChevronsUpDown/>:<ChevronsDownUp/>}</button>
   <button title="Скрыть окно" onClick={()=>send('close')}><X/></button></header>
   <Channels values={v.meters} windows={win} compact/>
   <div className="channelnote"><span className="ellip">{note}</span>
     {live&&v.reference?<button className="reading-button ellip" data-testid="overlay-reference" title={v.reference.title} aria-expanded={detail} onClick={()=>showDetails(!detail)}>
       {detail?'Свернуть':v.reference.passages?.length?'Книга · ':'Справка · '}{!detail&&v.reference.title}
     </button>:live&&<span className={'ellip '+(v.context?'material':v.talking?'speaking':'')}>{v.context||(win?v.prefs.keys?'Ctrl+F7 пауза':'Звук Windows':mic)}</span>}
   </div>
   {live&&detail&&v.reference&&<section className="reading-note" data-testid="overlay-reading">
     <b>{v.reference.title} · на ПК</b>
     {v.reference.fact&&<p>{v.reference.fact}</p>}
     {v.reference.boundary&&<p>{v.reference.boundary}</p>}
     {v.reference.passages?.map(p=><p key={p.volume+'-'+p.page}><b>Том {p.volume} · с. {p.page}</b> {p.text}</p>)}
   </section>}
   {v.error&&<div className="alert">{v.error}</div>}
   {opts&&<div className="opts"><Range name="Видимость" min={.45} max={1} value={opacity} step={.01} fmt={Math.round(100*opacity)+'%'} onChange={n=>send('alpha',n)}/><Range name="Текст" min={13} max={25} value={scale} step={1} fmt={scale+' px'} onChange={n=>send('scale',n)}/></div>}
   {lines.length?<Lines lines={lines} mini thinking={v.thinking}/>:<div className="quiet">{live?v.mode==='check'?win?'Включите звук в другом приложении':'Включите звук на вкладке':quiet?'Жду новую подсказку':'Здесь появятся реплики и подсказки':phase[v.stage]}</div>}
   <footer><button title="Прозрачность и размер текста" onClick={()=>options(!opts)} className={opts?'tinted':''}>Аа</button>
    <button title={quiet?'Показать весь чат':'Только последняя подсказка'} aria-pressed={quiet} className={quiet?'tinted':''} onClick={()=>send('quiet',!quiet)}><MessagesSquare/></button>
    <button title="Выключить или включить голос" aria-pressed={v.prefs.mute} onClick={()=>send('mute')}>{v.prefs.mute?<VolumeX/>:<Volume2/>}</button>
    <button title="Приглушить на 3,8 секунды · F9" onClick={()=>send('cut')}><AudioLines/></button>
    <span className="grow"/>
    {(['listening','paused'].includes(v.stage)||win&&v.stage==='connecting')&&<button title={v.stage==='paused'?'Продолжить · Ctrl+F8':'Остановить прослушивание · Ctrl+F7'} onClick={()=>send('pause')}>{v.stage==='paused'?<Play/>:<Pause/>}</button>}
    {active(v.stage)&&<button className="danger" title="Завершить" onClick={()=>send('stop')}><Square fill="currentColor" size={14}/>Стоп</button>}
   </footer>
 </main>
}
