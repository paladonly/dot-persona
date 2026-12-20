"""Dot Persona desktop backend. Loopback-only, per-launch auth, one-use tab pairing."""
from paths import ROOT,DATA
import asyncio, json, os, sys, time, secrets, logging, signal, base64, io, contextlib, argparse, hmac
from pathlib import Path
import aiohttp
from aiohttp import web
import numpy as np
from voice import Speaker,Recognizer,make_vad,FRAME,RATE
from brain import Semantic, CARDS, fix
from vault import Vault,read,write,extract,ident,timestamp
from prep import prepare
from memory import Recall,prior_statements,changed
from engine import LocalModel
from local import Practice
from reading import Reading
from roles import sample_profile,sample_questions,scope,research_subject
import live, reference

S = web.AppKey("persona",object)
DEMO = [
    "Владислав, представьте, у нас большой интернет-магазин. Как бы вы оптимизировали сервер 1С под нагрузкой? Как бы хранили картинки, как бы разбили сервисы?",
    "Изменим условия. Без облака и интернета. Где тогда хранить картинки?",
    "Два покупателя одновременно заказывают последний товар. Что делать?",
    "Как быть, если платёжная система дважды прислала уведомление об оплате?",
    "А теперь сумма изменилась, но ключ тот же. Считать это дублем?",
    "С кем вы работали в проекте Маяк?",
    "Что делает метод Получить из временного хранилища?",
    "Спасибо, давайте тогда обсудим следующий вопрос.",
]
def millis():return int(time.monotonic()*1000)

class App:
    def __init__(self,test=False):
        self.token=secrets.token_urlsafe(32)
        self.test=test
        self.key=''
        self.vault=Vault()
        self.platform='';self.docs=0
        self.model=LocalModel()
        self.asr=None;self.speaker=Speaker();self.voices=False
        self.semantic=None;self.initialized=False
        self.platform_job=None
        self.lock=asyncio.Lock()
        self.channels=set()
        self.job=None;self.progress=None;self.active=None
        self.ready=asyncio.Event()
        self.quit=asyncio.Event()
        self.demo={}
        self.last_live=0

    async def init(self):
        def load():
            try:
                self.speaker.wave("Проверка")
                self.voices=True
            except Exception:logging.warning('SAPI unavailable')
            try:
                self.asr=Recognizer()
                self.asr.decode(np.zeros(8000,dtype=np.float32))
            except Exception:
                try:self.asr=Recognizer('vosk')
                except Exception:self.asr=None
        await asyncio.to_thread(load)
        self.initialized=True
        self.ready.set()
        await self.broadcast('status',**self.status())

    def platform_library(self):
        """Only opening a 1C profile may trigger local platform indexing. Never block WebRTC."""
        async def initialize():
            try:self.platform,self.docs=await asyncio.to_thread(reference.index)
            except Exception as e:logging.warning('1C index %s',type(e).__name__)
            try:self.semantic=await asyncio.to_thread(Semantic)
            except Exception as e:logging.warning('Retrieval %s',type(e).__name__)
            await self.broadcast('status',**self.status())
        if self.platform_job is None:self.platform_job=asyncio.create_task(initialize())
        return self.platform_job

    def status(self):
        return dict(ready=self.initialized,voice=self.voices,platform=self.platform,docs=self.docs,
                 asr=self.asr.name if self.asr else '',llm=self.model.available,search=bool(self.semantic),
                 cloud=bool(self.key),topics=len(CARDS),job=self.progress)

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
        if self.active:await self.active.close()
        if not self.initialized:raise ValueError('Модели ещё загружаются')
        if m.get('mode')=='live' and (not self.key or not m.get('billing') or not m.get('consent')):
            raise ValueError('Для GPT-Live нужны ключ и разрешение сеанса')
        if m.get('mode') not in ('local','live','demo'):raise ValueError('Нет такого режима')
        if m.get('mode')!='demo' and not m.get('consent'):raise ValueError('Требуется согласие участников')
        if scope(profile)=='1c' and m['mode']!='live':await asyncio.shield(self.platform_library())
        self.active=Meeting(self,profile,m)
        return {'id':self.active.id,'pair':self.active.pair}

class Channel:
    def __init__(self,pause):
        self.vad=make_vad(pause)
        self.buf=np.zeros(0,dtype=np.float32)
        self.talking=False

    def chunks(self,pcm):
        self.buf=np.concatenate([self.buf,pcm])
        while len(self.buf)>=FRAME:
            first,self.buf=self.buf[:FRAME],self.buf[FRAME:]
            self.vad.accept_waveform(first)
            speech=self.vad.is_speech_detected()
            if speech!=self.talking:
                self.talking=speech
                yield ('edge',speech)
            while not self.vad.empty():
                seg=self.vad.front
                audio=np.asarray(seg.samples,dtype=np.float32)
                self.vad.pop()
                if len(audio)>.18*RATE:yield ('utterance',audio)

class Meeting:
    def __init__(self,st,p,m):
        self.st=st;self.p=p;self.id=secrets.token_hex(12)
        self.pair=secrets.token_urlsafe(28)
        self.browser=None;self.pairtime=millis()
        self.paused=False;self.closed=False;self.attached=False
        self.live=m['mode']=='live';self.demo=m['mode']=='demo'
        self.recall=bool(m.get('recall',True))
        self.expert=bool(m.get('expert'));self.web=bool(m.get('web'))
        self.eager=m.get('eagerness','medium');self.pace=m.get('pace','fast')
        self.memory=None;self.prepared=None;self.recall_warning=''
        if self.recall:
            try:
                self.prepared=st.vault.prep(p)
                self.memory=Recall(p,prior_statements(st.vault,p['id']),self.prepared)
            except Exception:
                self.prepared=None
                self.recall_warning='Часть памяти недоступна. Продолжаю без этих материалов.'
                with contextlib.suppress(Exception):self.memory=Recall(p)
        try:self.library=Reading(p,self.prepared,self.recall)
        except Exception:self.library=None
        self.notes_task=None
        self.practice=Practice(self.memory,st.semantic,examples=False,profile=p)
        self.samples=Practice(self.memory,st.semantic,examples=True,profile=p) if self.demo else None
        self.pause=min(1.0,max(.26,float(m.get('pause',.4))))
        self.channels={}
        self.jobs=set();self.speak=None;self.turn=0
        self.pending=0;self.queue_lock=asyncio.Lock()
        self.last='';self.tip=None
        self.issued=False;self.deadline=0
        self.limit=min(120,max(1,int(m.get('minutes',15))))
        self.rate=[0,0]
        self.started=millis()
        self.last_guest=0
        self.epoch=0

    def start_job(self,coroutine):
        async def safe():
            try:await coroutine
            except asyncio.CancelledError:raise
            except Exception as err:
                logging.warning("Meeting worker %s",type(err).__name__)
                await self.send('warning',text='Этот фрагмент не обработан. Слушаю дальше.')
        task=asyncio.create_task(safe())
        self.jobs.add(task)
        task.add_done_callback(self.jobs.discard)
        return task

    async def send(self,kind,**data):
        if not self.closed:await self.st.broadcast(kind,id=self.id,**data)
    def cancel(self):
        self.epoch+=1
        self.channels={}
        self.practice.fragment=''
        for job in list(self.jobs):job.cancel()
        self.jobs.clear()
        self.pending=0

    async def close(self):
        self.closed=True
        self.cancel()
        if self.st.active is self:self.st.active=None
        if self.browser and not self.browser.closed:
            with contextlib.suppress(ConnectionError):
                await self.browser.send_json({'type':'finish'})
                await self.browser.close()

    async def audio(self,frame):
        if self.paused or self.closed or len(frame)<7 or len(frame)>16385:return
        ch=frame[0]
        if ch not in (1,2):return
        remote=ch==1
        if remote and self.live:
            # Relay directly to WebRTC; no ASR, retrieval or document tool is in this path.
            for client in tuple(self.st.channels):
                if not client.closed:await client.send_bytes(frame)
        if (len(frame)-1)%6:return
        block=np.frombuffer(frame,offset=1,dtype='<i2').astype(np.float32)/32768
        pcm=block.reshape(-1,3).mean(axis=1)
        if millis()-self.rate[ch-1]>75:
            self.rate[ch-1]=millis()
            await self.send('level',ch=ch,value=min(1,float(np.sqrt((pcm*pcm).mean()))*7))
        if self.live and remote:return
        if ch not in self.channels:self.channels[ch]=Channel(self.pause if remote else .33)
        for event,val in self.channels[ch].chunks(pcm):
            if event=='edge':
                if remote and val and self.speak:self.speak.cancel()
                await self.send('edge',ch=ch,talking=val)
                if remote and val:self.last_guest=millis()
            elif self.st.asr:
                if self.pending>=6:
                    await self.send('warning',text='Распознавание не успевает. Пропущен фрагмент.')
                    continue
                self.pending+=1
                self.start_job(self.decode(val,remote,self.epoch))

    async def decode(self,samples,remote,epoch):
        t=millis()
        try:
            async with self.queue_lock:
                text=fix(await asyncio.to_thread(self.st.asr.decode,samples))
                if not text or self.epoch!=epoch:return
                if remote:await self.analyze(text,False,t)
                else:
                    self.practice.fragment=''
                    self.practice.self_statements=[text]
                    await self.send('line',who='me',text=text,ms=millis()-t)
        finally:
            if epoch==self.epoch:self.pending=max(0,self.pending-1)

    async def preheat(self):
        # Opportunistic warm-up. Never put this in front of transport, VAD, or the user's first question.
        with contextlib.suppress(Exception):
            await self.st.model.warm()

    def background_notes(self,text,seq=None):
        if self.notes_task:self.notes_task.cancel()
        async def lookup():
            try:docs=await asyncio.to_thread(self.library.find,text) if self.library else []
            except Exception:docs=[]
            await self.send('manual',docs=docs,seq=seq)
        self.notes_task=self.start_job(lookup())

    async def analyze(self,text,force,t):
        self.last=text
        await self.send('line',who='guest',text=text,ms=millis()-t)
        if self.live:return
        self.background_notes(text)
        if self.speak:self.speak.cancel()
        handler=self.samples if self.demo and not force else self.practice
        ans=await asyncio.to_thread(handler.answer,text,force)
        if not ans:return
        self.turn+=1;self.tip=ans
        if not force and not self.demo:self.last=ans['question']
        await self.send('tip',tip=ans,turn=self.turn,ms=millis()-t,automatic=not force and not self.demo,
                        quiet=any(c.talking for c in self.channels.values()))
        if ans['kind']=='draft':
            self.speak=self.start_job(self.draft(ans,self.turn))

    async def draft(self,ans,turn):
        await self.send('drafting',turn=turn)
        try:
            # A fresh generation sees the actual question and role, never pre-written replies.
            msg=dict(question=ans['question'],prior=ans.get('prior',''),docs=ans.get('docs',[]))
            context=self.p['role'][:160]
            if self.recall:context+=' · '+self.p['meeting'][:220]
            context+=' · '+self.p['instructions'][:180]+' · '+self.p['style'][:100]
            async for delta in self.st.model.generate(msg,context):
                if turn!=self.turn:return
                await self.send('token',turn=turn,text=delta)
            await self.send('drafted',turn=turn)
        except asyncio.CancelledError:
            if turn==self.turn:await self.send('interrupted',turn=turn)
            raise
        except Exception:
            await self.send('interrupted',turn=turn)
            await self.send('warning',text='Черновик недоступен. Проверьте локальную модель.')

    async def command(self,m):
        if self.closed or m.get('id')!=self.id:return
        cmd=m.get('op')
        if cmd=='end':
            await self.close();return
        if cmd=='pause':
            self.paused=bool(m.get('pause'))
            self.cancel()
            if self.browser:await self.browser.send_json(dict(type='pause',paused=self.paused))
        if cmd=='stopvoice' and self.speak:self.speak.cancel()
        if self.paused:return
        if cmd=='ask' and not self.live:
            text=str(m.get('text','')).strip()[:900] or self.last
            if text:self.start_job(self.analyze(text,True,millis()))
        if cmd=='expand' and self.tip and not self.live:
            if self.speak:self.speak.cancel()
            self.speak=self.start_job(self.draft(self.tip,self.turn))
        if cmd=='probe' and self.live:
            text=str(m.get('text',''))[:700]
            self.background_notes(text,m.get('seq'))
            try:item=self.memory.lookup(text,live=True) if self.memory else None
            except Exception:item=None
            if item:await self.send('fact',item=item,seq=m.get('seq'))
        if cmd=='help':
            query=str(m.get('text',''))[:500]
            docs=await asyncio.to_thread(self.library.find,query) if self.library else []
            await self.send('manual',docs=docs)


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
        elif op=='prefs':
            file=st.vault.root/'preferences.dp'
            if 'values' in m:
                # Whitelist only non-sensitive UI choices. Never persist keys, API consent or billing settings.
                data=m['values']
                prefs={k:data[k] for k in ('speed','voice','delay','interrupt','volume','mute','keys','draftVoice','recall','minutes','eagerness','profile','pace')
                         if k in data and isinstance(data[k],(int,float,bool,str)) and len(str(data[k]))<35}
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
                'demo':sample_questions(profile,DEMO),'research':research_subject(profile)})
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
            key=str(m.get('key','')).strip()
            if key and (not key.startswith('sk-') or len(key)<20 or not key.isascii() or any(ch.isspace() for ch in key)):raise ValueError('Ключ должен начинаться с sk-')
            st.key=key
            await st.broadcast('status',**st.status())
        elif op=='prepare':
            if not st.initialized:raise ValueError('Подождите загрузки поиска')
            if st.job and not st.job.done():raise ValueError('Подготовка уже идёт')
            if m['mode']=='astra' and (not st.key or not m.get('agreed') or st.test):raise ValueError('Требуется ключ и разрешение расходовать API-кредиты')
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
            if not cur or cur.closed or cur.demo or cur.attached or cur.id!=m['id']:
                raise ValueError('Подключение уже завершено или используется.')
            previous=cur.browser
            cur.browser=None;cur.pair=secrets.token_urlsafe(28);cur.pairtime=millis()
            if previous is not None and not previous.closed:
                cur.start_job(previous.close())
            return web.json_response({'pair':cur.pair})
        elif op=='live':
            cur=st.active
            if st.test or not cur or not cur.live or cur.id!=m['id'] or not st.key or cur.issued or not cur.attached:
                raise ValueError('Голосовая сессия недоступна')
            cur.issued=True
            cur.deadline=millis()+cur.limit*60000
            sdp=await live.connect(st.key,m['sdp'],cur.p,cur.expert,cur.recall,cur.web,cur.eager,cur.pace)
            return web.json_response(dict(sdp=sdp))
        elif op=='voice':
            text=str(m['text']).strip()[:680]
            if not text:raise ValueError('Нет текста')
            data=await asyncio.to_thread(st.speaker.wave,text,int(m.get('voice',0)),int(m.get('rate',1)))
            return web.Response(body=data,content_type='audio/wav')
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
                if message.type==aiohttp.WSMsgType.BINARY and st.active and st.active.demo:
                    await st.active.audio(message.data)
        else:
            cur=st.active
            if not cur or cur.demo or cur.browser or not cur.pair or millis()-cur.pairtime>180000 or not hmac.compare_digest(cur.pair,str(hello.get('token',''))):
                raise PermissionError()
            joined=cur;cur.pair='';cur.browser=ws
            await ws.send_json(dict(type='paired',live=cur.live))
            async for message in ws:
                if cur.closed or cur.browser is not ws:break
                if message.type==aiohttp.WSMsgType.TEXT:
                    obj=json.loads(message.data)
                    if obj.get('op')=='attached' and not cur.attached:
                        cur.attached=True
                        await cur.send('attached',mic=bool(obj.get('mic')),device=str(obj.get('device',''))[:100])
                        if cur.recall_warning:await cur.send('warning',text=cur.recall_warning)
                        if not cur.live:cur.start_job(cur.preheat())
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
        if c and ((c.deadline and millis()>=c.deadline) or (not c.attached and not c.demo and millis()-c.pairtime>180000)):
            await c.send('expired')
            await c.close()

async def create(test=False):
    st=App(test)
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
    tasks=[asyncio.create_task(func) for func in (monitor(st),st.model.idle(),st.init())]
    async def close():
        if st.active:await st.active.close()
        for ws in list(st.channels):await ws.close()
        if st.job:tasks.append(st.job)
        if st.platform_job:tasks.append(st.platform_job)
        for t in tasks:t.cancel()
        await asyncio.gather(*tasks,return_exceptions=True)
        st.model.close()
        st.speaker.close()
        st.key=''
        await runner.cleanup()
    return st,close

async def serve():
    import threading
    st,close=await create('--test' in sys.argv)
    loop=asyncio.get_running_loop()
    def watcher():
        try:sys.stdin.buffer.read(1)
        except Exception:pass
        with contextlib.suppress(RuntimeError):loop.call_soon_threadsafe(st.quit.set)
    threading.Thread(target=watcher,daemon=True).start()
    print(json.dumps({'address':st.addr,'token':st.token}),flush=True)
    try:await st.quit.wait()
    finally:await close()

if __name__=='__main__':asyncio.run(serve())
