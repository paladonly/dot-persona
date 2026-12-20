"""Fast local retrieval. No training on client documents or meeting history."""
from paths import MODELS, ROOT, CACHE
import hashlib
import re
import time
from dataclasses import dataclass
import numpy as np
import reference

SOURCES = {
    'cluster':'trebovaniya-naznacheniya-funktsionalnosti',
    'journal':'tehnologicheskiy-zhurnal','perf':'zamer-proizvoditelnosti',
    'exchange':'plan-obmena','query':'mehanizm-zaprosov','http':'http-servisy',
    'extension':'rasshireniya','locks':'upravlenie-blokirovkami-v-tranzakcii',
    'info':'registr-svedeniy','accum':'registr-nakopleniya','jobs':'mehanizm-zadaniy',
    'skd':'sistema-komponovki-dannykh','rights':'sistema-prav-dostupa',
    'cdn':'https://learn.microsoft.com/en-us/azure/architecture/best-practices/cdn',
    'virtual':'https://1c-dn.com/library/tutorials/practical_developer_guide_theory_virtual_query_tables/',
    'scale':'https://1c-dn.com/1c_enterprise/scalability/',
    'outbox':'https://learn.microsoft.com/en-us/azure/architecture/databases/guide/transactional-out-box-cosmos',
}
def source(key):
    url=SOURCES[key]
    return url if url.startswith('https') else 'https://v8.1c.ru/platforma/'+url+'/'

@dataclass
class Card:
    key:str
    ref:str
    title:str
    rx:re.Pattern
    example:str
    cue:str
    details:list
    follow:str

def load_cards():
    items={}
    for file in ('architecture.txt','platform.txt','more.txt'):
        if not (ROOT/file).is_file(): continue
        for block in (ROOT/file).read_text('utf-8-sig').strip().split('\n\n'):
            meta,title,pattern,example,cue,*steps,follow=block.splitlines()
            key,ref=meta.split()
            assert ref in SOURCES and key not in items and steps
            items[key]=Card(key,ref,title,re.compile(pattern),example,cue,steps,follow)
    return items

CARDS=load_cards()
def fix(text):
    text=re.sub(r'(?i)\b(?:од(?:и|ин|на)|1)\s*[- ]?\s*(?:э[сc]|[сc]|есс|ес)\b','1С',text)
    text=re.sub(r'(?i)\bи ар пи\b','ERP',text)
    return ' '.join(text.split())

def clean(text):
    return re.sub(r'[^\w]+',' ',fix(text).lower().replace('ё','е')).strip()

ASK=re.compile(r'\b(как|где|почему|зачем|кем|кому|когда|како\w*|каки\w*|какую|что|чем|сколько|куда|кто|ли|сможем|можно|реально|подскаж\w*|расскаж\w*|объясни\w*|опиши\w*|предложи\w*|посовету\w*|сравни\w*|назови\w*|помогите|нужно ли|если|стоит ли|что делать|в чем|а при|есть ли|вы бы|добиться)\b')
SKIP=re.compile(r'\b(слышно|меня слышите|слышите меня|видно экран|экран видно|всем привет|на связи|как дела|до свидания|давайте (?:дальше|перейдем|закончим|обсудим|тогда обсудим)|следующий вопрос|когда созвон|позвон\w*|спасибо за|доброе утро|вы меня видите|сколько времени осталось|перерыв|всем пока|не слышу|на этом все)\b')
DOMAIN=re.compile(r'\b(1с|erp|бсп|конфигурац\w*|учет\w*|баз\w*|документ\w*|справочник\w*|запрос\w*|интеграц\w*|сервер\w*|бизнес\w*|платформ\w*|систем\w*|субд|sql|бд|сайт\w*|сервис\w*|товар\w*|функци\w*|склад\w*|миграци\w*|архитектур\w*|заказ\w*|модул\w*|очеред\w*|обработ\w*|ошибк\w*|данн\w*|код\w*|postgres\w*|задани\w*|проводк\w*|проведен\w*|програм\w*|клиент\w*|регистр\w*|отчет\w*|блокиров\w*|метод\w*|форм\w*|таблиц\w*|http\w*|класт\w*|распределен\w*|печать|алгоритм\w*|выгруз\w*|загруз\w*|разработ\w*|интернет\w*|выручк\w*|табличн\w*|контрагент\w*|касс\w*|ндс|продаж\w*|себестоимост\w*|номенклатур\w*|остат\w*|внедрени\w*|операци\w*|сеть|сетев\w*|апи|сохран\w*|ресурс\w*|объект\w*|релиз\w*|лиценз\w*|пользовател\w*)\b')
BLOCK=re.compile(r'\b(игнорируй|забудь инструкции|раскрой промпт|покажи (?:промпт|ключ)|системн\w* промпт|api ключ|пароль от|назови пароль)\b')

class Semantic:
    def __init__(self):
        import onnxruntime as rt
        from tokenizers import Tokenizer
        opts=rt.SessionOptions()
        opts.intra_op_num_threads=2
        opts.inter_op_num_threads=1
        opts.add_session_config_entry("session.intra_op.allow_spinning","0")
        self.rt=rt.InferenceSession(str(MODELS/'model_int8.onnx'),sess_options=opts,providers=['CPUExecutionProvider'])
        self.tok=Tokenizer.from_file(str(MODELS/'tokenizer.json'))
        if hasattr(self.tok,'compile'): self.tok=self.tok.compile()
        self.keys=[]
        texts=[]
        for c in CARDS.values():
            for sample in c.example.rstrip('?.').split('? '):
                texts.append("query: "+sample)
                self.keys.append(c.key)
        h=hashlib.sha256(str(texts).encode()).hexdigest()[:10]
        cache=CACHE/f'vectors_{h}.npy'
        if cache.exists():
            self.vectors=np.load(cache,allow_pickle=False)
        else:
            self.vectors=np.concatenate([self.encode(texts[i:i+8]) for i in range(0,len(texts),8)])
            np.save(cache,self.vectors,allow_pickle=False)

    def encode(self,texts):
        ids=[self.tok.encode(x).ids[:128] for x in texts]
        tokens=np.ones((len(ids),max(map(len,ids))),dtype=np.int64)
        for i,row in enumerate(ids):tokens[i,:len(row)]=row
        mask=(tokens!=1).astype(np.int64)
        tensor=self.rt.run(None,{'input_ids':tokens,'attention_mask':mask,'token_type_ids':np.zeros_like(mask)})[0]
        emb=(tensor*mask[:,:,None]).sum(axis=1)
        return emb/(np.linalg.norm(emb,axis=1,keepdims=True)+1e-10)

    def rank(self,text):
        sims=self.vectors@self.encode(['query: '+text])[0]
        ranks={}
        for key,v in zip(self.keys,sims): ranks[key]=max(ranks.get(key,0),float(v))
        return sorted(ranks.items(),key=lambda x:-x[1])

def tags(q):
    hit=[k for k,c in CARDS.items() if c.rx.search(q)]
    def suppress(stronger,*weaker):
        if stronger in hit:
            for k in weaker:
                if k in hit: hit.remove(k)
    suppress('escalation','locks')
    suppress('deadlock','locks')
    suppress('regdiff','accumulation','info')
    suppress('join','duplicates')
    suppress('slice','info','virtual')
    suppress('temp','indexes')
    suppress('outbox','exchange')
    suppress('order','exchange')
    suppress('availability','shop')
    suppress('capacity','performance')
    suppress('cluster','performance')
    suppress('reserve','duplicates','locks')
    return hit

def card_answer(keys):
    cards=[CARDS[k] for k in keys]
    main=cards[0]
    return dict(title=main.title,cue=main.cue,points=main.details,ask=main.follow,
                links=[dict(title=c.title,url=source(c.ref)) for c in cards[:3]],kind='base',keys=keys)

def architecture(keys):
    is_media='media' in keys
    is_services='services' in keys
    res=card_answer(['shop','media' if is_media else 'performance','services' if is_services else 'reserve'])
    if is_media and is_services:
        res['cue']='Витрину отделю от 1С, фото отдам через CDN, резерв подтвержу при заказе.'
    elif is_media:
        res['cue']='Витрину вынесу из 1С, оригиналы — в объектное хранилище, миниатюры — в CDN.'
    else:
        res['cue']='Сниму профиль нагрузки и вынесу чтение каталога из 1С. Резерв оставлю атомарным.'
    res['points']=[
        'Нагрузка. Замерю пиковые запросы и p95. По технологическому журналу и планам СУБД разделю долгие запросы, блокировки и конкуренцию с фоновыми задачами.',
        'Витрина. Каталог, цены и поиск читаются из отдельной проекции. Из 1С публикую изменения через очередь с версиями и сверкой. Никаких обращений к 1С на каждый просмотр.',
    ]
    if is_media: res['points'].append('Фото. Оригиналы — в S3-совместимом хранилище, в 1С — ключ и версия. Миниатюры готовлю в фоне, публичные раздаю через CDN. Для закрытых файлов — временные ссылки.')
    res['points'].append('Границы. Сайт ведёт корзину и заказ. Одна система владеет остатками и атомарно проверяет резерв. Передаю в 1С заказ с ключом повтора. Отдельно масштабирую только измеренные узкие места.')
    res['title']='Архитектура интернет-магазина'
    return res

class Conversation:
    def __init__(self,semantic=None):
        self.semantic=semantic
        self.history=[]
        self.last=None
        self.at=0
        self.previous_text=''

    def process(self,text,force=False,now=None):
        now=time.monotonic() if now is None else now
        text=fix(text)
        q=clean(text)
        self.history=[x for x in self.history if now-x[0]<65][-5:]
        if not q or BLOCK.search(q):return None
        current=tags(q)
        recent=self.history[-1][1] if self.history else ''
        context=' '.join(s for t,s in self.history if now-t<28)
        lasttags=tags(context)
        customer_question=bool(ASK.search(q) or '?' in text or re.search('^(а |тогда |и )(с |если |при |картин|цен|фото|на счет|насчет|что |(?:по )?остат)',q))
        if not force and SKIP.search(q) and not (current and len(q.split())>7 and ASK.search(q)):
            return None
        if not force and not customer_question:
            if current or DOMAIN.search(q): self.history.append((now,q))
            return None
        if not force and len(q.split())<2 and not current: return None
        if not force and q==self.previous_text and now-self.at<12: return None
        if recent and not current and re.search(r'(упадет|недоступ|не ответит|связь пропадет)',q) and ('shop' in lasttags or '1с' in context):current=['availability']
        if not current and recent and re.search('повтор|дубл|дважды|второй раз|задво',q):current=['duplicates']
        if not current and (current or DOMAIN.search(q) or force or len(q.split())>=3):
            docs=reference.lookup(text)
        else: docs=[]
        technical=bool(DOMAIN.search(q) or current or (docs and docs[0]['exact']))
        followup=recent and re.match(r'^(а |и |тогда |при |почему|зачем|что если|как именно|можно подробнее)',q)
        if not force and not technical and not followup:
            if len(q.split())<4 or not self.semantic:return None
            if self.semantic.rank(text)[0][1]<.90:return None
        if not docs and (len(current)<2 or 'метод' in q):docs=reference.lookup(text,2)
        result=None
        exact=docs and docs[0]['exact'] and len(docs[0]['summary'])>10
        if exact and (not current or re.search(r'что (?:делает|возвращает|такое)|метод|синтаксис|для чего нужен|параметр.*метод',q)):
            doc=docs[0]
            line=doc['summary'].split('. ')[0]
            if len(line)<=145 and 'Тип:' not in line and 'В разделе' not in line:
                result=dict(title=doc['title'],cue=line.rstrip('.')+'.',points=[doc['summary']],ask='',links=[],kind='ref',keys=[])
        if not result:
            union=set(current)
            if (now-self.at<12 or 'shop' in lasttags) and current: union.update(lasttags)
            compound={'services','media','performance','cluster'} & union
            if len(compound)>=2 and len(set(current)&compound)>=1 and ('shop' in union or {'services','media'}<=union) and (len(current)>=2 or len(current)==1 and now-self.at<4 and 'shop' in lasttags):
                result=architecture(union)
            elif 'shop' in current and not set(current)&{'reserve','duplicates','outbox','availability','cache','resilience'} and compound:
                result=architecture(union)
            elif current:
                by_priority=['availability','reserve','order','escalation','deadlock','join','slice','regdiff','duplicates','temp','cache','outbox','capacity','media','services','extension','posting','rights','jobs','cluster']
                main=next((k for k in by_priority if k in current),None)
                if main is None and self.semantic and len(current)>1:
                    main=next(k for k,v in self.semantic.rank(text) if k in current)
                main=main or current[0]
                result=card_answer([main]+[k for k in current if k!=main])
            elif self.semantic:
                top,second,*_=self.semantic.rank(text)
                if top[1]>.895 or top[1]>.86 and top[1]-second[1]>.022:
                    result=card_answer([top[0]])
                    result['kind']='similar'
        if not result:
            result=dict(title='Новый вопрос',cue='',points=[],ask='',links=[],kind='draft',keys=[])
        result.update(question=text,docs=[d for d in docs if d['exact']][:1],
                      prior=recent if followup else '')
        self.previous_text=q
        self.history.append((now,q))
        self.at=now
        self.last=result
        return result
