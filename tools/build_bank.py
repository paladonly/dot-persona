"""Reproducible, offline-first compiler. Only a pinned MIT markdown and licence are read.

A human maps selected questions to reviewed facts. Only unordered, normalized terms
from the selected headings survive compilation. No answer body is indexed or sent.
"""
from argparse import ArgumentParser
import hashlib
import json
from pathlib import Path
import re
import sys
import urllib.request

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import rag

SOURCE=ROOT/'bank_sources'
CACHE=ROOT/'runtime'/'corpus_cache'
UPSTREAM=SOURCE/'UPSTREAM-LICENSE.txt'


def obtain(config,name,cache,fetch):
    pack=config['pack']
    repo,doc=rag.SOURCES[pack]
    if (config['repo']!=repo or config['file']!=doc or name not in (doc,'LICENSE')
            or not re.fullmatch('[a-f0-9]{40}',config['commit'])):
        raise ValueError('Unexpected source')
    dest=cache/(pack+'-'+name)
    if not dest.exists() and fetch:
        url='https://raw.githubusercontent.com/'+repo+'/'+config['commit']+'/'+name
        with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'Dot-Persona-Bank'}),timeout=45) as response:
            data=response.read(2_000_001)
        if len(data)>2_000_000 or hashlib.sha256(data).hexdigest()!=config[name]:
            raise ValueError('Unexpected size or SHA-256')
        cache.mkdir(parents=True,exist_ok=True)
        dest.write_bytes(data)
    if not dest.is_file():
        raise FileNotFoundError(f'Missing {dest.name}. Use --fetch to retrieve the pinned source once.')
    raw=dest.read_bytes()
    if hashlib.sha256(raw).hexdigest()!=config[name]:raise ValueError('SHA-256 mismatch: '+name)
    return raw.decode('utf-8-sig')


def questions(pack,body):
    rows={}
    fence=''
    for i,raw in enumerate(body.splitlines(),1):
        line=raw.strip()
        if line.startswith((chr(96)*3,'~~~')):
            if not fence:fence=line[:3]
            elif line.startswith(fence):fence=''
            continue
        if fence:continue
        if pack=='1c':
            m=re.fullmatch(r'\*\*(\d+)\. \[[^\]]+\] (.+)\*\*',line)
            if not m:continue
            key,heading=m.groups()
        else:
            m=re.fullmatch(r'#{2,4}\s+(.+)',line)
            if not m:continue
            key,heading=str(i),m.group(1)
        if key in rows:raise ValueError('Duplicate question '+key)
        rows[key]=(str(i),sorted(set(rag.tokens(heading))))
    return rows


def expand(spec):
    if spec=='-':return []
    result=[]
    for group in spec.split(','):
        bounds=list(map(int,group.split('-')))
        if len(bounds)>2 or bounds[-1]<bounds[0] or bounds[-1]-bounds[0]>200:
            raise ValueError('Question range')
        result.extend(str(i) for i in range(bounds[0],bounds[-1]+1))
    return list(dict.fromkeys(result))


def make(config,body,notes,pages):
    lookup=questions(config['pack'],body)
    selected={}
    cards=[]
    for n,line in enumerate(notes.splitlines(),1):
        if not line.strip() or line.lstrip().startswith('#'):continue
        fields=[s.strip() for s in line.split('|')]
        if len(fields)!=9:raise ValueError(f'Line {n}: expected 9 fields, got {len(fields)}')
        key,title,doc,spec,strong,keywords,veto,fact,boundary=fields
        if doc not in pages:raise ValueError('Unknown source '+doc+' for '+key)
        refs=[]
        for q in expand(spec):
            if q not in lookup:raise ValueError('Unknown heading '+q+' for '+key)
            num,bag=lookup[q]
            selected[num]=bag
            refs.append(num)
        cards.append(dict(id=key,title=title,lines=refs,url=pages[doc],tokens=keywords,
                     strong=strong if strong!='-' else '',veto=veto if veto!='-' else '',
                     fact=fact,boundary=boundary))
    data=dict(schema=rag.SCHEMA,pack=config['pack'],repo=config['repo'],commit=config['commit'],
              file=config['file'],sha256=config[config['file']],questions=selected,cards=cards)
    rag.validate(data)
    return data


def main():
    parser=ArgumentParser(description=__doc__)
    parser.add_argument('--fetch',action='store_true',help='Allow downloads of the two pinned files if missing')
    parser.add_argument('--check',action='store_true',help='Verify the checked-in index without rewriting it')
    parser.add_argument('--cache',type=Path,default=CACHE)
    args=parser.parse_args()
    file=SOURCE/'manifest.json'
    if not file.exists():
        parser.error('This branch provides the engine only. Select the 1C or Python branch.')
    config=json.loads(file.read_text('utf8'))
    raw=obtain(config,config['file'],args.cache,args.fetch)
    licence=obtain(config,'LICENSE',args.cache,args.fetch)
    if 'MIT License' not in licence or 'Copyright' not in licence:raise ValueError('Review licence')
    data=make(config,raw,(SOURCE/'notes.psv').read_text('utf8'),json.loads((SOURCE/'pages.json').read_text('utf8')))
    out=json.dumps(data,ensure_ascii=False,sort_keys=True,indent=2)+'\n'
    if args.check:
        if rag.DEFAULT_PATH.read_text('utf8')!=out or UPSTREAM.read_text('utf8')!=licence.replace('\r\n','\n'):
            raise ValueError('Artefacts outdated. Rebuild and review the diff.')
    else:
        rag.DEFAULT_PATH.write_bytes(out.encode('utf8'))
        UPSTREAM.write_bytes(licence.replace('\r\n','\n').encode('utf8'))
    print('Verified',data['pack'],'questions',len(data['questions']),'notes',len(data['cards']),
          'bytes',len(out.encode('utf8')),'SHA-256',hashlib.sha256(out.encode('utf8')).hexdigest())


if __name__=='__main__':main()
