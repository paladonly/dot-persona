"""Replay a frozen set of unseen phrasings on released banks. No network or call.

Use from codex/rag-engine. The two bank blobs come from the Git object database.
The prefix test supplies partial captions after every word during continuous
speech and simulates a quiet interval only at the end. This is not a voice test.
"""
from argparse import ArgumentParser
from collections import Counter
import hashlib
import json
from pathlib import Path
import os
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
os.environ['PERSONA_DATA']=str(ROOT/'runtime'/'eval-data')
import paths
import rag

REVISIONS={
    '1c':('5ec3e076b98ae76d9b7203e6230a781389691e40','6bd8673942464e3c03b3e6b994f7074b2d59cfaaf1b59f27ca03ff80e4a606f3'),
    'python':('3a40d63d20b0b70603a37361915c38b78557370c','b1c7c532c631266eec7d8a1236fa8f59e6a4f296e8dc6b958ba5a7ac2ff81209')
}
HERE=ROOT/'benchmarks'/'transfer'


def released(pack,classic=True):
    commit,sha=REVISIONS[pack]
    def blob(name):
        return subprocess.check_output(['git','--no-lazy-fetch','show',commit+':'+name],cwd=ROOT,
                                       stderr=subprocess.DEVNULL,timeout=12)
    try:
        index=blob('question_bank.json')
        for filename in ['memory.py','brain.py','prep.py']:
            if blob(filename).replace(b'\r\n',b'\n')!=(ROOT/filename).read_bytes().replace(b'\r\n',b'\n'):
                raise ValueError('Different search dependency: '+filename)
        base=json.loads(blob('tests/bank_cases.json'))
        script=json.loads(blob('benchmarks/rag-'+pack+'/'+pack+'/metrics.json'))
    except (subprocess.CalledProcessError,subprocess.TimeoutExpired) as exc:
        raise ValueError('Missing Git objects. Fetch both topic branches in a full Git checkout.') from exc
    if hashlib.sha256(index).hexdigest()!=sha:raise ValueError('Index digest mismatch')
    bank=rag.Bank(json.loads(index),replay_v0120=classic)
    if bank.pack!=pack:raise ValueError('Wrong pack')
    used={q for _,q in base}|{q['question'] for q in script['cases']}
    return bank,used


def label(expected,got):
    if not expected:return 'extra' if got else 'clean'
    if not got:return 'miss'
    return 'matched' if got in expected else 'other'


def score(bank,rows,used):
    if len({r['question'] for r in rows})!=len(rows) or len({r['case'] for r in rows})!=len(rows):
        raise ValueError('Duplicate phrasing or ID')
    summary={k:Counter(dict.fromkeys(('matched','miss','other','clean','extra'),0)) for k in ('whole','first')}
    details=[]
    for row in rows:
        allowed=row['expected']
        q=row['question']
        if q in used or not set(allowed)<=bank.cards.keys():raise ValueError('Invalid case '+row['case'])
        words=q.split()
        best=bank.search(q)
        early=None
        for i in range(1,len(words)+1):
            early=bank.search(' '.join(words[:i]))
            if early and (early.early or i==len(words)):break
        record={'case':row['case'],'firstAfterWords':i if early else None}
        for mode,hit in [('whole',best),('first',early)]:
            key=hit.key if hit else None
            outcome=label(allowed,key)
            summary[mode][outcome]+=1
            record[mode]={'key':key,'result':outcome}
        details.append(record)
    return dict(count=len(rows),summary=summary,details=details)


def run(classic=True):
    groups=json.loads((HERE/'cases.json').read_text('utf8'))
    result={}
    for pack in REVISIONS:
        bank,used=released(pack,classic)
        result[pack]=score(bank,groups[pack],used)
    return result


if __name__=='__main__':
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--check',action='store_true',help='Compare with the release snapshot')
    parser.add_argument('--details',action='store_true')
    args=parser.parse_args()
    result={'release':run(True),'guarded':run(False)}
    if args.check and json.loads((HERE/'results.json').read_text('utf8'))!=result:
        raise SystemExit('Different retrieval result')
    data=result if args.details else {mode:{k:v['summary'] for k,v in group.items()} for mode,group in result.items()}
    print(json.dumps(data,ensure_ascii=False,indent=2))
