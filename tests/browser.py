"""Ephemeral loopback test, isolated browser profile, no real microphone, external API or customer data."""
import os,sys,subprocess,asyncio,json,shutil
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import tempfile
os.environ['PERSONA_DATA']=tempfile.mkdtemp(prefix='openai-ui-',dir=ROOT/'runtime')
import server

async def run():
    import base64
    clips=json.JSONDecoder().raw_decode((ROOT/'handoff/LIVE_TEST.html').read_text('utf8').split('const suites=',1)[1])[0]
    original=server.static
    async def conference(req):
        if req.path=='/call':
            return server.web.Response(content_type='text/html',text='<!doctype html><title>DotPersona Synthetic Conference 5H92</title><h1>Test conference</h1><audio id="guest" src="/guest.wav"></audio>')
        if req.path in ['/guest.wav','/mine.wav']:
            clip=clips['1c'][2] if req.path=='/guest.wav' else clips['python'][0]
            audio=base64.b64decode(clip['sound'],validate=True)
            return server.web.Response(body=audio,content_type='audio/wav')
        return await original(req)
    server.static=conference
    st,close=await server.create(True)
    try:
        await st.ready.wait()
        env={k:v for k,v in os.environ.items() if not k.startswith(('OPENAI_', 'ELECTRON_'))}
        exe=shutil.which("node")
        env.setdefault('NODE_PATH',str(ROOT/'runtime'/'qa'/'node_modules'))
        script='tests/bank-ui.cjs' if '--bank' in sys.argv else 'tests/roles_ui.cjs' if '--roles' in sys.argv else 'tests/webrtc.cjs' if '--webrtc' in sys.argv else 'tests/integrated.cjs'
        if '--windows' in sys.argv:
            import contextlib,math,struct
            from vault import write
            from tests.book_fixture import demo_index
            script='tests/windows-ui.cjs'
            assert st.test
            st.key='synthetic-test-mode-does-not-permit-cloud'
            write(st.vault.root/'preferences.dp',{'interrupt':True,'provider':'live','keys':True,'pace':'fast'})
            st.book=demo_index()
            st.book_info=st.book.info
            block=b''.join(struct.pack('<h',int(7300*math.sin(2*math.pi*i/60))) for i in range(960))
            @contextlib.asynccontextmanager
            async def simulated():
                class Audio:
                    async def readexactly(self,n):
                        assert n==len(block)
                        await asyncio.sleep(.02)
                        return block
                yield Audio()
            server.windows_output=simulated
        if script=='tests/bank-ui.cjs':
            # HTTP status and the initial WebSocket push must agree. Keep the
            # server test gate active so this fixture can never open a session.
            assert st.test and not st.key
            st.cli_info={'state':'ready','version':'test'}
        if script=='tests/integrated.cjs':
            assert st.test
            st.key='synthetic-test-mode-does-not-permit-cloud'
            # The peer, transcription text and microphone are synthetic. Test mode refuses real network calls.
            old=server.Meeting.audio
            async def mock_mic(self,frame):
                await old(self,frame)
                if frame[0]==2 and self.near and not getattr(self,'fake_sent',False):
                    self.fake_sent=True
                    await self.send('line',who='me',text='У нас есть внешний идентификатор операции.')
            server.Meeting.audio=mock_mic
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
