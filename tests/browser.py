"""Ephemeral loopback test, isolated browser profile, no real microphone, external API or customer data."""
import os,sys,subprocess,asyncio,json,shutil
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import tempfile
os.environ['PERSONA_DATA']=tempfile.mkdtemp(prefix='roles-ui-',dir=ROOT/'runtime') if '--roles' in sys.argv else str(ROOT/'runtime'/'role-eval-data')
import server

async def run():
    original=server.static
    async def conference(req):
        if req.path=='/call':
            return server.web.Response(content_type='text/html',text='<!doctype html><title>DotPersona Synthetic Conference 5H92</title><h1>Test conference</h1><audio id="guest" src="/guest.wav"></audio>')
        if req.path in ['/guest.wav','/mine.wav']:
            own=int(req.path=='/mine.wav')
            guest='С кем вы работали на проекте Маяк?' if '--integrated' in sys.argv else ('Как быть, если платёжная система дважды прислала уведомление об оплате?' if '--draft' in sys.argv else 'Что делает метод Получить из временного хранилища?')
            speech=[guest, 'У нас есть внешний идентификатор операции.'][own]
            audio=await asyncio.to_thread(st.speaker.wave,speech,own,2-own)
            return server.web.Response(body=audio,content_type='audio/wav')
        return await original(req)
    server.static=conference
    st,close=await server.create(True)
    try:
        await st.ready.wait()
        env={k:v for k,v in os.environ.items() if not k.startswith(('OPENAI_', 'ELECTRON_'))}
        exe=shutil.which("node")
        env.setdefault('NODE_PATH',str(ROOT/'runtime'/'qa'/'node_modules'))
        script='tests/roles_ui.cjs' if '--roles' in sys.argv else 'tests/webrtc.cjs' if '--webrtc' in sys.argv else 'tests/integrated.cjs' if '--integrated' in sys.argv else 'tests/browser.cjs'
        if '--integrated' in sys.argv:
            assert st.test
            st.key='synthetic-test-mode-does-not-permit-cloud'
        p=await asyncio.create_subprocess_exec(exe,script,*sys.argv[1:],stdin=subprocess.PIPE,cwd=ROOT,
                    creationflags=subprocess.CREATE_NO_WINDOW,env=env)
        payload=json.dumps(dict(base='http://'+st.addr,token=st.token))
        try:
            await asyncio.wait_for(p.communicate(payload.encode()),75)
        finally:
            if p.returncode is None:p.terminate();await p.wait()
        if p.returncode:raise SystemExit(p.returncode)
    finally:
        await close()
if __name__=='__main__':asyncio.run(run())
