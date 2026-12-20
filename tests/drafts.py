"""Exercise the actual CPU model with open questions. For manual quality inspection only."""
import asyncio,os,sys,time,json,hashlib
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
os.environ['PERSONA_DATA']=str(ROOT/'runtime'/'eval-data')
from paths import RUNTIME
import engine
if '--candidate' in sys.argv:
    file=ROOT/'runtime/downloads/Qwen3.5-4B-Q4_K_M.gguf'
    with file.open('rb') as f:
        assert hashlib.file_digest(f,'sha256').hexdigest()=='00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4'
    engine.MODEL=file
async def run():
    m=engine.LocalModel()
    items=[]
    try:
        questions=[
          'Продажи идут в трёх регионах без постоянной связи. Как сохранить уникальность номеров заказов без блокировки филиала?',
          'Витрина передаёт заказы в 1С. Что делать, если нельзя возвращать клиенту подтверждение до проведения заказа?',
          'В нашей системе SQL выполняется быстро, но десятки пользователей одновременно проводят документы по одному складу и жалуются на задержки. Как проверить узкое место?',
          'Есть три кассы с разрывами связи. Как не продать последнюю единицу товара дважды, когда связи нет?',
          'Как выбирать между сагой и одной транзакцией при оформлении заказа?',
          'Картинки товаров хранятся в базе и раздувают бэкапы. Как их обслуживать без интернета и внешнего облака?'
        ]
        for q in questions:
            start=time.monotonic();first=None;content=''
            async for delta in m.generate({'question':q},'ведущий разработчик 1С'):
                if not first:first=time.monotonic()
                content+=delta
            row={'q':q,'draft':content,'first':round(first-start,2),'end':round(time.monotonic()-start,2)}
            print(row,flush=True)
            items.append(row)
        name='drafts-4.json' if '--candidate' in sys.argv else 'drafts-2.json'
        (RUNTIME/name).write_text(json.dumps(items,ensure_ascii=False,indent=2),encoding='utf8')
    finally:m.close()
asyncio.run(run())
