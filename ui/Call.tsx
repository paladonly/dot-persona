import React,{useEffect,useRef,useState} from 'react'
import {ArrowRight,ArrowUp,AudioLines,BookOpen,Bookmark,Check,ChevronDown,ChevronRight,Cloud,Headphones,Info,Laptop,LoaderCircle,Mic,MonitorUp,PanelTop,Pause,PictureInPicture2,Play,RotateCcw,ShieldCheck,SkipForward,Square,Volume2,VolumeX,WandSparkles,X} from 'lucide-react'
import {model as s,Dialog,Toggle,CheckBox,Range,Wave,Channels,Lines} from './Common'
import {Mode,clock,modes,phase} from './types'
import {Page} from './state'
import {BankSwitch,BankAnswer} from './Bank'

export function go(key:Page){s.page=key;s.notify(false)}
function choose(m:Mode){s.chosen=m;if(m!=='check')s.setPrefs({provider:m});else s.notify(false)}
function connect(){
 if(s.dirty||!s.profile.id){go('persona');s.toast('Сначала сохраните профиль',true);return}
 if(s.chosen==='live'&&!s.status?.cloud||s.chosen==='codex'&&s.status?.codex?.state!=='ready'){go('settings');return}
 s.connectDialog=true;s.billing=false;s.agreed=false;s.micBilling=false;s.transcribe=false;s.notify(false)
}
export function Consent(){
 const online=s.chosen!=='check',cli=s.chosen==='codex',p=s.prefs
 const close=()=>{if(!s.pending){s.connectDialog=false;s.notify(false)}}
 return <Dialog title={cli?'Codex Live через ChatGPT':online?'GPT-Live через API':'Проверка аудиоканалов'} close={close}>
   <p>В браузере выберите вкладку звонка и включите передачу её звука. Подключите наушники, чтобы подсказки слышали только вы.</p>
   <div className="notice"><Headphones/><span>{online?'В OpenAI передаются звук вкладки, задание и стиль ответа. '+(p.recall?'Также передаются роль, цель и выдержки резюме.':'Факты профиля отключены.'):'Оба канала остаются на компьютере. Только уровень звука, без расшифровки и подсказок.'}</span></div>
   {online&&<>
     <Toggle label="Память персоны" on={p.recall} set={b=>s.setPrefs({recall:b})} blurb="Подсказывать с учётом опыта. При смене условий решать задачу заново."/>
     <BankSwitch/>
     {s.status?.cloud?<Toggle label="Мои реплики в чате · API" on={s.transcribe} set={b=>{s.transcribe=b;s.micBilling=false;s.billing=false;s.notify(false)}} blurb={s.transcribe?'Микрофон передаётся в OpenAI Transcribe. '+(p.recall?'Ваши реплики служат контекстом для голоса.':'Текст виден только в чате.'):'Микрофон остаётся на компьютере и приглушает подсказку, когда вы говорите.'}/>:
        <p className="smalltext">Микрофон остаётся на компьютере. Его уровень нужен для приглушения подсказки. В чате будут реплики собеседника и ответы.</p>}
     <Range name="Завершить через" value={p.minutes} min={1} max={60} step={1} onChange={n=>s.setPrefs({minutes:n})} fmt={p.minutes+' мин'}/>
     {cli?<>
       <CheckBox on={s.billing} set={b=>{s.billing=b;s.notify(false)}}>Использовать лимиты моего аккаунта ChatGPT в Codex. Голос и возможное уточнение сложного вопроса в Codex работают без API-ключа. Во время паузы сеанс остаётся открытым.</CheckBox>
       {s.transcribe&&<CheckBox on={s.micBilling} set={b=>{s.micBilling=b;s.notify(false)}}>Разрешаю отдельно оплачиваемую расшифровку микрофона через API.</CheckBox>}
     </>:<>
       <p className="smalltext">Аудио, расшифровка и дополнительные запросы могут оплачиваться отдельно. {p.expert&&'Включена помощь Astra. '+(p.web?'Разрешён веб-поиск.':'')} <button className="link" onClick={()=>window.desktop.visit('https://developers.openai.com/api/docs/pricing')}>Сверить тариф</button></p>
       <CheckBox on={s.billing} set={b=>{s.billing=b;s.notify(false)}}>Разрешаю расход API-кредитов на этот сеанс{s.transcribe?' и расшифровку микрофона':''}{p.expert?' и дополнительные запросы Astra':''}. Лимит времени не ограничивает сумму списания.</CheckBox>
     </>}
   </>}
   <CheckBox on={s.agreed} set={b=>{s.agreed=b;s.notify(false)}}>Участники заранее согласовали захват речи и {online?'обработку в OpenAI':'локальную обработку'}.</CheckBox>
   <div className="buttons end"><button className="secondary" onClick={close}>Отмена</button><button data-testid="start-capture" disabled={!s.agreed||online&&!s.billing||cli&&s.transcribe&&!s.micBilling||s.pending} className="primary" onClick={()=>s.guard(()=>s.begin(s.chosen))}>Выбрать вкладку <ArrowRight/></button></div>
 </Dialog>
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
     <h2>{s.stage==='paused'?'Звук на паузе':s.mode==='check'?'Проверка звука':'Слушаю собеседника'}</h2>
     <p>{s.stage==='paused'?'Нажмите «Продолжить», чтобы вернуться к разговору.':s.mode==='check'?'Включите звук на вкладке и проверьте оба индикатора. В этом режиме речь не передаётся в OpenAI.':'Здесь появятся расшифровка и подсказки.'}</p>
    </>:<>
     <h2>{s.chosen==='check'?'Проверка звука':s.chosen==='codex'?'Подсказки через Codex':'Разговор с GPT-Live'}</h2>
     <p>{s.chosen!=='check'?'Выберите профиль и подключите вкладку звонка. Подсказки появятся в наушниках и оверлее.':'Проверьте звук вкладки и микрофона до звонка. API и списаний нет.'}</p>
     {s.chosen!=='check'&&<button className="secondary soft" data-testid="check-audio" disabled={!s.profile.id||!s.status?.ready||s.pending} onClick={()=>{choose('check');connect()}}><AudioLines size={16}/>Проверить звук без API</button>}
     <button className="link" onClick={()=>{s.picker=true;s.notify(false)}}>Выбрать профессию или создать свою</button>
    </>}
 </div>
}
function Tools(){
 return <div className="toolbar">
    {s.stage==='ended'&&<button data-testid="save-meeting" className="action" disabled={s.stored||s.saving} onClick={()=>s.guard(()=>s.storeHistory())}>{s.stored?<Check/>:<Bookmark/>}{s.stored?'Сохранено':'Сохранить текст'}</button>}
    <span className="grow"/>
    <button className="square" title="Прервать подсказку · F9" onClick={()=>s.act('cut')}><AudioLines/></button>
    <button className="square" title={s.prefs.mute?'Включить голос':'Выключить голос'} onClick={()=>s.act('mute')}>{s.prefs.mute?<VolumeX/>:<Volume2/>}</button>
 </div>
}
function Rail(){
 const p=s.prefs,mode=s.active?s.mode:s.chosen,live=mode==='live',cli=mode==='codex',ready=s.status?.codex?.state==='ready'
 return <aside className="rail">
  {!s.active?<section className="panel">
    <h3>Режим разговора</h3>
    <div className="switcher providers">
     <button data-testid="codex" className={cli?'selected':''} onClick={()=>choose('codex')}>Codex</button>
     <button data-testid="online" className={live?'selected':''} onClick={()=>choose('live')}>API</button>
     <button data-testid="check" className={mode==='check'?'selected':''} onClick={()=>choose('check')}>Проверка</button>
    </div>
    <p>{cli?ready?'Голос и текст через ChatGPT. Используются лимиты Codex.':'Для голоса войдите в Codex через ChatGPT.':live?'Голос и текст через OpenAI API. Требуются кредиты.':'Только уровни звука. Без распознавания, ответов и списаний.'}</p>
    <button className="primary full" data-testid="connect" onClick={connect} disabled={!s.launched||s.pending||!s.status?.ready}>
     <MonitorUp/>{cli&&!ready?'Настроить Codex':live&&!s.status?.cloud?'Настроить API':'Подключить вкладку'}
    </button>
  </section>:<section className="panel">
    <div className="split"><h3>{modes[s.mode]}</h3><time>{clock(s.seconds)}</time></div>
    {cli&&<small>Голос · {p.codexVoice==='auto'?'авто':p.codexVoice}{s.advisor&&' / разбор · '+s.advisor}</small>}
    <p>{cli?'ChatGPT · лимит '+p.minutes+' мин. Пауза сохраняет соединение.':live?'GPT-Live · лимит '+p.minutes+' мин. Пауза звука не останавливает оплату.':'Проверка каналов · без API'}</p>
    <div className="buttons">
     {!['pairing','connecting'].includes(s.stage)&&<button data-testid="pause" className="secondary grow" onClick={()=>s.pause()}>{s.stage==='paused'?<Play/>:<Pause/>}{s.stage==='paused'?'Продолжить':'Пауза'}</button>}
     <button data-testid="stop" className="danger grow" onClick={()=>s.finish()}><Square size={13} fill="currentColor"/>Завершить</button>
    </div>
  </section>}
  <section className="panel">
    <div className="split"><h3>Аудиоканалы</h3><button className="link" onClick={()=>go('settings')}>Настроить</button></div>
    <Channels values={s.levels} source={'Звук вкладки'} mic={!s.active?'Микрофон':s.hasMic?s.mic||'Микрофон':'Отключён'} output={p.mute?'Без звука':s.devices.find(d=>d.deviceId===p.device)?.label||'Вывод Windows'}/>
    <div className="rule"/>
    <Range name="Громкость подсказок" min={0} max={1} value={p.volume} step={.01} fmt={Math.round(100*p.volume)+'%'} onChange={n=>s.setPrefs({volume:n,mute:false})}/>
  </section>
  <section className="panel memory">
    <button className="split" onClick={()=>go('prep')}><h3>Память персоны</h3><ChevronRight size={17}/></button>
    <p>{s.prep?.done?'Подготовлено тем · '+s.prep.topics.length:'Персона сможет отвечать и без подготовки.'}</p>
    <BankSwitch short/>
    <Toggle label="Учитывать опыт" disabled={s.active} on={p.recall} set={v=>s.setPrefs({recall:v})}/>
  </section>
 </aside>
}
export function Call(){
 return <div className="page call">
   <div className="pagehead">
      <div><h1>Разговор</h1><p className="ellip">{s.profile.name||'Настройте персону для начала работы'}</p></div>
      <button data-testid="overlay" className={s.overlay?'secondary soft':'secondary'} onClick={()=>s.guard(()=>s.toggleOverlay())}><PictureInPicture2/>{s.overlay?'Скрыть оверлей':'Показать оверлей'}</button>
   </div>
   <div className="callgrid">
    <section className="chat panel">
      <div className="chathead"><span className={'chip '+(s.status?.ready?s.stage:'connecting')}><i className="dot"/>{s.status?.ready?phase[s.stage]:'Загрузка…'}</span><span className="grow"/>
        <ShieldCheck size={16}/><span>{s.context||(s.stage==='paused'?'Звук приостановлен':s.stage==='listening'&&s.mode!=='check'?'Аудио идёт в OpenAI':'Без записи аудио на ПК')}</span>
      </div>
      {s.warning&&<div className="alert">{s.warning}<button className="tiny" title="Закрыть" onClick={()=>{s.warning='';s.notify(false)}}><X size={15}/></button></div>}
      {s.lines.length?<Lines lines={s.lines} thinking={s.thinking}/>:<Idle/>}
      {(s.expertPending||s.expertNote)&&<details className="manual"><summary>{s.expertPending?<LoaderCircle className="spin"/>:<WandSparkles/>}Astra · {s.expertPending?'проверяю вопрос':'последний разбор'}</summary>
       <article>{s.expertNote}<p>{s.expertSources.map(k=><button className="inlineLink" key={k.url} title={k.url} onClick={()=>s.guard(()=>window.desktop.visit(k.url))}>{k.title}</button>)}</p></article>
      </details>}
      <BankAnswer/>
      {s.manual.length>0&&<details className="manual"><summary><BookOpen/>Источники по вопросу · {s.manual.length}</summary><div>{s.manual.map((d,i)=><article key={i}><b>{d.title}</b>{d.url?<div><button className="link" onClick={()=>window.desktop.visit(d.url)}>{d.summary}</button></div>:<p>{d.summary}</p>}{d.syntax&&<code>{d.syntax}</code>}</article>)}</div></details>}
      {s.lines.length>0&&<Tools/>}
    </section>
    <Rail/>
   </div>
 </div>
}
