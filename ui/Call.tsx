import React,{useEffect,useRef,useState} from 'react'
import {ArrowRight,ArrowUp,AudioLines,BookOpen,Bookmark,Check,ChevronDown,ChevronRight,Cloud,Headphones,Info,Laptop,LoaderCircle,Mic,MonitorUp,PanelTop,Pause,PictureInPicture2,Play,RotateCcw,ShieldCheck,SkipForward,Square,Volume2,VolumeX,WandSparkles,X} from 'lucide-react'
import {model as s,Dialog,Toggle,CheckBox,Range,Wave,Channels,Lines} from './Common'
import {Mode,clock,modes,phase} from './types'
import {Page} from './state'

export function go(key:Page){s.page=key;s.notify(false)}
function choose(m:Mode){s.chosen=m;s.notify(false)}
function connect(){
 if(s.dirty||!s.profile.id){go('persona');s.toast('Сначала сохраните профиль',true);return}
 if(s.chosen==='live'&&!s.status?.cloud){go('settings');return}
 s.connectDialog=true;s.billing=false;s.agreed=false;s.notify(false)
}
export function Consent(){
 const live=s.chosen==='live',p=s.prefs
 const close=()=>{if(!s.pending){s.connectDialog=false;s.notify(false)}}
 return <Dialog title={live?'Подключить GPT-Live':'Подключить вкладку'} close={close}>
   <p>Откроется страница в браузере. Выберите вкладку со звонком и включите передачу звука вкладки. Используйте наушники, чтобы подсказки не услышали участники.</p>
   <div className="notice"><Headphones/><span>{live?'Звук собеседника идёт в OpenAI. Микрофон распознаётся локально. При включённой памяти текст ваших реплик может передаваться как контекст.':'Два независимых канала для голосов. Обработка выполняется на компьютере. Аудио встречи не сохраняется.'}</span></div>
   <Toggle label="Память персоны" on={p.recall} set={b=>s.setPrefs({recall:b})} blurb={p.recall?'Использовать данные профиля и ваши реплики из сохранённых встреч.':'Только текущий разговор и общие инструкции.'}/>
   {!live&&<Toggle label="Озвучивать начало черновика" on={p.draftVoice} set={b=>s.setPrefs({draftVoice:b})} blurb="Ответы по точным фактам и справке озвучиваются сразу. На других вопросах локальная модель пишет черновик, он может содержать ошибки."/>}
   {live&&<>
     <p className="smalltext">В OpenAI отправляются инструкции и стиль. {p.recall&&'Также передаются роль, цель и релевантные факты профиля.'} {p.expert&&'Включена помощь Astra. '+(p.web?'Разрешён веб-поиск.':'')}</p>
     <Range name="Завершить через" value={p.minutes} min={1} max={60} step={1} onChange={n=>s.setPrefs({minutes:n})} fmt={p.minutes+' мин'}/>
     <p className="smalltext">Ориентир за {p.minutes} мин активного аудио — { (p.minutes*.05).toFixed(2) } $ по ставке 0,05 $/мин. В ожидании — 0,02 $/мин. Оплата дополнительных запросов отдельно. <button className="link" onClick={()=>window.desktop.visit('https://developers.openai.com/api/docs/pricing')}>Сверить тариф</button></p>
     <CheckBox on={s.billing} set={b=>{s.billing=b;s.notify(false)}}>Разрешаю расход API-кредитов на этот сеанс{p.expert?' и дополнительные запросы Astra':''}. При исчерпании кредитов возможна оплата. Лимит времени не ограничивает сумму списания.</CheckBox>
   </>}
   <CheckBox on={s.agreed} set={b=>{s.agreed=b;s.notify(false)}}>Участники заранее согласовали захват речи и {live?'обработку в OpenAI':'локальную обработку'}.</CheckBox>
   <div className="buttons end"><button className="secondary" onClick={close}>Отмена</button><button data-testid="start-capture" disabled={!s.agreed||live&&!s.billing||s.pending} className="primary" onClick={()=>s.guard(()=>s.begin(s.chosen))}>Выбрать вкладку <ArrowRight/></button></div>
 </Dialog>
}
function TalkForm(){
 const [question,set]=useState('')
 const available=s.status?.ready&&!s.pending&&s.stage!=='paused'&&!!s.profile.id
 return <form className="ask" onSubmit={e=>{e.preventDefault();if(!available||!question.trim())return;s.ask(question);set('')}}>
  <input aria-label="Вопрос для репетиции" maxLength={900} placeholder="Или напишите вопрос для репетиции…" value={question} onChange={e=>set(e.target.value)}/>
  <button title="Отправить" type="submit" className="primary" disabled={!available||!question.trim()}><ArrowUp size={19}/></button>
 </form>
}
function Idle(){
 return <div className="idle">
   <Wave level={Math.max(...s.levels)}/>
   {s.stage==='pairing'?<>
     <h2>Выберите вкладку звонка</h2>
     <p>В браузере нажмите «Выбрать вкладку» и разрешите доступ к её звуку. Ссылка действует три минуты.</p>
     <button className="secondary" onClick={()=>s.guard(()=>s.copyPair())}>Новая ссылка для другого браузера</button>
    </>:s.stage==='connecting'?<>
     <h2>Подключаю GPT-Live…</h2><p>Дождитесь статуса «Слушаю» перед началом разговора.</p>
    </>:s.active?<>
     <h2>{s.stage==='paused'?'Звук на паузе':s.mode==='demo'?'Слушаю пример':'Слушаю собеседника'}</h2>
     <p>{s.stage==='paused'?'Нажмите «Продолжить», чтобы вернуться к разговору.':'Здесь появятся расшифровка и подсказки.'}</p>
    </>:<>
     <h2>Проверим на примере?</h2>
     <p>{s.pack==='1c'?'Обсудите нагрузку на интернет-магазин и хранение фотографий.':s.pack==='python'?'Вопросы о вашем проекте, Python, блокировках и производительности.':'Вопросы о вашем опыте, принятых решениях и смене условий.'}</p>
     <button className="secondary soft" data-testid="demo" disabled={!s.profile.id||!s.status?.ready||s.pending||!s.status?.voice||!s.status?.asr} onClick={()=>s.guard(()=>s.begin('demo'))}><Play size={16} fill="currentColor"/>{s.status?.ready?'Запустить пример':'Загружаю модели…'}</button>
     <small>Без микрофона и API · можно сменить профиль</small>
     <button className="link" onClick={()=>{s.picker=true;s.notify(false)}}>Выбрать профессию или создать свою</button>
    </>}
 </div>
}
function Tools(){
 return <div className="toolbar">
    {s.active&&s.mode!=='live'&&<>
     {s.mode==='demo'&&<button className="action" data-testid="next" title="Следующий вопрос" onClick={()=>s.act('next')}><SkipForward/>Следующий</button>}
     <button className="action" title="Дополнить локальной моделью" disabled={!s.lastTurn||!s.status?.llm||s.thinking||s.stage==='paused'} onClick={()=>s.act('expand')}><WandSparkles/>Подробнее</button>
    </>}
    {s.stage==='ended'&&<button data-testid="save-meeting" className="action" disabled={s.stored||s.saving} onClick={()=>s.guard(()=>s.storeHistory())}>{s.stored?<Check/>:<Bookmark/>}{s.stored?'Сохранено':'Сохранить текст'}</button>}
    <span className="grow"/>
    <button className="square" title="Прервать подсказку · F9" onClick={()=>s.act('cut')}><AudioLines/></button>
    <button className="square" disabled={s.prefs.mute} title="Повторить последнюю подсказку · F10" onClick={()=>s.act('replay')}><RotateCcw/></button>
    <button className="square" title={s.prefs.mute?'Включить голос':'Выключить голос'} onClick={()=>s.act('mute')}>{s.prefs.mute?<VolumeX/>:<Volume2/>}</button>
 </div>
}
function Rail(){
 const p=s.prefs,live=(s.active?s.mode:s.chosen)==='live'
 return <aside className="rail">
  {!s.active?<section className="panel">
    <h3>Режим разговора</h3>
    <div className="switcher">
     <button data-testid="offline" className={live?'':'selected'} onClick={()=>choose('local')}><Laptop/>Локально</button>
     <button data-testid="online" className={live?'selected':''} onClick={()=>choose('live')}><Cloud/>GPT-Live</button>
    </div>
    <p>{live?'Голосовая модель OpenAI. Расходует API-кредиты.':'Бесплатно. Поиск по профилю и документам, черновики локальной модели.'}</p>
    <button className="primary full" data-testid="connect" onClick={connect} disabled={s.pending||!s.status?.ready||(!live&&!s.status?.asr)}>
     <MonitorUp/>{live&&!s.status?.cloud?'Настроить API':'Подключить вкладку'}
    </button>
  </section>:<section className="panel">
    <div className="split"><h3>{modes[s.mode]}</h3><time>{clock(s.seconds)}</time></div>
    {s.mode==='demo'?<select className="demo-list" aria-label="Вопрос для примера" value={s.demoIndex} onChange={e=>s.guard(()=>s.simulate(Number(e.target.value)))}>
       {s.questions.map((x,i)=><option key={i} value={i}>{i+1}. {s.pack==='1c'?['Большой магазин','Без облака','Последняя единица','Повтор платежа','Сумма изменилась','Команда проекта','Справка платформы','Пауза в разговоре'][i]||x:x.length>40?x.slice(0,39)+'…':x}</option>)}
    </select>:<p>{live?'GPT-Live · лимит '+p.minutes+' мин. Пауза звука не останавливает оплату.':'Звук обрабатывается локально.'}</p>}
    <div className="buttons">
     {!['pairing','connecting'].includes(s.stage)&&<button data-testid="pause" className="secondary grow" onClick={()=>s.pause()}>{s.stage==='paused'?<Play/>:<Pause/>}{s.stage==='paused'?'Продолжить':'Пауза'}</button>}
     <button data-testid="stop" className="danger grow" onClick={()=>s.finish()}><Square size={13} fill="currentColor"/>Завершить</button>
    </div>
  </section>}
  <section className="panel">
    <div className="split"><h3>Аудиоканалы</h3><button className="link" onClick={()=>go('settings')}>Настроить</button></div>
    <Channels values={s.levels} source={s.active&&s.mode==='demo'?'Пример':'Звук вкладки'} mic={!s.active?'Микрофон':s.hasMic?s.mic||'Микрофон':'Отключён'} output={p.mute?'Без звука':s.devices.find(d=>d.deviceId===p.device)?.label||'Вывод Windows'}/>
    <div className="rule"/>
    <Range name="Громкость подсказок" min={0} max={1} value={p.volume} step={.01} fmt={Math.round(100*p.volume)+'%'} onChange={n=>s.setPrefs({volume:n,mute:false})}/>
  </section>
  <section className="panel memory">
    <button className="split" onClick={()=>go('prep')}><h3>Память персоны</h3><ChevronRight size={17}/></button>
    <p>{s.prep?.done?'Подготовлено тем · '+s.prep.topics.length:'Персона сможет отвечать и без подготовки.'}</p>
    <Toggle label="Учитывать опыт" disabled={s.active} on={p.recall} set={v=>s.setPrefs({recall:v})}/>
  </section>
 </aside>
}
export function Call(){
 const showForm=s.active?s.mode!=='live'&&!['pairing','connecting'].includes(s.stage):s.chosen!=='live'
 return <div className="page call">
   <div className="pagehead">
      <div><h1>Разговор</h1><p className="ellip">{s.profile.name||'Настройте персону для начала работы'}</p></div>
      <button data-testid="overlay" className={s.overlay?'secondary soft':'secondary'} onClick={()=>s.guard(()=>s.toggleOverlay())}><PictureInPicture2/>{s.overlay?'Скрыть оверлей':'Показать оверлей'}</button>
   </div>
   <div className="callgrid">
    <section className="chat panel">
      <div className="chathead"><span className={'chip '+(s.status?.ready?s.stage:'connecting')}><i className="dot"/>{s.status?.ready?phase[s.stage]:'Загрузка…'}</span><span className="grow"/>
        <ShieldCheck size={16}/><span>{s.active&&s.mode==='live'?'Аудио идёт в OpenAI':'Без записи аудио на ПК'}</span>
      </div>
      {s.warning&&<div className="alert">{s.warning}<button className="tiny" title="Закрыть" onClick={()=>{s.warning='';s.notify(false)}}><X size={15}/></button></div>}
      {s.lines.length?<Lines lines={s.lines} thinking={s.thinking}/>:<Idle/>}
      {(s.expertPending||s.expertNote)&&<details className="manual"><summary>{s.expertPending?<LoaderCircle className="spin"/>:<WandSparkles/>}Astra · {s.expertPending?'проверяю вопрос':'последний разбор'}</summary>
       <article>{s.expertNote}<p>{s.expertSources.map(k=><button className="inlineLink" key={k.url} title={k.url} onClick={()=>s.guard(()=>window.desktop.visit(k.url))}>{k.title}</button>)}</p></article>
      </details>}
      {s.manual.length>0&&<details className="manual"><summary><BookOpen/>Источники по вопросу · {s.manual.length}</summary><div>{s.manual.map((d,i)=><article key={i}><b>{d.title}</b>{d.url?<div><button className="link" onClick={()=>window.desktop.visit(d.url)}>{d.summary}</button></div>:<p>{d.summary}</p>}{d.syntax&&<code>{d.syntax}</code>}</article>)}</div></details>}
      {(s.lines.length>0||s.active&&s.mode==='demo')&&<Tools/>}
      {showForm&&<TalkForm/>}
    </section>
    <Rail/>
   </div>
 </div>
}
