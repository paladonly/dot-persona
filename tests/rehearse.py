"""Exercise autonomous local interview generation end to end on the fictional profile only."""
import os,sys,asyncio,time,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
os.environ['PERSONA_DATA']=str(ROOT/'runtime'/'eval-data')
import server,prep
from vault import demo_profile
async def run():
    start=time.monotonic()
    st,close=await server.create(True)
    try:
        await st.ready.wait()
        async def change(text,value):
            print(round(time.monotonic()-start,1),value,text,flush=True)
        mode='public' if '--public' in sys.argv else 'offline'
        p=demo_profile()
        data=await prep.prepare(p,st,'brief' if '--brief' in sys.argv else 'standard',mode,change)
        assert data['done']
        if mode=='public':print('Sources',[(r['title'][:45],r['excerpt'][:42]) for r in data['public']])
        if '--brief' not in sys.argv:
            result=data['docs']['05 · Черновики репетиции.md']
            assert 'Проверка решения' in result and result.count('**Вопрос**')==2
            print(result)
        print(len(data['docs']),'documents, OK')
    finally:await close()
if __name__=='__main__':asyncio.run(run())
