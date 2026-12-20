"""Synthetic Russian prompts only. No sound device, microphone or API connection."""
import os,sys,asyncio,time,json,statistics
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
os.environ['PERSONA_DATA']=str(ROOT/'runtime'/'eval-data')
import server,voice,numpy as np
from vault import demo_profile
from local import Practice
from memory import Recall
from brain import fix

async def run():
    t0=time.monotonic()
    st,close=await server.create(True)
    try:
        await st.ready.wait()
        await st.platform_library()
        print('Startup seconds',round(time.monotonic()-t0,2),'ASR',st.asr.name,'1C',st.docs,flush=True)
        persona=demo_profile()
        practice=Practice(Recall(persona),st.semantic)
        records=[]
        for i,prompt in enumerate(server.DEMO):
            audio=voice.from_wav(st.speaker.wave(prompt,0,1))
            signal=np.frombuffer(audio,dtype='<i2').astype(np.float32)/32768
            samples=np.concatenate([signal,np.zeros(voice.RATE*2,dtype=np.float32)])
            ch=server.Channel(.39)
            row={'id':i,'question':prompt,'fragments':[]}
            for offset in range(0,len(samples),512):
                for event,val in ch.chunks(samples[offset:offset+512]):
                    if event!='utterance':continue
                    start=time.monotonic()
                    decoded=fix(st.asr.decode(val))
                    a=time.monotonic()
                    answer=practice.answer(decoded)
                    b=time.monotonic()
                    said=answer['cue'] if answer else ''
                    if said:st.speaker.wave(said,1,2)
                    c=time.monotonic()
                    fragment={'text':decoded,'cue':said,'kind':answer.get('kind','') if answer else 'skip','ms_rec':round((a-start)*1000),'ms_rule':round((b-a)*1000),'ms_wave':round((c-b)*1000),'ms_total':round((c-start)*1000)}
                    row['fragments'].append(fragment)
            print(i, row['fragments'],flush=True)
            records.append(row)
        values=[f['ms_total'] for row in records for f in row['fragments'] if f['cue']]
        print('Median post-VAD',statistics.median(values) if values else '-')
        (ROOT/'runtime'/'audio-eval.json').write_text(json.dumps(records,ensure_ascii=False,indent=2),encoding='utf8')
    finally:
        await close()
if __name__=='__main__':asyncio.run(run())
