"""Exercise autonomous local interview generation end to end on the fictional profile only."""
import os,sys,asyncio,time,argparse,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
os.environ['PERSONA_DATA']=tempfile.mkdtemp(prefix='rehearsal-',dir=ROOT/'runtime')
import server,prep,roles
async def run(args):
    start=time.monotonic()
    st,close=await server.create(True)
    try:
        await st.ready.wait()
        async def change(text,value):
            print(round(time.monotonic()-start,1),value,text,flush=True)
        mode='public' if args.public else 'offline'
        p=st.vault.save(roles.sample_profile(args.role))
        data=await prep.prepare(p,st,'brief' if args.brief else 'standard',mode,change)
        assert data['done']
        if mode=='public':print('Sources',[(r['title'][:45],r['excerpt'][:42]) for r in data['public']])
        if args.role != '1c':
            assert not any('1С' in v or '1c.ru/' in v for v in data['docs'].values())
        if not args.brief:
            result=data['docs']['05 · Черновики репетиции.md']
            assert 'Проверка решения' in result and result.count('**Вопрос**')==2
            print(result)
        print(len(data['docs']),'documents, OK')
    finally:await close()
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--role',choices=['python','1c','open'],default='python')
    parser.add_argument('--brief',action='store_true',help='Skip local model interview rounds')
    parser.add_argument('--public',action='store_true',help='Read allowlisted online documentation')
    args=parser.parse_args()
    if args.role=='open' and args.public:
        parser.error('No preselected public documentation for a custom profession.')
    asyncio.run(run(args))
