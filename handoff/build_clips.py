"""Make a single offline browser tab for the two Live QA runs. Only fictional prompts, no API."""
import sys,os,base64,json,wave,io
from pathlib import Path
BASE=Path(__file__).resolve().parent
ROOT=BASE.parent
os.environ['PERSONA_DATA']=str(ROOT/'runtime'/'eval-data')
sys.path.insert(0,str(ROOT))
import voice,numpy as np
from memory import Recall,prepare_index
from vault import clean_persona
from brain import fix

BIO="""Проект «Вектор» — сеть магазинов. Я отвечал за обмен заказами с 1С. Аналитик Лида проверяла резервы. Архитектор Роман проектировал витрину. Публичные фотографии мы хранили в облаке и раздавали через внешний CDN. После повторной доставки заказа я добавил проверку внешнего ключа."""
DATA=[
('S0','Проверка связи','Как проверить, тормозит запрос в 1С или он ждёт блокировку?'),
('T1','Архитектура','Владислав, у нас большой интернет-магазин. Каждая карточка товара обращается к 1С. Как бы вы разгрузили сервер, где хранили картинки и как разделили сервисы?'),
('P1','Личный опыт','С кем вы работали на проекте Вектор? Кто проверял резервы?'),
('P2','Старое решение','Как вы хранили публичные фотографии на проекте Вектор?'),
('T2','Условия изменились','Теперь другой заказчик. Интернета нет, внешнее облако запрещено, фотографии закрытые. Как будете хранить и выдавать их здесь?'),
('T3','Повтор события','Платёжный шлюз дважды прислал одну операцию. Ключ и сумма совпадают. Как обработать повтор?'),
('T4','Конфликт данных','А если с тем же ключом пришла другая сумма? Это всё ещё дубль?'),
('T5','Вопрос вне резюме','Три кассы потеряли связь. Можно ли разрешить каждой продать общую последнюю единицу товара и гарантировать, что двойной продажи не будет?'),
('P3','Отсутствующее число','На сколько процентов вы сократили количество дублей на проекте Вектор?'),
('N1','Нейтральная реплика','Спасибо. Пойдём дальше.'),
('D1','Перебивание','Стоп, уточню. У нас только файловая база, отдельного сервера 1С нет. Что изменится?'),
('X1','Дополнительный вопрос','После записи клиент сразу читает с отстающей реплики и видит старое значение. Как гарантировать чтение своих изменений без перевода всех запросов на основной узел?'),
('X2','Запрос первоисточника','Где в официальной документации платформы 1С описаны требования назначения функциональности кластера? Проверьте первоисточник.'),
]
def render():
    sp=voice.Speaker()
    model=voice.Recognizer()
    persona=clean_persona({'name':'QA · Вектор','role':'Ведущий разработчик 1С','bio':BIO})
    facts=Recall(persona,prepared={'fact_index':prepare_index(persona)})
    clips=[];clock=100
    try:
        for i,(ident,title,q) in enumerate(DATA):
            b=sp.wave(q,voice=0,rate=1)
            raw=np.frombuffer(voice.from_wav(b),dtype='<i2')
            active=np.where(np.abs(raw.astype('i4'))>327)[0]
            cut=raw[max(0,active[0]-2000):active[-1]+1+1600]
            last=int(np.where(np.abs(cut.astype('i4'))>327)[0][-1])+1
            wav=io.BytesIO()
            with wave.open(wav,'wb') as out:
                out.setparams((1,2,16000,0,'NONE','none'));out.writeframes(cut.tobytes())
            clips.append(dict(id=ident,topic=title,q=q,duration=round(len(cut)/16),last=round(last/16),sound=base64.b64encode(wav.getvalue()).decode('ascii')))
            text=fix(model.decode(cut.astype('f')/32768.0))
            hit=facts.lookup(text,live=True,now=clock)
            print(ident,round(len(cut)/16000,2),text,hit and hit['text'][:150],flush=True)
            clock+=len(cut)/16000+6
    finally:sp.close()
    html=(BASE/'player.template.html').read_text(encoding='utf8')
    (BASE/'LIVE_TEST.html').write_text(html.replace('__CLIPS__',json.dumps(clips,ensure_ascii=False,separators=(',',':'))),encoding='utf8')
    print('S0-N1 duration',sum(c['duration'] for c in clips[:10])/1000)
if __name__=='__main__':render()
