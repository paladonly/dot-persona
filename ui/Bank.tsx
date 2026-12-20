import React,{useState} from 'react'
import {ArrowUpRight,BookOpen,Search} from 'lucide-react'
import {model as s,Toggle} from './Common'
import {BankNote,packNames} from './types'
import {api} from './connection'

function visit(url:string){s.guard(()=>window.desktop.visit(url))}
export function BankSwitch({short=false}:{short?:boolean}){
 const b=s.status?.bank
 if(!b||b.state==='loading')return null
 if(b.state==='error')return <small>Банк не загружен. Голос работает без него.</small>
 if(!s.bankAvailable||!b.pack)return null
 return <Toggle label={'Банк вопросов · '+packNames[b.pack]} disabled={s.active} on={s.prefs.rag}
     set={v=>s.setPrefs({rag:v})}
     blurb={short?b.questions+' вопросов · '+b.cards+' заметок':'Поиск на ПК. При совпадении короткий факт и его ограничения могут передаваться в OpenAI отдельно от резюме.'}/>
}

function Entry({note}:{note:BankNote}){
 return <article className="bank-entry">
    <strong>{note.title}</strong>
    <p>{note.fact}</p><p><b>Границы применения</b> · {note.boundary}</p>
    <div className="buttons wrap">
      <button className="link" onClick={()=>visit(note.url)}>Документация <ArrowUpRight/></button>
      {note.question&&<button className="link" onClick={()=>visit(note.question)}>Вопрос на GitHub <ArrowUpRight/></button>}
    </div>
 </article>
}

export function BankAnswer(){
 const r=s.bankNote
 if(!r)return null
 return <details className="manual" data-testid="bank-note"><summary><BookOpen/>Банк · {r.sent?'отправлено':'только на ПК'} · поиск {r.ms} мс</summary>
   <Entry note={r.note}/>
   <small>Время только на локальный поиск. Отправка не подтверждает, что модель использовала материал.</small>
 </details>
}

export function BankPanel(){
 const b=s.status?.bank
 const [query,change]=useState(''),[pending,wait]=useState(false)
 const [found,set]=useState<{hit:BankNote|null;ms:number}>()
 if(!b||b.state==='loading')return null
 async function look(){
   if(!query.trim()||pending)return
   wait(true)
   try{set(await api('bankProbe',{q:query.trim()}))}
   finally{wait(false)}
 }
 return <section className="panel stack" data-testid="bank-panel">
   <div className="split"><h2>Банк вопросов</h2><span className={'chip '+(s.bankEnabled?'listening':'')}>{b.pack?packNames[b.pack]:'RAG'}</span></div>
   {b.state==='ready'?<>
     <p>{b.questions} вопросов · {b.cards} заметок. Локальный поиск выполняется параллельно с ответом. При слабом совпадении подсказка формируется без справки.</p>
     {s.bankAvailable?<BankSwitch/>:<small>Для звонка выберите профиль {b.pack&&packNames[b.pack]}. Сейчас работает только проверка поиска.</small>}
     <form className="stack bank-test" onSubmit={e=>{e.preventDefault();s.guard(look)}}>
       <label className="field">Проверить поиск без звонка
        <textarea value={query} onChange={e=>{change(e.target.value);set(undefined)}} disabled={pending} placeholder="Введите свой технический вопрос" rows={3} maxLength={700}/>
       </label>
       <button className="secondary" data-testid="bank-probe" disabled={pending||!query.trim()}><Search/>Найти на компьютере</button>
     </form>
     {found&&<div className="bank-result" data-testid="bank-result">
       <small>{found.hit?'Совпадение':'Нет уверенного совпадения'} · {found.ms} мс · без отправки в OpenAI</small>
       {found.hit&&<Entry note={found.hit}/>}
     </div>}
     {b.source&&<button className="link" onClick={()=>visit(b.source!)}>Источник · {b.revision} <ArrowUpRight/></button>}
    </>:<p>{b.state==='error'?'Файл банка не прошёл проверку.':'Это ветка поискового движка без загруженного банка.'} Разговор доступен без поиска.</p>}
 </section>
}
