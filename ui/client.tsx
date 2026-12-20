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
import {packNames} from './types'

const navigation=[
 ['call','Разговор',AudioLines],['persona','Персона',UserRound],['prep','Подготовка',Layers3],['history','История',History],['settings','Настройки',Settings2]
] as const
const initials=(name:string)=>name.startsWith('Пример · ')?({'Пример · 1С':'1С','Пример · Python':'Py','Пример · Продукт':'PM'} as Record<string,string>)[name]||name[0]:name[0]
function Profiles(){
 function pick(id?:string){
    if(s.dirty&&!confirm('Оставить несохранённые изменения и сменить профиль?'))return
    if(s.lines.length&&!s.stored&&!confirm('Очистить несохранённый разговор при смене профиля?'))return
    s.guard(async()=>{await s.select(id);if(!id){s.page='persona';s.notify(false)}})
 }
 return <Dialog title="Профили" close={()=>{s.picker=false;s.notify(false)}}>
    <div className="profiles">{s.profiles.map(p=><button key={p.id} onClick={()=>pick(p.id)} className={p.id===s.profile.id?'chosen':''}>
      <div className="avatar">{initials(p.name)}</div>
      <div className="grow"><b className="ellip">{p.name}</b><span className="dim ellip">{p.role}</span></div>
      {p.id===s.profile.id&&<CircleCheck size={18}/>}
    </button>)}</div>
    <button className="primary full" onClick={()=>pick()}><Plus/>Создать персону</button></Dialog>
}
function Nav(){
 function nav(key:Page){s.page=key;s.notify(false)}
 const ready=s.status?.ready,cli=s.prefs.provider==='codex',connected=cli?s.status?.codex?.state==='ready':s.status?.cloud
 return <aside className="nav">
    <div className="brand"><Icon size={34}/>Dot Persona</div>
    <button data-testid="profiles" className="profile" onClick={()=>{s.picker=true;s.notify(false)}} disabled={!s.launched||s.active} title={s.active?'Во время разговора персона закреплена':'Выбрать или добавить профиль'}>
      <div className="avatar">{initials(s.profile.name)||<ScanFace/>}</div>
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
    <div className="process"><span>{ready?<i className={'dot '+(connected?'':'warn')}/>:<LoaderCircle className="spin"/>}{ready?cli?connected?'Codex · ChatGPT':s.status?.codex?.state==='checking'?'Проверяю Codex…':'Настроить Codex':connected?'Ключ OpenAI добавлен':'API не подключён':'Запуск…'}</span>
      <small>{ready?s.pack==='1c'&&s.status?.docs?'Справка 1С · '+s.status.docs.toLocaleString('ru-RU'):'Материалы · '+packNames[s.pack]:'Подготавливаю звук и поиск'}</small>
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
      {s.page==='call'?<Call/>:s.page==='persona'?<Persona key={s.profile.id}/>:s.page==='prep'?<PrepPage key={s.profile.id}/>:s.page==='history'?<HistoryPage/>:<Settings/>}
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
