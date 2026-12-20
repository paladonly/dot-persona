"""Local holdout evaluation. This script never sends requests or changes the bank."""
import argparse
import json
from pathlib import Path
import math
import statistics
import sys
import time

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import paths
import rag


def dataset():
    path=ROOT/'tests'/'bank_cases.json'
    rows=json.loads(path.read_text('utf8'))
    if len(rows)<24 or len(set(q for _,q in rows))!=len(rows):
        raise ValueError('Provide at least 24 distinct evaluation questions')
    return rows


def evaluate(bank,rows,loops=1):
    hits=misses=wrong=abstain=leaks=0
    failed=[]
    latency=[]
    for repeat in range(loops):
        for expected,q in rows:
            start=time.perf_counter_ns()
            item=bank.search(q)
            latency.append((time.perf_counter_ns()-start)/1e6)
            if repeat:continue
            key=item.key if item else None
            if expected is None:
                if key is None:abstain+=1
                else:leaks+=1
            elif not key:misses+=1
            elif key in expected.split('|'):hits+=1
            else:wrong+=1
            if key!=expected and (not key or not expected or key not in expected.split('|')):
                failed.append([q,expected,key])
    latency.sort()
    return dict(correct=hits,misses=misses,wrong=wrong,clean=abstain,irrelevant=leaks,
                p50=round(statistics.median(latency),3),
                p95=round(latency[math.ceil(.95*len(latency))-1],3),failed=failed)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--loops',type=int,default=10)
    parser.add_argument('--strict',action='store_true')
    args=parser.parse_args()
    bank,meta=rag.installed()
    if not bank:parser.error('Select a branch with a question bank.')
    rows=dataset()
    result=evaluate(bank,rows,max(1,min(250,args.loops)))
    print(json.dumps({'index':meta,'checks':result},ensure_ascii=False,indent=2))
    if args.strict and (result['irrelevant'] or result['wrong'] or result['correct']<.85*(len(rows)-result['clean'])):
        raise SystemExit(1)


if __name__=='__main__':main()
