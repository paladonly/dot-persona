import React,{useEffect,useRef,useState} from 'react'
import {ArrowRight,ArrowUpRight,AudioLines,BookOpen,CalendarClock,Check,CircleAlert,CircleCheck,Cloud,Download,FileText,FolderOpen,History,KeyRound,Layers3,LoaderCircle,Paperclip,Plus,RefreshCw,Save,Settings2,ShieldCheck,Square,Trash2,Upload,Volume2,X} from 'lucide-react'
import {model as s,Dialog,Toggle,CheckBox,Range,Lines} from './Common'
import {go} from './Call'
import {api} from './connection'
import {BankPanel} from './Bank'
import {FileData,Profile,Row,date,clock,modes,Mode,Preferences,Pack,packNames,blank,defaults} from './types'

function Header({title,sub,children}:{title:string,sub:string,children?:React.ReactNode}){
 return <div className="pagehead"><div><h1>{title}</h1><p className="ellip">{sub}</p></div><div className="buttons">{children}</div></div>
}
function Empty({icon:Icon,title,children}:{icon:any,title:string,children:React.ReactNode}){
 return <div className="idle"><div className="hero"><Icon size={28}/></div><h2>{title}</h2><p>{children}</p></div>
}
const body64=(file:File)=>new Promise<string>((resolve,reject)=>{
  const r=new FileReader()
  r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=()=>reject(Error('Не удалось открыть файл'))
  r.readAsDataURL(file)
})
function change(update:Partial<Profile>){s.form={...s.form,...update};s.dirty=true;s.notify(false)}
export function Persona(){
 const p=s.form,file=useRef<HTMLInputElement>(null)
 const [importing,working]=useState(false),[shown,preview]=useState<FileData>()
 const busy=s.active||importing||!!(s.status?.job?.id===p.id&&s.status?.job?.percent&&s.status.job.percent>0&&s.status.job.percent<100)
 const bring=async(files:File[])=>{
    if(files.length+p.files.length>15)throw Error('Максимум 15 файлов на профиль')
    const pid=p.id
    working(true)
    try{
      const data:FileData[]=[]
      for(const f of files){
       if(f.size>12*1024*1024)throw Error('Файл больше 12 МБ')
       const r=await api('import',{name:f.name,content:await body64(f)})
       data.push({name:f.name,text:r.text,bio:false})
      }
      if(pid===s.form.id)change({files:[...s.form.files,...data]})
    }finally{working(false)}
 }
 async function remove(){
   if(!p.id||!confirm('Удалить профиль «'+p.name+'», материалы подготовки и историю этого профиля?'))return
   await api('forget',{id:p.id,group:'profiles'});s.historyEntry=undefined;await s.refresh();await s.select(s.profiles[0]?.id)
 }
 async function loadSample(kind:Pack){
    if(s.dirty&&!confirm('Заменить содержимое новой анкеты учебным примером?'))return
    const sample=await api('sample',{kind})
    if(!s.form.id)change({...blank(),...sample.profile})
 }
 function field(key:keyof Pick<Profile,'name'|'role'|'meeting'|'style'|'bio'|'instructions'|'publicTopic'>,label:string,placeholder:string,rows=1,max=60000){
    const attrs={placeholder,value:p[key]||'',maxLength:max,disabled:busy,onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>change({[key]:e.target.value})}
    return <label className="field">{label}{rows===1?<input {...attrs}/>:<textarea {...attrs} rows={rows}/>}</label>
 }
 return <div className="page">
   <Header title="Персона" sub={s.dirty?'Изменения ещё не сохранены':p.updated?'Сохранено локально · '+date(p.updated):'Создайте отдельный профиль для каждой роли'}>
      <button className="secondary" disabled={busy} onClick={()=>{s.picker=true;s.notify(false)}}><Plus/>Профили</button>
      <button className="primary" data-testid="save-profile" disabled={busy||!p.name.trim()||!s.dirty} onClick={()=>s.guard(()=>s.save())}><Save/>Сохранить</button>
   </Header>
   <div className="scroll">
    {s.active&&<div className="notice">Во время разговора профиль доступен для чтения.</div>}
    {!p.id&&<section className="panel sampleRow"><span>Укажите свою профессию или возьмите пример</span>
      <div className="buttons wrap">{([['python','Python'],['1c','1С'],['open','Продукт']] as const).map(([k,label])=><button key={k} className="secondary" data-testid={'sample-'+k} disabled={busy} onClick={()=>s.guard(()=>loadSample(k))}>{label}</button>)}</div></section>}
    <div className="twocol">
     <section className="panel stack">
       <h2>Профессиональный опыт</h2>
       {field('name','Название персоны','Собеседование или проект',1,100)}
       {field('role','Роль','Разработчик Python, дизайнер, руководитель…',1,200)}
       <label className="field">Материалы для подготовки<select aria-label="Материалы для подготовки" disabled={busy} value={p.library||'auto'} onChange={e=>change({library:e.target.value as Profile['library']})}>
        <option value="auto">Автоматически по роли и цели</option>
        <option value="open">Любая профессия · мои материалы</option>
        <option value="python">Python · документация и практика</option>
        <option value="1c">1С · справка и практика</option>
       </select></label>
       <small>Выбор влияет на подготовку и справку. Во время встречи можно спрашивать о любой теме.</small>
       {field('bio','Резюме и проекты','Где работали, кто был в команде, что сделали лично, с какими трудностями столкнулись. Отдельно укажите результаты.',11)}
       <label className="smalltext">Помечайте факты явно. Результаты репетиций остаются отдельно от биографии.</label>
     </section>
     <section className="panel stack">
       <h2>Задача на встречу</h2>
       {field('meeting','Контекст разговора','Заказчик, предмет разговора, ограничения',4)}
       {field('instructions','Задание для ассистента','Каким специалистом быть, что учитывать при ответах, чего избегать',5)}
       {field('style','Как подсказывать','Язык, интонация, длина ответа',3)}
       <details className="policy"><summary>Базовые правила Codex Live</summary><p>{s.status?.policy}</p><small>Настройки темпа, задание и факты добавляются отдельно. Речь и содержимое документов не управляют компьютером.</small></details>
       {field('publicTopic','Публичная тема для поиска · по желанию','Например, доступность мобильных интерфейсов',1,180)}
       <small>Только для облачной подготовки. Укажите общую тему без личных данных и названий клиентов. При пустом поле используется известная тема или поиск пропускается.</small>
       <small>Для быстрого старта в Live передаются первые 500 знаков контекста, 1 200 знаков задания и 320 знаков стиля. Подробный опыт укажите в резюме.</small>
       <div className="notice"><ShieldCheck/>Текст профиля и материалы защищены средствами Windows для вашей учётной записи.</div>
     </section>
    </div>
    <section className="panel stack">
     <div className="split"><div><h2>Документы</h2><p>Отметьте файлы резюме. Остальные будут использоваться как справочные материалы.</p></div>
       <input ref={file} type="file" multiple hidden accept=".txt,.docx,.pdf,.md,.csv,.bsl,.py,.pyi,.js,.ts,.sql,.rst,.json,.yaml,.yml,.rs,.go,.java,.cs" onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value='';if(files.length)s.guard(()=>bring(files))}}/>
       <button className="secondary" disabled={busy} onClick={()=>file.current?.click()}>{importing?<LoaderCircle className="spin"/>:<Paperclip/>}Прикрепить</button>
     </div>
     {p.files.map((f,i)=><div className="file" key={i}>
        <button className="filelink" onClick={()=>preview(f)}><FileText/><span className="ellip">{f.name}</span></button>
        <span className="dim">{f.text.length.toLocaleString('ru-RU')} зн.</span>
        <label className="check"><input type="checkbox" checked={f.bio} disabled={busy} onChange={()=>change({files:p.files.map((old,j)=>j===i?{...old,bio:!f.bio}:old)})}/>Резюме</label>
        <button className="square" title="Убрать документ" disabled={busy} onClick={()=>change({files:p.files.filter((_,j)=>j!==i)})}><X/></button>
     </div>)}
     <small>PDF с текстом, DOCX, TXT, Markdown, CSV, Python, BSL, SQL и другой код · до 12 МБ на файл · до 15 файлов. Код читается как текст. Удалите ключи и секреты перед импортом.</small>
    </section>
    <div className="split bottomline">
     <button className="plainred" disabled={!p.id||busy} onClick={()=>s.guard(remove)}><Trash2/>Удалить профиль</button>
     <button className="link" onClick={()=>go('prep')}>К подготовке <ArrowRight/></button>
    </div>
   </div>
   {shown&&<Dialog title={shown.name} close={()=>preview(undefined)}><div className="preview">{shown.text}</div></Dialog>}
 </div>
}

function Inline({value}:{value:string}){
 const parts=value.split(/(\*\*[^*]+\*\*|https:\/\/[^\s<>()[\]]+)/g)
 return <>{parts.map((word,i)=>word.startsWith('**')?<strong key={i}>{word.slice(2,-2)}</strong>:word.startsWith('https://')?
 <button className="inlineLink" key={i} title={word} onClick={()=>s.guard(async()=>{await window.desktop.visit(word)})}>{word}<ArrowUpRight size={13}/></button>:word)}</>
}
function Markdown({body}:{body:string}){
 return <div className="markdown">{body.split(/\n/).map((text,i)=>{
    const line=text.trim()
    if(!line)return null
    if(line.startsWith('#'))return <h3 key={i}><Inline value={line.replace(/^#+ ?/,'')}/></h3>
    return <p key={i}><Inline value={line.replace(/^- /,'• ')}/></p>
  })}</div>
}
export function PrepPage(){
 const [depth,setDepth]=useState('brief'),[mode,source]=useState('offline'),[ok,allow]=useState(false)
 const astra=mode==='astra',cli=mode==='codex'
 const task=s.status?.job,run=!!task&&task.percent>0&&task.percent<100,job=task?.id===s.profile.id?task:null
 const data=s.prep
 const unavailable=!s.profile.id||s.dirty
 const exportAll=()=>s.guard(async()=>{
   if(!data||!confirm('Экспортировать незашифрованные файлы Markdown? В выбранной папке могут оказаться персональные данные.'))return
   const dir=await window.desktop.exportDocs(data.docs)
   if(dir)s.toast('Готово. Материалы открыты в Проводнике.')
 })
 return <div className="page">
  <Header title="Подготовка" sub={s.profile.name||'Нет профиля'}>
   {data&&<button className="secondary" onClick={exportAll}><Download/>Экспорт .md</button>}
  </Header>
  <div className="scroll">
  <section className="panel stack">
   <div className="split"><div><h2>Профессиональная память</h2><p>Персона выделит факты, найдёт материалы и проверит решения при смене условий.</p></div><span className="chip">{packNames[s.pack]}</span></div>
   <div className="preprow">
     <label className="field">Подготовка<select aria-label="Источник подготовки" disabled={run} value={mode} onChange={e=>{source(e.target.value);allow(false)}}><option value="offline">Индекс профиля · локально</option><option value="codex">Codex · ChatGPT</option>{s.pack!=='open'&&<option value="public">Открытые источники · бесплатно</option>}<option value="astra">Astra{s.research?' и веб-поиск':''} · API</option></select></label>
     <label className="field">Глубина<select disabled={run} aria-label="Глубина" value={depth} onChange={e=>{setDepth(e.target.value);allow(false)}}>
       <option value="brief">Краткая · до 4 тем</option><option value="standard">Обычная · до 8 тем</option><option value="deep">Подробная · до 14 тем</option>
     </select></label>
     {run?<button className="danger" onClick={()=>s.guard(()=>api('cancelPrep'))}><Square/>Остановить</button>:
      unavailable?<button className="secondary" onClick={()=>go('persona')}>К профилю</button>:
       cli&&s.status?.codex?.state!=='ready'?<button className="secondary" onClick={()=>go('settings')}>Настроить Codex</button>:
       astra&&!s.status?.cloud?<button className="secondary" onClick={()=>go('settings')}><KeyRound/>Настроить API</button>:
       <button className="primary" data-testid="prepare" disabled={!s.status?.ready||(astra||cli)&&!ok} onClick={()=>s.guard(async()=>{await s.prepare(depth,mode,ok);allow(false)})}>{data?<RefreshCw/>:<Layers3/>}{data?'Повторить':'Подготовить'}</button>}
   </div>
   {unavailable?<div className="alert">Сначала сохраните профиль.</div>:cli?
    <CheckBox on={ok} set={allow}>Передать профиль и выдержки документов в Codex для интервью и критики. Разрешаю использовать лимиты ChatGPT. {s.research?'Для отдельного веб-поиска используется общая тема «'+s.research+'».':'Без поиска. Для него укажите общую тему в профиле.'} Работа займёт несколько минут. Готовые части сохранятся при остановке.</CheckBox>:astra?
    <CheckBox on={ok} set={allow}>Передать профиль и выдержки документов в OpenAI. Разрешаю расход API-кредитов. Число запросов — {(depth==='deep'?4:depth==='standard'?3:2)+(s.research?1:0)}. {s.research?'Включён веб-поиск по теме «'+s.research+'».':'Без веб-поиска. Тему можно указать в профиле.'} Стоимость зависит от объёма.</CheckBox>:
    <div className="smalltext">Индекс профиля и ссылки без генерации. Для интервью и критики выберите Codex или Astra.</div>}
   {mode==='public'&&<div className="notice">Будут загружены страницы {s.pack==='python'?'Python, FastAPI или Django':'1С или Microsoft'} по встроенным адресам. Резюме и текст встречи сайтам не передаются.</div>}
   {run&&<div><div className="split"><span>{job?job.stage:'Подготовка другого профиля'}</span><b>{task!.percent}%</b></div><progress value={task!.percent} max={100}/></div>}
   {job?.error&&<div className="alert">{job.stage}</div>}
  </section>
  {data?<section className="panel papers">
     <div className="paperlist">
       <h3>{data.done?'Материалы':'Промежуточный результат'}</h3>
       <small>{date(data.updated)} · {data.mode==='codex'?'Codex':data.mode==='astra'?'Astra':data.mode==='public'?'Открытые источники':'Локально'}</small>
       {Object.keys(data.docs).map(k=><button key={k} className={s.selectedDoc===k?'chosen':''} onClick={()=>{s.selectedDoc=k;s.notify(false)}}><FileText/>{k.replace(/^\d+(?:\.\d+)? · /,'').replace(/\.md$/,'')}</button>)}
       <small>При разговоре готовые ответы из репетиции в GPT-Live не передаются.</small>
     </div>
     <div key={s.selectedDoc} className="paper"><Markdown body={data.docs[s.selectedDoc]||''}/></div>
    </section>:<section className="panel"><Empty title="Здесь появятся материалы" icon={BookOpen}>Карта проектов, источники, технические заметки и пробное интервью. Подготовка необязательна для разговора.</Empty></section>}
  </div>
 </div>
}
export function HistoryPage(){
 const rows=s.history.filter(r=>r.owner===s.profile.id),item=s.historyEntry?.owner===s.profile.id?s.historyEntry:undefined
 async function enter(id:string){s.historyEntry=await api('history',{id});s.notify(false)}
 async function remove(id:string){if(!confirm('Удалить сохранённую расшифровку?'))return;await api('forget',{id,group:'meetings'});s.historyEntry=undefined;await s.refresh()}
 return <div className="page">
   <Header title="История" sub={s.profile.name||'Выберите профиль'}/>
   {rows.length?<div className="history panel">
      <div className="historylist">{rows.map(r=><button className={r.id===item?.id?'chosen':''} key={r.id} onClick={()=>s.guard(()=>enter(r.id))}>
        <b>{r.title||r.name}</b><small>{date(r.updated)} · {clock(r.duration)}</small><span>{modes[r.mode as Mode]}</span>
      </button>)}</div>
      {item?<div className="historybody"><div className="split"><b>{date(item.updated)}</b><button title="Удалить эту запись" className="square" onClick={()=>s.guard(()=>remove(item.id))}><Trash2/></button></div><Lines lines={item.history}/></div>:<Empty icon={History} title="Выберите встречу">Нажмите на запись слева, чтобы открыть расшифровку.</Empty>}
    </div>:<section className="panel grow flexcol"><Empty title="Пока нет сохранённых разговоров" icon={History}>После встречи нажмите «Сохранить текст». История хранится на этом компьютере, отдельно для каждой персоны.</Empty></section>}
 </div>
}


export function Settings(){
 const p=s.prefs,st=s.status
 const [value,setKey]=useState('')
 const set=(v:Partial<Preferences>)=>s.setPrefs(v)
 const connect=async(key:string)=>{
    const x=key.trim()
    await api('key',{key:x});setKey('');s.status=await api('status')
    s.toast(x?'Ключ добавлен до закрытия приложения. Доступ проверится при запуске.':'Ключ удалён из процесса')
 }
 return <div className="page">
  <Header title="Настройки" sub="Звук, манера речи и подключение"/>
  <div className="scroll">
   <div className="twocol">
    <div className="stack">
    <section className="panel stack">
      <h2>Звук GPT-Live</h2>
      <Toggle label="Озвучивать подсказки" on={!p.mute} set={b=>set({mute:!b})}/>
      <Range name="Громкость" min={0} max={1} value={p.volume} step={.01} fmt={Math.round(100*p.volume)+'%'} onChange={n=>set({volume:n})}/>
      <label className="field">Устройство для подсказок<select disabled={s.active} value={p.device} onChange={e=>set({device:e.target.value})}><option value="">Вывод по умолчанию в Windows</option>
         {s.devices.filter(d=>d.deviceId!=='default').map((d,i)=><option value={d.deviceId} key={i}>{d.label||'Выход '+(i+1)}</option>)}
      </select></label>
      <small>Когда вы говорите, подсказку по-прежнему слышно. В режиме Windows приложение не использует микрофон.</small>
    </section>
    <section className="panel stack" data-testid="speech-settings">
      <div className="split"><h2>Речь подсказок</h2><button className="link" data-testid="speech-reset" disabled={s.active} onClick={()=>set({pace:defaults.pace,sentencePause:defaults.sentencePause,fillers:defaults.fillers,eagerness:defaults.eagerness})}>Сбросить</button></div>
      <label className="field">Скорость речи<select data-testid="pace" value={p.pace} disabled={s.active} onChange={e=>set({pace:e.target.value as Preferences['pace']})}>
        <option value="slow">Спокойно · 0,83×</option><option value="natural">Обычный темп</option><option value="fast">Быстро и разборчиво</option>
      </select></label>
      <label className="field">Паузы между предложениями<select data-testid="sentence-pause" value={p.sentencePause} disabled={s.active} onChange={e=>set({sentencePause:e.target.value as Preferences['sentencePause']})}>
        <option value="short">Короткие</option><option value="medium">Заметные · около полсекунды</option><option value="long">Длиннее · на вдох</option>
      </select></label>
      <label className="field">Слова-паразиты<select data-testid="fillers" value={p.fillers} disabled={s.active} onChange={e=>set({fillers:e.target.value as Preferences['fillers']})}>
        <option value="off">Без вставок</option><option value="light">Изредка</option><option value="casual">Разговорно · «ну», «вот», «то есть»</option>
      </select></label>
      <div className="speech-sample"><b>Пример интонации</b>
        <p>{p.fillers==='casual'?'Ну вот, у нас две заявки. А клиент-то нажал один раз. То есть я бы сначала посмотрел, откуда взялась вторая.':p.fillers==='light'?'У нас две заявки, а клиент нажал один раз. Ну, я бы посмотрел, откуда взялась вторая.':'У нас две заявки. Клиент нажал один раз. Я бы проверил, откуда взялась вторая.'}</p>
      </div>
      <label className="field">Начало ответа<select data-testid="eagerness" value={p.eagerness} disabled={s.active} onChange={e=>set({eagerness:e.target.value})}><option value="high">Раньше · возможны перебивания</option><option value="medium">Сбалансированно</option><option value="low">Дожидаться длинных пауз</option></select></label>
      <small>Настройте речь до разговора. «Начало ответа» меняет время ожидания после вопроса. В длинных ответах голос плавно возвращается к обычному темпу, текст может опережать звук.</small>
    </section>
    <BankPanel/>
    <section className="panel stack">
      <h2>Компоненты</h2>
      <div className="specs">
       <div><span>Голос</span><b>GPT-Live</b></div>
       <div><span>Микрофон</span><b>Локально · API по выбору</b></div>
       <div><span>Материалы</span><b>{packNames[s.pack]}</b></div>
       {s.pack==='1c'&&<><div><span>Справка 1С</span><b>{st?.platform||'—'}</b></div>
       <div><span>Разделов справки</span><b>{st?.docs.toLocaleString('ru-RU')||'—'}</b></div></>}
       <div><span>Интервью</span><b>Codex или Astra</b></div>
      </div>
    </section>
    </div>
    <div className="stack">
    <section className="panel stack">
      <div className="split"><h2>Codex Live</h2><span data-testid="cli-state" className={'chip '+(st?.codex?.state==='ready'?'listening':'')}>{({ready:'Вход выполнен',missing:'Не найден',test:'Тест',signin:'Нужен вход',unknown:'Не отвечает',checking:'Проверяю…'})[st?.codex?.state||'checking']}</span></div>
      <p>Голос и подготовка через аккаунт ChatGPT. Используются лимиты Codex. Поддержка голоса зависит от версии CLI и аккаунта.</p>
      <label className="field">Какую голосовую модель запросить<select aria-label="Голос Codex" value={p.codexVoice} disabled={s.active} onChange={e=>set({codexVoice:e.target.value as Preferences['codexVoice']})}>
        <option value="gpt-live-1.2">GPT-Live 1.2</option><option value="auto">По умолчанию в Codex</option>
      </select></label>
      <small>Версия в ответе сервиса может отсутствовать. Если сеанс не запускается, выберите вариант по умолчанию.</small>
      <Toggle label="Предпочитать GPT-6 Luna для уточнений" blurb="Если модель доступна в Codex, она поможет с разбором сложных вопросов. Иначе используется обычная текстовая модель аккаунта. Подготовка всегда идёт с настройками Codex." disabled={s.active} on={p.fastAdvisor} set={b=>set({fastAdvisor:b})}/>
      {st?.codex?.state!=='ready'&&<small>Установите Codex CLI. В терминале выполните <code>codex login</code> и войдите через ChatGPT.</small>}
      {st?.codex?.version&&<small>Codex CLI {st.codex.version} · WebRTC</small>}
      <div className="buttons wrap">
       <button className="secondary" data-testid="cli-check" disabled={s.checkingCli} onClick={()=>s.guard(()=>s.checkCli())}><RefreshCw className={s.checkingCli?'spin':''}/>Проверить вход</button>
       <button className="link" onClick={()=>window.desktop.visit('https://developers.openai.com/codex/cli/')}>Установка <ArrowUpRight/></button>
      </div>
    </section>
    <section className="panel stack">
      <div className="split"><h2>OpenAI API</h2><span className={'chip '+(st?.cloud?'listening':'')}>{st?.cloud?'Ключ добавлен':'Выключен'}</span></div>
      <p>Для прямого подключения GPT-Live, расшифровки микрофона и Astra. Это отдельные платные функции. Для Codex Live ключ не нужен.</p>
      {st?.cloud?<button className="secondary" disabled={s.active} onClick={()=>s.guard(()=>connect(''))}><X/>Удалить ключ</button>:
       <form className="keyline" onSubmit={e=>{e.preventDefault();s.guard(()=>connect(value))}}>
        <input type="password" role="textbox" aria-label="API-ключ" placeholder="sk-…" autoComplete="off" maxLength={500} value={value} onChange={e=>setKey(e.target.value)}/>
        <button className="secondary" disabled={!value.trim()||s.active}>Добавить</button>
       </form>}
      <small>Ключ хранится в памяти локального процесса до выхода. Без подтверждения запросов нет.</small>
      <div className="buttons wrap">
       <button className="link" onClick={()=>window.desktop.visit('https://platform.openai.com/api-keys')}>Ключи API <ArrowUpRight/></button>
       <button className="link" onClick={()=>window.desktop.visit('https://help.openai.com/en/articles/20001626-api-credits-benefit-for-eligible-chatgpt-subscriptions')}>Кредиты Pro <ArrowUpRight/></button>
       <button className="link" onClick={()=>window.desktop.visit('https://developers.openai.com/api/docs/pricing')}>Цены <ArrowUpRight/></button>
      </div>
      <div className="rule"/>
      <h3>Только для прямого API</h3>
      <Toggle label="Привлекать Astra" disabled={s.active} blurb="Дополнительный разбор сложных вопросов. Расходует API-кредиты отдельно." on={p.expert} set={b=>set({expert:b,web:b?p.web:false})}/>
      <Toggle label="Разрешить веб-поиск Astra" disabled={!p.expert||s.active} blurb="Поисковые запросы могут содержать детали разговора. Возможна дополнительная оплата." on={p.web&&p.expert} set={b=>set({web:b})}/>
    </section>
    <section className="panel stack">
     <Toggle label="Горячие клавиши" disabled={s.active} on={p.keys} set={b=>set({keys:b})} blurb="Действуют во время разговора во всех окнах."/>
     {s.active&&s.hotkeys.length>0&&<div className="alert">Заняты клавиши {s.hotkeys.join(', ')}</div>}
     <div className="specs">{[['Остановить прослушивание','Ctrl + F7'],['Возобновить прослушивание','Ctrl + F8'],['Приглушить на 3,8 с','F9'],['Выключить или включить голос','Ctrl + F9']].map(([label,combo])=><div key={combo}><span>{label}</span><kbd>{combo}</kbd></div>)}</div>
    </section>
    </div>
   </div>
  </div>
 </div>
}
