import React,{useEffect,useSyncExternalStore} from 'react'
import {createRoot} from 'react-dom/client'
import '@fontsource-variable/manrope'
import './style.css'
import {AudioLines,BookOpen,ChevronsUpDown,CircleCheck,History,Layers3,LoaderCircle,Plus,Settings2,UserRound,X,TriangleAlert,ScanFace} from 'lucide-react'
import {Page} from './state'
import {model as s,Dialog,Icon} from './Common'
import {Call,Consent} from './Call'
import {Persona,PrepPage,HistoryPage,Settings} from './Pages'
import {Overlay} from './Overlay'

const navigation=[
 ['call','Разговор',AudioLines],['persona','Персона',UserRound],['prep','Подготовка',Layers3],['history','История',History],['settings','Настройки',Settings2]
] as const
function Profiles(){
 function pick(id?:string){
    if(s.dirty&&!confirm('Оставить несохранённые изменения и сменить профиль?'))return
    if(s.lines.length&&!s.stored&&!confirm('Очистить несохранённый разговор при смене профиля?'))return
    s.guard(async()=>{await s.select(id);if(!id){s.page='persona';s.notify(false)}})
 }
 return <Dialog title="Профили" close={()=>{s.picker=false;s.notify(false)}}>
    <div className="profiles">{s.profiles.map(p=><button key={p.id} onClick={()=>pick(p.id)} className={p.id===s.profile.id?'chosen':''}>
      <div className="avatar">{p.name[0]}</div>
      <div className="grow"><b className="ellip">{p.name}</b><span className="dim ellip">{p.role}</span></div>
      {p.id===s.profile.id&&<CircleCheck size={18}/>}
    </button>)}</div>
    <button className="primary full" onClick={()=>pick()}><Plus/>Создать персону</button></Dialog>
}
function Nav(){
 function nav(key:Page){s.page=key;s.notify(false)}
 const ready=s.status?.ready
 return <aside className="nav">
    <div className="brand"><Icon size={34}/>Dot Persona</div>
    <button data-testid="profiles" className="profile" onClick={()=>{s.picker=true;s.notify(false)}} disabled={s.active} title={s.active?'Во время разговора персона закреплена':'Выбрать или добавить профиль'}>
      <div className="avatar">{s.profile.name[0]||<ScanFace/>}</div>
      <div className="grow"><b className="ellip">{s.profile.name||'Новая персона'}</b><span className="ellip">{s.dirty?'Есть изменения':s.profile.role||'Настройте профиль'}</span></div>
      <ChevronsUpDown size={15}/>
    </button>
    <nav>{navigation.map(([key,label,Icon])=><button data-testid={'nav-'+key} key={key} className={'navitem '+(s.page===key?'current':'')} aria-current={s.page===key?'page':undefined} onClick={()=>nav(key)}>
       <Icon/>{label}
       {key==='call'&&s.active&&<i className="dot"/>}
       {key==='persona'&&s.dirty&&<i className="dot warn"/>}
       {key==='prep'&&s.status?.job&&s.status.job.percent>0&&s.status.job.percent<100&&<LoaderCircle className="spin"/>}
    </button>)}</nav>
    <button className="navitem help" onClick={()=>s.guard(()=>window.desktop.help())}><BookOpen/>Как пользоваться</button>
    <div className="process"><span>{ready?<i className={'dot '+(s.status?.asr?'':'warn')}/>:<LoaderCircle className="spin"/>}{ready?s.status?.asr?'Распознавание готово':'Нет распознавания':'Загрузка моделей'}</span>
      <small>{ready?s.status?.docs?'Справка 1С · '+s.status.docs.toLocaleString('ru-RU'):'Справка 1С не найдена':'Подготавливаю звук и поиск'}</small>
    </div>
 </aside>
}
function App(){
 const rev=useSyncExternalStore(s.sub,s.snapshot)
 useEffect(()=>{s.guard(()=>s.init())},[])
 return <div className="app">
   <div className="titlebar" aria-hidden="true"/>
   <div className="shell">
    <Nav/>
    <main className="workspace">
      {s.page==='call'?<Call/>:s.page==='persona'?<Persona/>:s.page==='prep'?<PrepPage/>:s.page==='history'?<HistoryPage/>:<Settings/>}
      {s.page!=='call'&&s.active&&<button className="return" onClick={()=>{s.page='call';s.notify(false)}}><AudioLines/>К разговору</button>}
    </main>
   </div>
   {s.notice&&<div role="status" className={'toast'+(s.err?' error':'')}>{s.err?<TriangleAlert/>:<CircleCheck/>}<span>{s.notice}</span><button aria-label="Закрыть сообщение" onClick={()=>{s.notice='';s.notify(false)}}><X size={15}/></button></div>}
   {s.picker&&<Profiles/>}{s.connectDialog&&<Consent/>}
 </div>
}
const overlay=new URLSearchParams(location.search).get('view')==='overlay'
if(overlay)document.body.classList.add('pip')
createRoot(document.getElementById('root')!).render(overlay?<Overlay/>:<App/>)
