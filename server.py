"""Dot Persona desktop backend. Loopback-only, per-launch auth, one-use tab pairing."""
from paths import ROOT,DATA
import asyncio, json, os, re, sys, time, secrets, logging, signal, base64, io, contextlib, argparse, hmac
from pathlib import Path
import aiohttp
import subprocess
from aiohttp import web
import microphone, codex_client
from brain import CARDS
from vault import Vault,read,write,extract,ident,timestamp
from prep import prepare
from memory import Recall,changed
from reading import Reading
from roles import sample_profile,scope,research_subject
import live, reference, rag, knowledge, textbook, threading

S = web.AppKey('persona',object)
BANK_LEVEL=.008
BANK_QUIET=.28
BANK_WAIT=.72
SYSTEM_FAILED='Не удалось захватить звук Windows. Проверьте устройство вывода или выберите «Вкладка».'

@contextlib.asynccontextmanager
async def windows_output():
    """Keep process loopback outside the backend. No browser, screen or mic permission."""
    if sys.platform!='win32':raise OSError('Windows only')
    # Electron launches this backend directly. Exclude its whole process tree,
    # including the audio service and the overlay, regardless of the output sink.
    proc=await asyncio.create_subprocess_exec(sys.executable,'-I','-B','-u',str(ROOT/'win_audio.py'),
        str(os.getppid()),stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE,
        stderr=subprocess.DEVNULL,creationflags=subprocess.CREATE_NO_WINDOW,limit=16384)
    try:
        if await asyncio.wait_for(proc.stdout.readline(),9)!=b'DP48\n':
            raise OSError('Loopback unavailable')
        yield proc.stdout
    finally:
        if proc.stdin:proc.stdin.close()
        try:await asyncio.wait_for(proc.communicate(),.55)
        except (asyncio.TimeoutError,OSError):
            with contextlib.suppress(ProcessLookupError):proc.kill()
            await proc.communicate()

def millis():return int(time.monotonic()*1000)

class App:
    def __init__(self,test=False,allow_book=True):
        self.token=secrets.token_urlsafe(32)
        self.test=test
        self.bank=None;self.bank_info={'state':'loading'}
        self.allow_book=allow_book
        self.book=None;self.book_info={'state':'empty'}
        self.book_job=None;self.book_stop=threading.Event();self.opening_saved=False
        self.cli_info={'state':'test' if test else 'checking'}
        self.cli_lock=asyncio.Lock()
        self.key=''
        self.vault=Vault()
        self.platform='';self.docs=0
        self.initialized=False
        self.platform_job=None
        self.lock=asyncio.Lock()
        self.channels=set()
        self.job=None;self.progress=None;self.active=None
        self.ready=asyncio.Event()
        self.quit=asyncio.Event()

    async def init(self):
        try:self.bank,self.bank_info=await asyncio.to_thread(rag.installed)
        except Exception:self.bank,self.bank_info=None,{'state':'error'}
        self.initialized=True
        self.ready.set()
        if self.allow_book and (self.vault.root/textbook.NAME).is_file() and self.book_job is None:
            self.open_book()
        await self.broadcast('status',**self.status())

    async def request_book(self,files):
        if not self.allow_book:return
        # A file supplied at startup can arrive before the previous index is
        # decrypted. Finish that read before checking for an identical archive.
        await self.ready.wait()
        if self.opening_saved and self.book_job:await asyncio.shield(self.book_job)
        if self.active or self.book_job and not self.book_job.done():
            await self.broadcast('bookBusy')
            return
        self.open_book(files)

    def open_book(self,selected=None):
        if not self.allow_book or self.active or self.book_job and not self.book_job.done():return
        self.book_stop.clear()
        self.opening_saved=not selected
        self.book_info=dict(state='loading',page=0,step='checking' if selected else 'opening')
        path=self.vault.root/textbook.NAME
        loop=asyncio.get_running_loop()
        async def run():
            def progress(v=0,i=0,n=0,k=0,step='reading'):
                def update():
                    if self.book_info.get('state')!='loading':return
                    self.book_info=dict(state='loading',page=i,volume=v,total=n,volumes=k,step=step)
                    asyncio.create_task(self.broadcast('status',**self.status()))
                loop.call_soon_threadsafe(update)
            def build():
                if selected:
                    fingerprint=textbook.source_id(selected,self.book_stop.is_set)
                    if self.book and self.book.source_id==fingerprint:return self.book
                    progress(step='unpacking')
                    data=textbook.extract_volumes(selected,progress,self.book_stop.is_set)
                    data['source_id']=fingerprint
                    progress(step='indexing')
                else:data=textbook.load(path)
                index=knowledge.Index(data)
                if not index.pages:raise textbook.BookError('Подходящего текста не найдено. Проверьте PDF.')
                if self.book_stop.is_set():raise InterruptedError
                if selected:textbook.save(path,data)
                return index
            await self.broadcast('status',**self.status())
            error='';previous=self.book
            try:self.book=await asyncio.to_thread(build)
            except InterruptedError:error='Импорт остановлен.'
            except textbook.BookError as e:error=str(e)
            except Exception as e:
                logging.warning('Book index %s',type(e).__name__)
                error='Книга не загружена. Проверьте файлы и выберите PDF с текстовым слоем.'
            self.opening_saved=False
            self.book_info={**(self.book.info if self.book else dict(state='empty')), 'error':error,
                            'reused':bool(self.book and (not selected or (previous is self.book and not error)))}
            await self.broadcast('status',**self.status())
        self.book_job=asyncio.create_task(run())

    async def refresh_cli(self):
        if not self.test:
            async with self.cli_lock:
                self.cli_info=await codex_client.inspect_login()
                await self.broadcast('status',**self.status())
        return self.cli_info

    def platform_library(self):
        """Only opening a 1C profile may trigger local platform indexing. Never block WebRTC."""
        async def initialize():
            try:self.platform,self.docs=await asyncio.to_thread(reference.index)
            except Exception as e:logging.warning('1C index %s',type(e).__name__)
            await self.broadcast('status',**self.status())
        if self.platform_job is None:self.platform_job=asyncio.create_task(initialize())
        return self.platform_job

    def status(self):
        return dict(ready=self.initialized,platform=self.platform,docs=self.docs,book=self.book_info if self.allow_book else None,
                 cloud=bool(self.key),bank=self.bank_info,policy=live.VOICE_POLICY,codex=self.cli_info,topics=len(CARDS),job=self.progress)

    async def broadcast(self,kind,**props):
        for ws in list(self.channels):
            if ws.closed:continue
            try:await ws.send_json(dict(type=kind,**props))
            except ConnectionError:pass

    async def run_prep(self,p,depth,mode):
        async def change(stage,percent,error=False):
            self.progress=dict(id=p['id'],stage=stage,percent=percent,error=error)
            await self.broadcast('job',job=self.progress)
        try:
            await prepare(p,self,depth,mode,change)
        except asyncio.CancelledError:
            await change('Подготовка остановлена. Готовые части сохранены.',-1,True)
        except Exception as err:
            logging.warning("Preparation %s",type(err).__name__)
            msg=str(err) if isinstance(err,RuntimeError) else 'Подготовка прервана. Проверьте подключение и доступность модели.'
            await change(msg,-1,True)

    async def session(self,profile,m):
        if not self.initialized:raise ValueError('Приложение запускается')
        if m.get('mode') not in ('check','live','codex'):raise ValueError('Нет такого режима')
        if not m.get('consent'):raise ValueError('Требуется согласие участников')
        if m.get('source','tab') not in ('tab','windows'):raise ValueError('Неизвестный источник звука.')
        if m.get('source')=='windows' and m.get('transcribe'):
            raise ValueError('Для отдельной расшифровки микрофона выберите «Вкладка».')
        if m['mode']=='live' and (not self.key or not m.get('billing')):
            raise ValueError('Для GPT-Live нужны ключ и разрешение сеанса')
        if m['mode']=='codex':
            if self.test or not m.get('billing'):
                raise ValueError('Требуется разрешение на использование подписки ChatGPT.')
            if m.get('transcribe') and not (self.key and m.get('micBilling')):
                raise ValueError('Для расшифровки микрофона нужно отдельно подтвердить OpenAI API.')
        if self.active:await self.active.close()
        self.active=Meeting(self,profile,m)
        return {'id':self.active.id,'pair':self.active.pair}

class Meeting:
    def __init__(self,st,p,m):
        depth=m.get('answerDepth')
        self.st=st;self.p={**p,'answerDepth':depth if depth in ('brief','interview','deep') else 'interview'}
        self.p['sentencePause']=m.get('sentencePause') if m.get('sentencePause') in tuple(live.BREAKS) else 'medium'
        self.p['fillers']=m.get('fillers') if m.get('fillers') in tuple(live.FILLERS) else 'casual'
        self.id=secrets.token_hex(12)
        self.windows=m.get('source')=='windows'
        self.pair='' if self.windows else secrets.token_urlsafe(28)
        self.loop_task=None;self.epoch=0
        self.browser=None;self.pairtime=millis()
        self.paused=False;self.closed=False;self.attached=False
        self.live=m['mode'] in ('live','codex')
        self.codex=m['mode']=='codex'
        self.fast_advisor=m.get('fastAdvisor',True) is not False
        self.voice_model='auto' if m.get('codexVoice')=='auto' else codex_client.LIVE_MODEL
        self.voice=None
        self.closing=None
        self.probe_epoch=0
        self.probe_job=None
        self.next_probe=None
        self.delivered=set()
        self.bank=(st.bank if self.live and m.get('rag') is True and st.bank and
                   st.bank.pack==scope(p) else None)
        library=getattr(st,'book',None) if self.live and m.get('book') is True and scope(p)=='1c' else None
        if library or (isinstance(self.bank,rag.Bank) and self.bank.pack=='1c'):
            self.bank=knowledge.Sources(self.bank,library)
            self.p['technical1c']=True
        self.last_topic='';self.topic_time=0
        self.bank_job=None;self.bank_sent_turn=None;self.bank_refined=False
        self.last_guest_sound=0.0
        self.recall=bool(m.get('recall',True))
        self.expert=not self.codex and bool(m.get('expert'));self.web=self.expert and bool(m.get('web'))
        self.eager=m.get('eagerness','medium');self.pace=m.get('pace','slow')
        self.memory=None;self.prepared=None;self.recall_warning=''
        if self.recall:
            try:
                self.prepared=st.vault.prep(p)
                self.memory=Recall(p,prepared=self.prepared)
            except Exception:
                self.prepared=None
                self.recall_warning='Часть памяти недоступна. Продолжаю без этих материалов.'
                with contextlib.suppress(Exception):self.memory=Recall(p)
        try:self.library=Reading(p,self.prepared,self.recall)
        except Exception:self.library=None
        self.notes_task=None
        self.jobs=set()
        self.want_mic=self.live and bool(m.get('transcribe')) and (not self.codex or bool(m.get('micBilling')))
        self.has_mic=False
        self.connected=False
        self.mic_task=None
        self.mic_queue=None
        self.turns=microphone.Turns()
        self.near=False
        self.quiet=0
        self.issued=False;self.deadline=0
        self.limit=min(120,max(1,int(m.get('minutes',15))))
        self.rate=[0,0]

    def start_job(self,coroutine):
        started=False
        async def safe():
            nonlocal started
            started=True
            try:await coroutine
            except asyncio.CancelledError:raise
            except Exception as err:
                logging.warning("Meeting worker %s",type(err).__name__)
                await self.send('warning',text='Этот фрагмент не обработан. Слушаю дальше.')
        task=asyncio.create_task(safe())
        self.jobs.add(task)
        def finished(t):
            self.jobs.discard(t)
            if not started:coroutine.close()
        task.add_done_callback(finished)
        return task

    async def send(self,kind,**data):
        if not self.closed:await self.st.broadcast(kind,id=self.id,**data)
    def cancel(self):
        self.probe_epoch+=1
        self.last_topic='';self.topic_time=0
        self.next_probe=None
        self.probe_job=None
        for job in list(self.jobs):
            if job is not asyncio.current_task():job.cancel()
        self.jobs.clear()
        self.mic_task=None
        self.mic_queue=None
        self.turns=microphone.Turns()
        self.near=False;self.quiet=0

    def start_capture(self):
        if not self.windows or self.closed or self.paused or self.loop_task or self.attached:return
        self.loop_task=asyncio.create_task(self.capture(self.epoch))

    async def capture(self,epoch):
        try:
            async with windows_output() as audio:
                if self.closed or self.paused or epoch!=self.epoch:return
                self.attached=True
                await self.send('attached',mic=False,device='',source='windows',epoch=epoch)
                if self.recall_warning:await self.send('warning',text=self.recall_warning)
                while not self.closed and epoch==self.epoch and not self.paused:
                    pcm=await audio.readexactly(1920)
                    if epoch==self.epoch and not self.paused and not self.closed:
                        await self.audio(b'\x01'+pcm)
        except asyncio.CancelledError:
            return
        except Exception as err:
            if self.closed or self.paused or epoch!=self.epoch:return
            logging.warning('Loopback %s',type(err).__name__)
            self.loop_task=None
            await self.send('captureError',text=SYSTEM_FAILED,epoch=epoch)
            await self.close()

    async def stop_capture(self):
        task=self.loop_task
        if task:
            task.cancel()
            await asyncio.gather(task,return_exceptions=True)
            self.loop_task=None

    async def close(self):
        if not self.closing:
            self.closing=asyncio.create_task(self._close())
        await asyncio.shield(self.closing)

    async def _close(self):
        self.closed=True
        self.cancel()
        await self.stop_capture()
        if self.browser and not self.browser.closed:
            with contextlib.suppress(ConnectionError):
                await self.browser.send_json({'type':'finish'})
                await self.browser.close()
        if self.voice:
            await self.voice.close()
        if self.st.active is self:self.st.active=None

    async def cli_emit(self,kind,**props):
        if self.closed:return
        if kind=='cliError':
            await self.send(kind,**props)
            await self.close()
        elif kind in ('cliCaption','cliAnalysis') and not self.paused:
            await self.send(kind,**props)

    async def negotiate(self,sdp):
        epoch=self.epoch
        try:
            if self.codex:
                async def emit(kind,**props):
                    if epoch==self.epoch:await self.cli_emit(kind,**props)
                self.voice=codex_client.Voice(emit,self.fast_advisor)
                answer=await self.voice.connect(sdp,self.p,self.recall,self.pace,self.eager,self.voice_model)
            else:
                answer=await live.connect(self.st.key,sdp,self.p,self.expert,self.recall,self.web,self.eager,self.pace)
            if self.closed or self.st.active is not self or epoch!=self.epoch:
                raise ValueError('Сеанс уже завершён')
            self.connected=True
            if self.codex:
                await self.send('cliReady',requested=self.voice_model,advisor=self.voice.model)
            return answer
        except BaseException:
            if epoch==self.epoch:await self.close()
            raise

    async def mic_sender(self,queue):
        try:
            if self.st.test:return
            await microphone.transcribe(self.st.key,queue,self.microphone_event)
        except Exception:
            self.want_mic=False
            await self.send('warning',text='OpenAI не удалось расшифровать микрофон. Подсказки по звуку вкладки продолжаются.')

    async def microphone_event(self,kind,**payload):
        if self.closed or self.paused or not self.has_mic:return
        await self.send(kind,**payload)
        if self.voice and self.recall and kind=='line' and payload.get('who')=='me':
            self.start_job(self.append_context(live.evidence('me',str(payload.get('text',''))[:380])))

    async def detach_mic(self):
        self.has_mic=self.want_mic=self.near=False
        if self.mic_task:self.mic_task.cancel()
        self.mic_task=None;self.mic_queue=None;self.turns=microphone.Turns()
        await self.send('micDetached',text='Микрофон недоступен. Слушаю вкладку без ваших реплик.')

    async def audio(self,frame):
        if self.paused or self.closed or len(frame)<5 or len(frame)>16385:return
        ch=frame[0]
        if ch not in (1,2) or (len(frame)-1)%4:return
        if ch==2 and not self.has_mic:return
        if ch==1 and self.live:
            # Never wait for microphone recognition or knowledge retrieval here.
            for client in tuple(self.st.channels):
                if not client.closed:await client.send_bytes(frame)
        pcm=frame[1:]
        level=microphone.measure(pcm)
        if ch==1 and self.bank and level>=BANK_LEVEL:
            self.last_guest_sound=time.monotonic()
        if millis()-self.rate[ch-1]>75:
            self.rate[ch-1]=millis()
            await self.send('level',ch=ch,value=min(1,level*7))
        if ch!=2 or not self.has_mic:return
        self.quiet=self.quiet+len(pcm)//2 if level<.007 else 0
        near=level>=.012 or self.near and self.quiet<9600
        if near!=self.near:
            self.near=near
            await self.send('edge',ch=2,talking=near)
        if not (self.live and self.want_mic and self.connected and self.st.key and not self.st.test):return
        block,commit=self.turns.feed(pcm,level)
        if not block:return
        if self.mic_task is None:
            self.mic_queue=asyncio.Queue(125)
            self.mic_task=self.start_job(self.mic_sender(self.mic_queue))
        try:self.mic_queue.put_nowait((block,commit))
        except asyncio.QueueFull:
            self.want_mic=False
            self.mic_task.cancel()
            await self.send('warning',text='Микрофон отключён от расшифровки из-за задержки сети. Звук вкладки не прерывался.')

    def background_notes(self,text,seq=None):
        if self.notes_task:self.notes_task.cancel()
        async def lookup():
            try:docs=await asyncio.to_thread(self.library.find,text) if self.library else []
            except Exception:docs=[]
            await self.send('manual',docs=docs,seq=seq)
        self.notes_task=self.start_job(lookup())

    async def command(self,m):
        if self.closed or m.get('id')!=self.id:return
        cmd=m.get('op')
        if cmd=='end':
            await self.close();return
        if cmd=='attachWindows':
            if self.windows and not self.epoch:self.start_capture()
            return
        if cmd=='pause':
            if type(m.get('pause')) is not bool or self.paused==m['pause']:return
            self.paused=m['pause']
            self.cancel()
            if self.windows:
                if self.paused:
                    # A clean media session on resume prevents delayed replies
                    # or already-buffered audio escaping the listening switch.
                    self.epoch+=1;self.attached=False;self.connected=False;self.issued=False
                    self.delivered.clear();self.bank_sent_turn=None;self.last_guest_sound=0
                    old,self.voice=self.voice,None
                    await self.stop_capture()
                    if old:await old.close()
                else:
                    self.pairtime=millis()
                    self.start_capture()
                return
            if self.browser:await self.browser.send_json(dict(type='pause',paused=self.paused))
        if self.paused:return
        if cmd=='probe' and self.live:
            text=str(m.get('text',''))[:700]
            self.background_notes(text,m.get('seq'))
            self.probe_epoch+=1
            turn=m.get('turn')
            if type(turn) is int and turn>=0:self.search_bank(text,m.get('seq'),turn)
            self.next_probe=(self.probe_epoch,text,m.get('seq'))
            if not self.probe_job or self.probe_job.done():
                self.probe_job=self.start_job(self.dispatch_probes())

    def search_bank(self, text, seq, turn):
        """One cancellable lookup, independent of both personal memory and audio."""
        if not self.bank:return
        if isinstance(self.bank,knowledge.Sources) and time.monotonic()-self.topic_time<32:
            text=knowledge.followup(text,self.last_topic)
        refine=turn==self.bank_sent_turn
        if refine and (self.bank_refined or not isinstance(self.bank,knowledge.Sources)
                  or not self.bank.bank or not knowledge.refinement(text)):return
        if self.bank_job and not self.bank_job.done():self.bank_job.cancel()
        epoch=self.probe_epoch
        async def retrieve():
            # Minimise duplicate lookups while the current clause is still changing.
            await asyncio.sleep(.115)
            started=time.perf_counter()
            def stale():
                return (self.paused or self.closed or self.probe_epoch!=epoch or
                        self.st.active is not self or (self.bank_sent_turn==turn and not refine))
            if stale():return
            try:
                result=await asyncio.wait_for(asyncio.to_thread(self.bank.search,text),.12)
                elapsed=round((time.perf_counter()-started)*1000,2)
                if stale():return
                if elapsed>120:raise asyncio.TimeoutError
                if result is None:
                    await self.send('bankUpdate',state='miss',turn=turn,seq=seq,ms=elapsed)
                    return
            except Exception:
                if not stale():
                    await self.send('bankUpdate',state='skipped',turn=turn,seq=seq,
                                    ms=round((time.perf_counter()-started)*1000,2))
                return
            # Two generic words are often just the beginning of a different
            # question. Let more captions replace this candidate while the
            # guest is still talking. Never delay or mute either audio track.
            gate_start=time.monotonic()
            if not result.early:
                deadline=gate_start+BANK_WAIT
                while not stale():
                    now=time.monotonic()
                    remaining=self.last_guest_sound+BANK_QUIET-now
                    if remaining<=0:break
                    if now>=deadline:
                        await self.send('bankUpdate',state='skipped',turn=turn,seq=seq,ms=elapsed,
                                        holdMs=round((now-gate_start)*1000,1))
                        return
                    await asyncio.sleep(min(remaining,deadline-now))
            if stale():return
            self.bank_sent_turn=turn
            self.bank_refined=refine or result.display().get('key') in ('physical-accum','register-pair')
            if isinstance(self.bank,knowledge.Sources):
                self.last_topic=text if knowledge.families(text) else ''
                self.topic_time=time.monotonic()
            hold=round((time.monotonic()-gate_start)*1000,1)
            evidence=result.context()
            # Do not let a later fragment start a second append while Codex is
            # acknowledging this one. Stop and pause still cancel all work.
            state='local'
            if self.codex and self.voice:
                try:
                    if await self.voice.append(evidence):state='accepted'
                except codex_client.CodexError:
                    pass
            if self.closed or self.paused:return
            await self.send('bankUpdate',state=state,turn=turn,seq=seq,ms=elapsed,holdMs=hold,early=result.early,
                            note=result.display(),context='' if self.codex else evidence)
        self.bank_job=self.start_job(retrieve())

    async def append_context(self,text):
        if self.closed or self.paused or not self.voice or not self.recall:return False
        try:
            return await self.voice.append(text)
        except codex_client.CodexError:
            if not self.closed:
                await self.send('warning',text='Codex не принял фоновую заметку. Голос продолжает работать.')
            return False

    async def dispatch_probes(self):
        # One search in flight. New captions replace the pending probe, never the audio frames.
        while self.next_probe and not self.closed and not self.paused:
            epoch,text,seq=self.next_probe
            self.next_probe=None
            if not self.memory:continue
            candidate=self.memory.fork()
            try:
                item=await asyncio.to_thread(candidate.lookup,text,live=True)
            except Exception:
                continue
            if self.closed or self.paused or epoch!=self.probe_epoch:continue
            if item:
                if self.codex:
                    # A second caption can arrive before appendText acknowledges the first.
                    # Suppress the same evidence even if lookup ranked the sentences differently.
                    signature=(item['source'],frozenset(re.split(r'(?<=[.!?])\s+',item['text'])))
                    if signature not in self.delivered:
                        if not await self.append_context(live.evidence('bio',item)):continue
                        self.delivered.add(signature)
                        await self.send('evidence',seq=seq,source=item['source'])
                else:
                    await self.send('fact',item=item,seq=seq)
            if epoch==self.probe_epoch:self.memory=candidate


def auth(st,received):
    return isinstance(received,str) and hmac.compare_digest(st.token.encode(),received.encode())

@web.middleware
async def shield(req,handler):
    st=req.app[S]
    origin=req.headers.get('Origin')
    if req.host!=st.addr or (origin and origin!='http://'+st.addr):
        raise web.HTTPForbidden()
    if req.path in ('/ws','/join','/api') and origin!='http://'+st.addr:
        raise web.HTTPForbidden()
    if req.path=='/api' and not auth(st,req.headers.get('X-Persona')):
        raise web.HTTPForbidden()
    response=await handler(req)
    if not response.prepared:
        response.headers.update({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
         'Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
         'Permissions-Policy':'camera=(),geolocation=(),microphone=(self)',
         'Content-Security-Policy':"default-src 'self'; connect-src 'self' ws://"+st.addr+
           "; script-src 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' blob: data:; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"})
    return response

async def static(req):
    name=req.match_info.get('name') or 'index.html'
    file=ROOT/'static'/name
    if not re_safe(name) or not file.is_file():raise web.HTTPNotFound()
    mime={'.html':'text/html','.css':'text/css','.js':'application/javascript','.svg':'image/svg+xml','.woff2':'font/woff2'}
    return web.Response(body=file.read_bytes(),content_type=mime[file.suffix])

def re_safe(name):
    import re
    return re.fullmatch(r'[\w.-]+\.(?:html|css|js|woff2|svg)',name)

async def api(req):
    st=req.app[S]
    if req.content_type!='application/json':raise web.HTTPBadRequest()
    try:
        m=await req.json()
        op=m['op']
        if op=='status':return web.json_response(st.status())
        if op=='bankProbe':
            selected=st.bank
            if selected and selected.pack=='1c' or m.get('book') and st.book:
                selected=knowledge.Sources(st.bank if m.get('rag',True) else None,st.book if m.get('book') else None)
            if not selected:return web.json_response({'hit':None,'ms':0})
            started=time.perf_counter()
            note=await asyncio.to_thread(selected.search,str(m.get('q',''))[:700])
            return web.json_response({'hit':note.display() if note else None,
                                      'ms':round((time.perf_counter()-started)*1000,2)})
        if op in ('bookCancel','bookForget') and not st.allow_book:
            raise ValueError('Книга отключена для этого запуска.')
        if op=='bookCancel':
            st.book_stop.set()
            return web.json_response({'ok':True})
        if op=='bookForget':
            if st.active or st.book_info.get('state')=='loading':
                raise ValueError('Сначала завершите разговор и импорт.')
            (st.vault.root/textbook.NAME).unlink(missing_ok=True)
            st.book=None;st.book_info={'state':'empty'}
            await st.broadcast('status',**st.status())
            return web.json_response({'ok':True})
        if op=='cliStatus':return web.json_response(await st.refresh_cli())
        elif op=='prefs':
            file=st.vault.root/'preferences.dp'
            if 'values' in m:
                # Whitelist only non-sensitive UI choices. Never persist keys, API consent or billing settings.
                data=m['values']
                prefs={k:data[k] for k in ('source','answerDepth','book','volume','mute','keys','recall','minutes','eagerness','profile','pace','sentencePause','fillers','provider','rag','fastAdvisor','codexVoice','overlayScale','overlayOpacity','compact','quietOverlay','device')
                         if k in data and isinstance(data[k],(int,float,bool,str)) and len(str(data[k]))<(240 if k=='device' else 35)}
                write(file,prefs)
                return web.json_response(dict(ok=True))
            try:result=read(file)
            except (OSError,ValueError):result={}
            return web.json_response(result)
        if op=='list':return web.json_response({'profiles':st.vault.list('profiles'),'meetings':st.vault.list('meetings')})
        if op=='profile':
            profile=st.vault.profile(m['id'])
            if scope(profile)=='1c':st.platform_library()
            return web.json_response({'profile':profile,'prep':st.vault.prep(profile),'pack':scope(profile),
                'research':research_subject(profile)})
        if op=='sample':
            profile=sample_profile(m.get('kind'))
            return web.json_response({'profile':{k:v for k,v in profile.items() if k not in ('id','updated')}})
        if op=='save':
            if st.job and not st.job.done() and m['p'].get('id')==st.progress['id']:raise ValueError('Завершите подготовку перед сохранением')
            return web.json_response(st.vault.save(m['p']))
        if op=='forget':
            if m['group'] not in ('meetings','profiles','prep'):raise ValueError('Неизвестный тип')
            if m['group']!='meetings' and (st.active or (st.job and not st.job.done())):raise ValueError('Сначала завершите встречу и подготовку.')
            st.vault.forget(m['group'],m['id'])
        elif op=='history':
            return web.json_response(read(st.vault.path('meetings',m['id'])))
        elif op=='remember':
            return web.json_response(dict(id=st.vault.remember(m['id'],m['history'],m.get('duration',0),m['mode'])))
        elif op=='import':
            text=await asyncio.to_thread(extract,m['name'],base64.b64decode(m['content'],validate=True))
            return web.json_response(dict(text=text))
        elif op=='key':
            if st.test:raise ValueError('Тестовый запуск. Внешние вызовы отключены.')
            if st.active:raise ValueError('Завершите сеанс перед заменой ключа')
            key=str(m.get('key','')).strip()
            if key and (not key.startswith('sk-') or len(key)<20 or not key.isascii() or any(ch.isspace() for ch in key)):raise ValueError('Ключ должен начинаться с sk-')
            st.key=key
            await st.broadcast('status',**st.status())
        elif op=='prepare':
            if not st.initialized:raise ValueError('Подождите загрузки поиска')
            if st.job and not st.job.done():raise ValueError('Подготовка уже идёт')
            if m['mode']=='astra' and (not st.key or not m.get('agreed') or st.test):raise ValueError('Требуется ключ и разрешение расходовать API-кредиты')
            if m['mode']=='codex' and (not m.get('agreed') or st.test):
                raise ValueError('Нужно разрешение на подготовку через ChatGPT.')
            if m.get('mode') not in ('codex','astra','public','offline'):
                raise ValueError('Нет такого режима подготовки')
            p=st.vault.profile(m['id'])
            st.progress=dict(id=p['id'],stage='Запуск',percent=1)
            st.job=asyncio.create_task(st.run_prep(p,m['depth'],m['mode']))
        elif op=='cancelPrep':
            if st.job and not st.job.done():st.job.cancel()
        elif op=='begin':
            async with st.lock:
                return web.json_response(await st.session(st.vault.profile(m['id']),m))
        elif op=='newPair':
            cur=st.active
            if not cur or cur.windows or cur.closed or cur.attached or cur.id!=m['id']:
                raise ValueError('Подключение уже завершено или используется.')
            previous=cur.browser
            cur.browser=None;cur.pair=secrets.token_urlsafe(28);cur.pairtime=millis()
            if previous is not None and not previous.closed:
                cur.start_job(previous.close())
            return web.json_response({'pair':cur.pair})
        elif op=='live':
            cur=st.active
            if st.test or not cur or not cur.live or cur.id!=m['id'] or (not cur.codex and not st.key) or cur.issued or not cur.attached or cur.closed:
                raise ValueError('Голосовая сессия недоступна')
            if cur.windows and (cur.paused or m.get('epoch')!=cur.epoch):
                raise ValueError('Захват Windows остановлен')
            cur.issued=True
            if not cur.deadline:cur.deadline=millis()+cur.limit*60000
            sdp=await cur.negotiate(m['sdp'])
            return web.json_response(dict(sdp=sdp,mode='codex' if cur.codex else 'live'))
        elif op=='exit':
            st.quit.set()
        else:raise ValueError('Неизвестная команда')
        return web.json_response(dict(ok=True))
    except (ValueError,RuntimeError) as err:
        return web.json_response(dict(error=str(err)[:160]),status=400)
    except FileNotFoundError:
        return web.json_response(dict(error='Эта запись уже недоступна.'),status=404)
    except Exception as err:
        logging.warning('Operation %s',type(err).__name__)
        return web.json_response(dict(error='Операция недоступна. Проверьте формат файла, звук или подключение.'),status=500)

async def socket_handler(req):
    st=req.app[S]
    ws=web.WebSocketResponse(heartbeat=10,max_msg_size=40000,compress=False)
    await ws.prepare(req)
    joined=None
    try:
        hello=await asyncio.wait_for(ws.receive_json(),5)
        if req.path=='/ws':
            if not auth(st,hello.get('token')):raise PermissionError()
            st.channels.add(ws)
            await ws.send_json(dict(type='status',**st.status()))
            async for message in ws:
                if message.type==aiohttp.WSMsgType.TEXT and st.active:
                    await st.active.command(json.loads(message.data))
        else:
            cur=st.active
            if not cur or cur.browser or not cur.pair or millis()-cur.pairtime>180000 or not hmac.compare_digest(cur.pair,str(hello.get('token',''))):
                raise PermissionError()
            joined=cur;cur.pair='';cur.browser=ws
            await ws.send_json(dict(type='paired',live=cur.live,codex=cur.codex,transcribe=cur.want_mic))
            async for message in ws:
                if cur.closed or cur.browser is not ws:break
                if message.type==aiohttp.WSMsgType.TEXT:
                    obj=json.loads(message.data)
                    if obj.get('op')=='attached' and not cur.attached:
                        cur.attached=True;cur.has_mic=bool(obj.get('mic'))
                        await cur.send('attached',mic=bool(obj.get('mic')),device=str(obj.get('device',''))[:100])
                        if obj.get('micFailed'):await cur.detach_mic()
                        if cur.recall_warning:await cur.send('warning',text=cur.recall_warning)
                    if obj.get('op')=='micEnded' and cur.has_mic:await cur.detach_mic()
                    if obj.get('op')=='finish':break
                if message.type==aiohttp.WSMsgType.BINARY and cur.attached:await cur.audio(message.data)
    except (ValueError,TypeError,AttributeError,ConnectionError,asyncio.TimeoutError,PermissionError):
        pass
    finally:
        if ws in st.channels:
            st.channels.discard(ws)
            if not st.channels and st.active:await st.active.close()
        if joined and not joined.closed and joined.browser is ws:
            joined.browser=None
            await joined.send('detached')
            await joined.close()
        await ws.close()
    return ws

async def monitor(st):
    while True:
        await asyncio.sleep(.5)
        c=st.active
        if c and ((c.deadline and millis()>=c.deadline) or (not c.attached and not c.paused and millis()-c.pairtime>180000)):
            await c.send('expired')
            await c.close()

async def create(test=False,allow_book=True):
    st=App(test,allow_book=allow_book)
    app=web.Application(middlewares=[shield],client_max_size=18*1024*1024)
    app[S]=st
    app.router.add_post('/api',api)
    for path in ('/ws','/join'):app.router.add_get(path,socket_handler)
    app.router.add_get('/',static)
    app.router.add_get('/{name}',static)
    runner=web.AppRunner(app,access_log=None)
    await runner.setup()
    site=web.TCPSite(runner,'127.0.0.1',0)
    await site.start()
    st.addr='127.0.0.1:'+str(runner.addresses[0][1])
    tasks=[asyncio.create_task(func) for func in (monitor(st),st.init(),st.refresh_cli())]
    async def close():
        st.book_stop.set()
        if st.book_job:tasks.append(st.book_job)
        if st.active:await st.active.close()
        for ws in list(st.channels):await ws.close()
        if st.job:tasks.append(st.job)
        if st.platform_job:tasks.append(st.platform_job)
        for t in tasks:t.cancel()
        await asyncio.gather(*tasks,return_exceptions=True)
        st.key=''
        await runner.cleanup()
    return st,close

async def serve():
    st,close=await create('--test' in sys.argv,allow_book='--no-book' not in sys.argv)
    loop=asyncio.get_running_loop()
    def watcher():
        # Paths come only from the native picker or explicit launch argument.
        # No path-based file reads from a browser API or from model output.
        try:
            for line in sys.stdin.buffer:
                if line.strip()==b'q':break
                if len(line)>65536:continue
                item=json.loads(line)
                files=item.get('books')
                if (isinstance(files,list) and 1<=len(files)<=2 and
                   all(isinstance(p,str) and Path(p).is_absolute() for p in files)):
                    asyncio.run_coroutine_threadsafe(st.request_book(files),loop)
        except Exception:pass
        with contextlib.suppress(RuntimeError):loop.call_soon_threadsafe(st.quit.set)
    threading.Thread(target=watcher,daemon=True).start()
    print(json.dumps({'address':st.addr,'token':st.token}),flush=True)
    try:await st.quit.wait()
    finally:await close()

if __name__=='__main__':asyncio.run(serve())
