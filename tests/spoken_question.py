"""Play the handoff recordings into the real local UI on an isolated fictional profile. No OpenAI calls."""
from pathlib import Path
import os,asyncio,sys,tempfile,subprocess,shutil,json
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root))
os.environ['PERSONA_DATA']=tempfile.mkdtemp(prefix='qa-pulse-',dir=root/'runtime')
import server,prep
PY_BIO=(root/'handoff'/'ASTRA_GPT_LIVE.md').read_text(encoding='utf8').split('~~~text\n',1)[1].split('\n~~~',1)[0].strip()
assert PY_BIO.startswith('Проект «Пульс»')
async def run():
    st,close=await server.create(True)
    try:
        await st.ready.wait()
        profile=st.vault.save(dict(name='QA · Пульс',role='Python-разработчик',meeting='Встреча по архитектуре сервисов на Python, FastAPI и asyncio.',bio=PY_BIO, instructions='Я Python-разработчик. Помоги ответить на текущий вопрос с учётом его условий. Различай прошлый опыт и новое решение. Не выдумывай факты и цифры.',style='По-русски, от первого лица, сразу с сути. В наушники одну короткую фразу и при необходимости ещё одну.'))
        async def update(*a):pass
        data=await prep.prepare(profile,st,'brief','offline',update)
        assert data['done'] and st.test
        generate=st.model.generate
        questions=[]
        async def watch(msg,context=''):
            questions.append(msg['question'])
            print('Actual local draft input',msg['question'],flush=True)
            async for delta in generate(msg,context):yield delta
        st.model.generate=watch
        proc=await asyncio.create_subprocess_exec(shutil.which('node'),str(Path(__file__).with_name('spoken_question.cjs')),stdin=subprocess.PIPE,cwd=root,creationflags=subprocess.CREATE_NO_WINDOW,env={k:v for k,v in os.environ.items() if not k.startswith(('ELECTRON_', 'OPENAI_'))})
        payload={'base':'http://'+st.addr,'token':st.token,'player':(root/'handoff'/'LIVE_TEST.html').as_uri()}
        try:
            await asyncio.wait_for(proc.communicate(json.dumps(payload).encode()),90)
        finally:
            if proc.returncode is None:proc.terminate();await proc.wait()
        if proc.returncode:raise SystemExit(proc.returncode)
        assert any(all(w in q.lower() for w in ('яд','вычислен','измен')) for q in questions),questions
        print('OK: constraints survived ASR segmentation. Review the draft content separately.')
    finally:
        await close()
asyncio.run(run())
