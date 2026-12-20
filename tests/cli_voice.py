"""Opt-in live test. ONLY the synthetic questions in handoff/LIVE_TEST.html can be used.

No API keys, no physical mic, no desktop profile. One explicitly requested Codex
voice session, no retry. The output folder contains synthetic text and timings.
"""
import argparse
import asyncio
import base64
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from handoff.cases import TRACKS


def parse():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--use-codex-limits', action='store_true', required=True)
    parser.add_argument('--suite',choices=tuple(TRACKS),required=True)
    parser.add_argument('--cases',default='S0',help='Ordered comma-separated IDs from handoff/cases.py')
    parser.add_argument('--save-wav',action='store_true',help='Save the synthetic replies locally for listening')
    parser.add_argument('--without-bank',action='store_true',help='Disable the technical bank, independently of profile memory')
    parser.add_argument('--without-profile',action='store_true',help='Hide resume from the model')
    args = parser.parse_args()
    args.ids = args.cases.split(',')
    available = {x[0] for x in TRACKS[args.suite][2]}
    if not set(args.ids)<=available or len(set(args.ids))!=len(args.ids):
        parser.error('Choose distinct IDs from '+', '.join(sorted(available)))
    return args


async def run(args):
    out = Path(tempfile.mkdtemp(prefix='qa-'+args.suite+'-',dir=ROOT/'runtime'))
    print('Output',out.relative_to(ROOT),flush=True)
    os.environ['PERSONA_DATA'] = str(out/'isolated')
    import server
    from vault import write
    from codex_client import environment
    assert server.DATA.resolve()==(out/'isolated').resolve()
    clips = json.JSONDecoder().raw_decode((ROOT/'handoff/LIVE_TEST.html').read_text('utf8').split('const suites=',1)[1])[0]
    selected = {c['id']:c for c in clips[args.suite] if c['id'] in args.ids}
    role,bio,cases = TRACKS[args.suite]
    questions = {i:q for i,_,q in cases}
    audio = {}
    manifest = []
    for key in args.ids:
        c = selected[key]
        assert c['q']==questions[key]
        audio['/'+key+'.wav'] = raw = base64.b64decode(c['sound'],validate=True)
        assert raw.startswith(b'RIFF') and 0<c['last']<=c['duration']<60000
        manifest.append(dict(id=key,question=c['q'],duration=c['duration'],last=c['last'],
                             sha256=hashlib.sha256(raw).hexdigest()))
    original = server.static

    async def conference(req):
        if req.path=='/call':
            return server.web.Response(content_type='text/html',text=(
                '<!doctype html><title>DotPersona QA conference 9AZ2</title>'
                '<audio id="guest" preload="auto"></audio>'))
        if req.path in audio:
            return server.web.Response(body=audio[req.path],content_type='audio/wav')
        return await original(req)
    server.static = conference
    st,close = await server.create(False)
    try:
        await st.ready.wait()
        profile = st.vault.save(dict(name='Демо · '+role,role=role,bio=bio,meeting='Техническое обсуждение',
                        style='Коротко, от первого лица, на русском языке.',library=args.suite,files=[]))
        enabled=bool(st.bank and st.bank.pack==args.suite and not args.without_bank)
        prefs = dict(profile=profile['id'],provider='codex',rag=enabled,recall=not args.without_profile,
                     minutes=min(15,2+len(args.ids)),keys=False)
        write(st.vault.root/'preferences.dp',prefs)
        meta = dict(suite=args.suite,profile=not args.without_profile,
                    plan=args.ids,scenario=bio if prefs['recall'] else '',variant=('rag-'+args.suite+'-v0121' if enabled else 'rag-off'),bank=st.bank_info if enabled else None,protocol='cli-voice-1',source='handoff/LIVE_TEST.html')
        voice=server.live.voice_instructions(profile,prefs['recall'])
        meta['instructionsSha256']=hashlib.sha256(json.dumps(voice,sort_keys=True).encode()).hexdigest()
        assert not st.key
        env = environment()
        env.setdefault('NODE_PATH',str(ROOT/'runtime'/'qa'/'node_modules'))
        payload = dict(base='http://'+st.addr,token=st.token,out=str(out),cases=manifest,
                       meta=meta,wav=args.save_wav,role=role)
        proc = await asyncio.create_subprocess_exec(shutil.which('node'),'tests/cli_voice.cjs',
                 stdin=subprocess.PIPE,env=env,cwd=ROOT,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        try:
            await asyncio.wait_for(proc.communicate(json.dumps(payload).encode()),125+80*len(manifest))
        finally:
            if proc.returncode is None:
                proc.terminate()
                await proc.wait()
        if proc.returncode:
            raise SystemExit(proc.returncode)
        assert not st.key
        assert not st.vault.list('meetings')
        for _ in range(120):
            if st.active is None:
                break
            await asyncio.sleep(.1)
        assert st.active is None, 'Session not closed'
        print('OK · session closed, no saved meeting, no API key',flush=True)
    finally:
        await close()

if __name__=='__main__':
    asyncio.run(run(parse()))
