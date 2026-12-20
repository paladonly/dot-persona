"""Free rehearsal. Only here are curated practice cards allowed as examples."""
import re,time
from brain import Conversation,fix,clean,ASK,SKIP,BLOCK,DOMAIN,tags,CARDS,card_answer
from memory import changed,PERSONAL,ASPECTS,terms
import reference

def cue(title,line,details=None,kind='scenario'):
    return dict(title=title,cue=line,points=details or [],links=[],kind=kind,docs=[],keys=[])

# A short request for a decision can follow several statements split by local VAD.
# Only the user's current, unfinished question goes here. Never ingest generated replies.
FOLLOW_UP = re.compile(
    r'^(?:(?:а|и|ну|тогда|теперь|итак|в таком случае|с учетом этого) )*'
    r'(?:(?:что|как|с чего|где) (?:(?:тогда|мы|вы|будем|это|с этим|здесь|бы|нам|лучше|же) )*'
    r'(?:дела\w*|сдела\w*|реши\w*|поступ\w*|предлож\w*|посовету\w*|порекоменду\w*|'
    r'измен\w*|поменя\w*|провер\w*|нач\w*|уче\w*|выбер\w*|быть|действова\w*|исправ\w*|'
    r'оцен\w*|реализ\w*|организ\w*|оптимизир\w*|объясни\w*|поможет|дальше)|'
    r'считать это|како\w* (?:решение|вариант|подход|план|вывод|риски|шаги)|почему так)\b'
)

def constrained(q,previous):
    narrow=r'без (?:обла|интернет|внешн|cdn|си ди|публич|эс три|s3)|изолирован|закрыт.*(сет|контур)|нельзя.*(облак|cdn|интернет|s3)|запрещ|никак.*облак|облак.*нельзя|только (?:наши|локальн|свои)|нет (?:связи с )?интернет'
    image=r'медиа|картин|изображ|фот|файл|скан'
    if (re.search(narrow,q) and re.search(image,q+' '+previous)) or (re.search(narrow,previous) and re.search(image,q)):
        return cue('Закрытый контур','Оставлю файлы внутри контура. Для выдачи проверю права и подготовлю миниатюры.',
            ['Сначала проверю доступные локальные хранилища и ограничения сети. Ссылку свяжу с владельцем файла в 1С.',
             'Размеры и частоту чтения измерю до выбора схемы. Согласую восстановление файлов вместе с базой.'])
    if re.search(r'без брокер|брокер.*нельзя|без (?:очеред|кафк|kafka|rabbit)|запрет.*брокер',q):
        return cue('Без брокера','В одной транзакции запишу изменение и запись для отправки. Отправлю после фиксации.',
            ['Фоновый обработчик забирает порцию и передаёт по доступному протоколу. На приёме сохраняется идентификатор операции для повтора.'])
    if re.search(r'маленьк.*магазин|небольш.*магазин|магазин.*(?:20 |десять |двадцать )|без микросервис|не нужны микросерв|монолит.*остав|микросервисы запрещ',q):
        return cue('Небольшой масштаб','Начну с модулей в одном приложении и замеров. Отдельно вынесу только узкое место.',
            ['Оцениваю стоимость сопровождения, потребность в независимых релизах и распределённых транзакциях.'])
    if re.search(r'1с.*(?:недоступ|упал|лежит|не отвеча)|(?:недоступ|упал|лежит).*1с',q) and not re.search('не.*(принима|продаж|продать)|нельзя|без резерв',q):
        return card_answer(['availability'])
    if re.search('дважды|повтор|дубл|ключ тот же|тот же ключ|ключ прежн',q) and re.search('сумм.*измен|сумма другая|изменил.*сумм|другая сумма',q):
        return cue('Изменённый повтор','Сравню версию и данные. При том же ключе с другой суммой зафиксирую конфликт.')
    if re.search('одновремен|последн',q) and re.search(r'товар|единиц|штук',q) and not re.search('офлайн|нельзя|без ',q):
        return card_answer(['reserve'])
    if re.search(r'дважды|два раза|дубл|повторн',q) and re.search(r'оплат|платеж|заказ|уведомлен',q) and not re.search(r'измен|без |нельзя',q):
        return card_answer(['duplicates'])
    return None

class Practice:
    def __init__(self,recall,semantic,examples=True,profile=None):
        from roles import scope
        self.pack=scope(profile or getattr(recall,'profile',{}))
        self.recall=recall
        self.examples=examples and self.pack=='1c'
        self.conv=Conversation(semantic)
        self.recent=[]
        self.last_at=0
        self.fragment=''
        self.self_statements=[]
    def answer(self,text,force=False):
        text=fix(text)
        q=clean(text)
        if not q or BLOCK.search(q):
            self.fragment=''
            return None
        now=time.monotonic()
        if force or now-self.last_at>=8:self.fragment=''
        if now-self.last_at>24:self.recent=[];self.fragment=''
        previous=' '.join(self.recent[-2:])
        if not force and SKIP.search(q):
            self.fragment=''
            return None
        if not force and not ('?' in text or ASK.search(q) or q.startswith(('с кем ','над чем ','кого ','кому ','считать ','тогда ','назовите ','приведите ','оптимизируй','спроектиру','расскаж','поясни','а если ','а с ','а при ','а как ','а результат','а трудност','а проблем'))):
            if (not self.examples and len(q.split())>=2) or tags(q) or DOMAIN.search(q) or changed(q) or re.search(r'измен|теперь|вместо|сумм|ключ|прежн',q):
                self.recent.append(q)
                self.recent=self.recent[-6:]
                self.last_at=now
                if self.examples:self.fragment=q
                else:
                    fragment=text.strip().rstrip(' .!?')
                    self.fragment=(self.fragment+'. '+fragment if self.fragment else fragment)[-460:]
                if self.examples:self.conv.process(text)
            return None
        joined=bool(self.fragment and len(text)<=220 and len(q.split())<=14 and FOLLOW_UP.match(q))
        if joined:
            text=self.fragment+'. '+text
            q=clean(text)
        self.last_at=now
        self.fragment=''
        def finish(r):
            if r is not None:
                r['question']=text
                r.setdefault('docs',[])
                r['prior']=previous[-230:] if not joined and q.startswith(('а ','тогда ','и ','почему','каким','втор')) else ''
                if self.self_statements and re.search('втор|перв|последн|эт[оу]|про него|упомян',q):
                    r['prior']+=' Последний ответ пользователя: '+self.self_statements[-1][:280]
                self.recent.append(q)
                self.recent=self.recent[-6:]
            return r
        hit=self.recall.lookup(text) if self.recall else None
        if hit:
            chunks=re.split('(?<=[.!?]) ',hit['text'])
            matches=chunks
            if re.search('кем|команд|кто|коллег',q):
                matches=[x for x in chunks if re.search(ASPECTS['people'][1],clean(x))] or chunks
            elif re.search('как .*решил|как .*справил|как .*устранил',q):
                matches=[x for x in chunks if re.search(ASPECTS['role'][1],clean(x))] or chunks
            target=terms(q)
            line=max(matches,key=lambda x:len(terms(x)&target))
            return finish(cue('Из профиля · '+hit['source'],line[:140],[hit['text']],'fact'))
        if self.examples:
            variant=constrained(q,previous)
            if variant:return finish(variant)
        if re.search(r'(?:был[оаи]?|у вас|в вашем|на проекте|работали|сталкивались|сколько.*лет|ваш опыт|ваши обязанности|какие.*проекты|ваш[аи] рол)',q) and PERSONAL.search(q) and 'бы ' not in q and not re.search('как бы|если|представ|что будет',q):
            return finish(cue('Проверить опыт','Опирайтесь на факты. Таких деталей в выбранном профиле я не нашёл.',[],'missing'))
        novel=changed(re.sub('представ[а-я]*|допустим','',q)) or changed(re.sub('представ[а-я]*|допустим','',previous[-170:])) or re.search('наоборот|иначе|пересмотр|отмен|опроверг|вторую|первую|другое услов|альтернатив|теперь|другой вариант',q)
        if not self.examples:
            # In a real local call, never respond with an interview answer or a topic card.
            if not (force or len(q.split())>=3 or previous or tags(q) or '?' in text or ASK.search(q)):return None
            docs=[d for d in reference.lookup(text,2) if d['exact']] if self.pack=='1c' else []
            if docs and not novel and re.search(r'что (?:делает|возвращает|такое)|для чего |синтаксис',q):
                d=docs[0]
                sentence=d['summary'].split('. ')[0]
                if 8<len(sentence)<=150 and 'Тип:' not in sentence:
                    c=cue(d['title'],sentence.rstrip('.')+'.',[d['summary']],'ref')
                    c['docs']=docs[:1]
                    return finish(c)
            draft=cue('Новый вопрос','',[],'draft')
            draft['docs']=docs[:1]
            return finish(draft)
        if not novel:
            result=self.conv.process(text,force)
            if result and result.get('kind')!='similar':return finish(result)
        if force or tags(q) or DOMAIN.search(q) or previous or len(q.split())>=5:
            r=cue('Новый вопрос','',[],'draft')
            if not novel:
                r['docs']=[d for d in reference.lookup(text,1) if d['exact']]
            return finish(r)
        return None
