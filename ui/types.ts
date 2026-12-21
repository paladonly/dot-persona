export type FileData={name:string;text:string;bio:boolean}
export type Pack='open'|'python'|'1c'
export const packNames:Record<Pack,string>={open:'Свой профиль',python:'Python','1c':'1С'}
export type Profile={id?:string;name:string;role:string;bio:string;instructions:string;style:string;meeting:string;files:FileData[];updated?:string;library?:Pack|'auto';publicTopic?:string}
export type Row={id:string;name:string;role:string;updated:string;owner:string;duration:number;title:string;mode:string}
export type Prep={updated:string;depth:string;mode:string;docs:Record<string,string>;topics:string[];sources:string[];rounds:any[];done:boolean}
export type Job={id:string;stage:string;percent:number;error?:boolean}
export type CliInfo={state:'ready'|'checking'|'missing'|'signin'|'unknown'|'test';version?:string}
export type BankInfo={state:'loading'|'ready'|'empty'|'error';pack?:Pack;questions?:number;cards?:number;source?:string;revision?:string;digest?:string}
export type LibraryInfo={state:'loading'|'ready'|'empty';error?:string;volumes?:number;volume?:number;pages?:number;indexed?:number;total?:number;page?:number;step?:string;reused?:boolean;check?:{volume:number;page:number}[]}
export type BankNote={passages?:{volume:number;page:number;text:string}[];key:string;title:string;fact:string;boundary:string;url:string;question:string;score:number}
export type Retrieval={note:BankNote;ms:number;sent:boolean}
export type Status={book?:LibraryInfo|null;bank?:BankInfo;policy?:string;codex?:CliInfo;ready:boolean;platform:string;docs:number;cloud:boolean;topics:number;job?:Job}
export type Tip={title:string;cue:string;points:string[];links:{title:string;url:string}[];docs:{title:string;summary:string;syntax:string}[];kind:string}
export type Speaker='guest'|'me'|'assistant'|'note'
export type Line={who:Speaker;text:string;time:string;tip?:Tip;ms?:number;turn?:number;draft?:boolean;start?:number;end?:number}
export type Mode='check'|'live'|'codex'
export type Stage='ready'|'pairing'|'connecting'|'listening'|'paused'|'ended'
export type Preferences={answerDepth:'brief'|'interview'|'deep';book:boolean;source:'windows'|'tab';rag:boolean;fastAdvisor:boolean;codexVoice:'auto'|'gpt-live-1.2';provider:'codex'|'live';overlayScale:number;overlayOpacity:number;compact:boolean;quietOverlay:boolean;volume:number;mute:boolean;recall:boolean;expert:boolean;web:boolean;minutes:number;keys:boolean;device:string;eagerness:string;pace:'fast'|'natural'|'slow';sentencePause:'short'|'medium'|'long';fillers:'off'|'light'|'casual'}
export const defaults:Preferences={answerDepth:'interview',book:true,source:'tab',rag:true,fastAdvisor:true,codexVoice:'gpt-live-1.2',provider:'codex',overlayScale:16,overlayOpacity:.96,compact:false,quietOverlay:false,volume:.66,mute:false,recall:true,expert:false,web:false,minutes:15,keys:true,device:'',eagerness:'medium',pace:'slow',sentencePause:'medium',fillers:'casual'}

// 0.13.0 persisted its fast default even when the user never opened Settings.
// The new keys distinguish migrated preferences from a deliberate fast choice.
export function speechPrefs(saved:Partial<Preferences>){
 const legacy=saved.sentencePause===undefined&&saved.fillers===undefined
 const pace=saved.pace==='natural'||(!legacy&&saved.pace==='fast')?saved.pace:defaults.pace
 const sentencePause=saved.sentencePause==='short'||saved.sentencePause==='long'?saved.sentencePause:defaults.sentencePause
 const fillers=saved.fillers==='off'||saved.fillers==='light'?saved.fillers:defaults.fillers
 return {pace,sentencePause,fillers}
}
export type Meter=[number,number,number]
export type View={reference?:BankNote;hasMic:boolean;transcribing:boolean;talking:boolean;context:string;stage:Stage;mode:Mode;lines:Line[];thinking:boolean;seconds:number;meters:Meter;prefs:Preferences;name:string;error:string}
export const blank=():Profile=>({name:'',role:'',bio:'',instructions:'',style:'Как в разговоре с коллегой, на русском языке.',meeting:'',files:[],library:'auto',publicTopic:''})
export function clock(n:number){return [Math.floor(n/3600), Math.floor(n%3600/60),n%60].map(x=>String(x).padStart(2,'0')).join(':')}
export function now(){return new Date().toLocaleTimeString('ru-RU',{hour12:false})}
export function date(t:string){return new Date(t).toLocaleString('ru-RU',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}
export const active=(stage:Stage)=>!['ready','ended'].includes(stage)
export const phase:Record<Stage,string>={ready:'Готов к запуску',pairing:'Выбор вкладки',connecting:'Подключение',listening:'Слушаю',paused:'Пауза',ended:'Завершено'}
export const labels:Record<Speaker,string>={guest:'Собеседник',me:'Вы',assistant:'Dot Persona',note:'Заметка'}
export const modes:Record<Mode,string>={codex:'Codex Live',live:'OpenAI API',check:'Проверка звука'}
declare global{
 interface Window {desktop:{
 systemAudio?:boolean;pickBooks?():Promise<boolean>;
 help():Promise<void>;
 auth():Promise<string>;visit(url:string):Promise<void>;keys(flag:boolean,live?:boolean):Promise<string[]>;overlay(show:boolean):Promise<void>;
 push(s:View):void;onAction(f:(cmd:string)=>void):()=>void;exportDocs(docs:Record<string,string>):Promise<string>;
 command(cmd:string,val?:number|boolean):void;onState(f:(view:View)=>void):()=>void
 }}
}
