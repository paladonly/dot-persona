import React,{useEffect,useState} from 'react'
import {ArrowUpRight,BookOpen,BookOpenCheck,FolderOpen,LoaderCircle,Search} from 'lucide-react'
import {model as s,Toggle,Dialog} from './Common'
import {BankNote,LibraryInfo,packNames} from './types'
import {api} from './connection'

function visit(url:string){s.guard(()=>window.desktop.visit(url))}
export function BankSwitch({short=false}:{short?:boolean}){
 const b=s.status?.bank
 return <>
 {b?.state==='error'&&<small>Банк вопросов не загружен.</small>}
 {s.bankAvailable&&b?.pack&&<Toggle label={'Банк вопросов · '+packNames[b.pack]} disabled={s.active} on={s.prefs.rag}
     set={v=>s.setPrefs({rag:v})}
     blurb={short?b.questions+' вопросов · '+b.cards+' заметок':'Поиск на ПК. При совпадении короткий факт и его ограничения могут передаваться в OpenAI отдельно от резюме.'}/>}
 {s.pack==='1c'&&s.status?.book&&s.status.book.state!=='empty'&&<Toggle label="Книга 1С" disabled={s.active} on={s.prefs.book} set={v=>s.setPrefs({book:v})}
     blurb={s.status.book.state==='loading'?'Идёт подготовка. Отключите, чтобы начать без книги.':short?s.status.book.indexed+' стр. на этом ПК':'В OpenAI могут передаваться до двух подходящих фрагментов за один поиск. Резюме и полный текст книги в этот поиск не входят.'}/>}
 </>
}

function Entry({note}:{note:BankNote}){
 return <article className="bank-entry">
    <strong>{note.title}</strong>
    {note.fact&&<p>{note.fact}</p>}
    {note.boundary&&<p><b>{note.key==='register-pair'?'Вторая сторона':'Границы применения'}</b> · {note.boundary}</p>}
    {note.passages?.map(p=><div className="passage" key={p.volume+'-'+p.page}><b>Том {p.volume} · с. {p.page}</b><p>{p.text}</p></div>)}
    {note.url&&<div className="buttons wrap">
      <button className="link" onClick={()=>visit(note.url)}>Документация <ArrowUpRight/></button>
      {note.question&&<button className="link" onClick={()=>visit(note.question)}>Вопрос на GitHub <ArrowUpRight/></button>}
    </div>}
 </article>
}

export function BankAnswer(){
 const r=s.bankNote
 if(!r)return null
 return <details className="manual" data-testid="bank-note"><summary><BookOpen/>{r.note.passages?'Книга 1С':'Банк'} · {r.sent?'отправлено':'только на ПК'} · поиск {r.ms} мс</summary>
   <Entry note={r.note}/>
   <small>Время только на локальный поиск. Отправка не подтверждает, что модель использовала материал.</small>
 </details>
}

function BookProgress({lib}:{lib:LibraryInfo}){
 const {page=0,total=0,volume=1,volumes=1}=lib
 const amount=total?Math.min(.96,((volumes===1?0:volume-1)+page/total)/volumes*.96):lib.step==='indexing'?.98:0
 const label=page?'Том '+volume+' · страница '+page+' из '+total:
    lib.step==='checking'?'Проверяю файл…':lib.step==='unpacking'?'Открываю тома…':
    lib.step==='indexing'?'Строю индекс и проверяю поиск…':'Открываю индекс на этом компьютере…'
 return <><small>{label}</small><progress aria-label={label} value={amount||undefined} max={1}/></>
}

const example='Чем отличаются регистры накопления от регистров расчёта?'
function LocalSearch({bookOnly=false}:{bookOnly?:boolean}){
 const [query,change]=useState(bookOnly?example:''),[pending,wait]=useState(false)
 const [found,set]=useState<{hit:BankNote|null;ms:number}>()
 const book=bookOnly||s.bookEnabled
 const rag=!bookOnly&&(s.prefs.rag||!book)
 useEffect(()=>set(undefined),[book,rag,s.status?.book?.state])
 async function look(){
   if(!query.trim()||pending)return
   wait(true)
   try{set(await api('bankProbe',{q:query.trim(),book,rag}))}
   finally{wait(false)}
 }
 return <><form className="stack bank-test" onSubmit={e=>{e.preventDefault();s.guard(look)}}>
       <label className="field">{bookOnly?'Искать только в книге':'Проверить поиск без звонка'}
        <textarea value={query} onChange={e=>{change(e.target.value);set(undefined)}} disabled={pending} placeholder="Введите свой технический вопрос" rows={3} maxLength={700}/>
       </label>
       <button className="secondary" data-testid={bookOnly?'book-probe':'bank-probe'} disabled={pending||!query.trim()}><Search/>Найти на компьютере</button>
     </form>
     {found&&<div className="bank-result" data-testid={bookOnly?'book-result':'bank-result'}>
       <small>{found.hit?'Совпадение':'Нет уверенного совпадения'} · {found.ms} мс · без отправки в OpenAI</small>
       {found.hit&&<Entry note={found.hit}/>}
     </div>}</>
}

const pick=()=>s.guard(()=>window.desktop.pickBooks!())
const cancel=()=>s.guard(()=>api('bookCancel'))
export function BookBar(){
 const lib=s.status?.book
 const [show,open]=useState(false)
 if(!lib||!window.desktop.pickBooks||s.pack!=='1c'&&!lib.error&&(lib.state==='empty'||lib.reused))return null
 const busy=lib.state==='loading',ready=lib.state==='ready'
 const refs=lib.check?.map(r=>'т. '+r.volume+', с. '+r.page).join(' · ')
 const title=busy?'Готовлю книгу 1С':ready?'Книга 1С · '+lib.indexed?.toLocaleString('ru-RU')+' стр.':'Книга 1С'
 return <div className={'bookbar'+(ready&&s.bookEnabled?' enabled':'')} data-testid="book-bar">
    <span className="bookmark">{busy?<LoaderCircle className="spin"/>:ready?<BookOpenCheck/>:<BookOpen/>}</span>
    <div className="grow">
      <strong>{title}</strong>
      {busy?<BookProgress lib={lib}/>:<small>{lib.error?(ready?'Сохранён прежний индекс. ':'')+lib.error:!ready?'Выберите архив. Поиск настроится автоматически.':
           s.pack!=='1c'?'Для разговора выберите профиль 1С.':!s.prefs.book?'Поиск в разговоре отключён.':
           refs?'Регистры · '+refs:'Локальный поиск готов. Проверьте свой вопрос.'}</small>}
    </div>
    {busy?<button className="link" onClick={cancel}>Остановить</button>:
       !ready?<button className="secondary" data-testid="book-pick" onClick={pick}><FolderOpen size={16}/>Выбрать RAR</button>:
       <button className="secondary" data-testid="book-open" onClick={()=>open(true)}><Search size={16}/>Проверить</button>}
    {ready&&show&&<Dialog title="Поиск по книге 1С" close={()=>open(false)}>
      <p>Проверка идёт на этом компьютере, без подключения к OpenAI. Номера страниц указаны по PDF.</p>
      <LocalSearch bookOnly/>
      {s.pack==='1c'?<Toggle label="Использовать в разговоре" on={s.prefs.book} set={book=>s.setPrefs({book})}
         blurb="При совпадении в OpenAI могут уйти короткие выдержки из книги."/>:
         <button className="link" onClick={()=>{open(false);s.picker=true;s.notify(false)}}>Выбрать профиль 1С</button>}
      <button className="link" onClick={()=>{open(false);pick()}}>Выбрать другую книгу</button>
    </Dialog>}
 </div>
}

function Books(){
 const lib=s.status?.book
 if(!lib||!window.desktop.pickBooks)return null
 const busy=lib.state==='loading'
 return <section className="panel stack" data-testid="book-panel">
    <div className="split"><h2>Книга 1С</h2><BookOpen size={19}/></div>
    {busy?<><BookProgress lib={lib}/>
        <button className="secondary" onClick={cancel}>Остановить импорт</button></>:
       <>{lib.state==='ready'?<p>Томов · {lib.volumes}. В индексе {lib.indexed} из {lib.pages} страниц. Книгу можно подключить к разговору в профиле 1С.</p>:
       <p>Добавьте оба тома «Профессиональной разработки в системе 1С» одним архивом или выберите PDF вместе. Индекс хранится на этом компьютере отдельно от резюме.</p>}
       <div className="buttons wrap">
        <button className="secondary" data-testid="book-import" disabled={s.active} onClick={pick}>
         {lib.state==='ready'?'Заменить книгу':'Выбрать PDF, ZIP или RAR'}
        </button>
        {lib.state==='ready'&&<button className="link" disabled={s.active} onClick={()=>{if(confirm('Удалить локальный индекс книги? Исходные файлы сохранятся.'))s.guard(()=>api('bookForget'))}}>Удалить индекс</button>}
       </div>
       <small>При включённом поиске в OpenAI могут уйти короткие выдержки. Для проверки поиска ниже подключение к OpenAI не требуется.</small></>}
    {lib.error&&<div role="alert" className="alert">{lib.error}</div>}
 </section>
}

export function BankPanel(){
 const b=s.status?.bank
 if(!b||b.state==='loading')return null
 return <><Books/><section className="panel stack" data-testid="bank-panel">
   <div className="split"><h2>Банк вопросов</h2><span className={'chip '+(s.bankEnabled?'listening':'')}>{b.pack?packNames[b.pack]:'RAG'}</span></div>
   {b.state==='ready'?<>
     <p>{b.questions} вопросов · {b.cards} заметок. Локальный поиск выполняется параллельно с ответом. При слабом совпадении подсказка формируется без справки.</p>
     {s.bankAvailable?<BankSwitch/>:<small>Для звонка выберите профиль {b.pack&&packNames[b.pack]}. Сейчас работает только проверка поиска.</small>}
     <LocalSearch/>
     {b.source&&<button className="link" onClick={()=>visit(b.source!)}>Источник · {b.revision} <ArrowUpRight/></button>}
    </>:<p>{b.state==='error'?'Файл банка не прошёл проверку.':'Это ветка поискового движка без загруженного банка.'} Разговор доступен без поиска.</p>}
 </section></>
}
