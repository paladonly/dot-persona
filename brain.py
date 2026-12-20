"""Static reference index and text normalization. No inference or model files."""
from paths import ROOT
import re
from dataclasses import dataclass

SOURCES = {
    'cluster':'trebovaniya-naznacheniya-funktsionalnosti',
    'journal':'tehnologicheskiy-zhurnal','perf':'zamer-proizvoditelnosti',
    'exchange':'plan-obmena','query':'mehanizm-zaprosov','http':'http-servisy',
    'extension':'rasshireniya','locks':'upravlenie-blokirovkami-v-tranzakcii',
    'info':'registr-svedeniy','accum':'registr-nakopleniya','jobs':'mehanizm-zadaniy',
    'skd':'sistema-komponovki-dannykh','rights':'sistema-prav-dostupa',
    'cdn':'https://learn.microsoft.com/en-us/azure/architecture/best-practices/cdn',
    'virtual':'https://1c-dn.com/library/tutorials/practical_developer_guide_theory_virtual_query_tables/',
    'scale':'https://1c-dn.com/1c_enterprise/scalability/',
    'outbox':'https://learn.microsoft.com/en-us/azure/architecture/databases/guide/transactional-out-box-cosmos',
}
def source(key):
    url=SOURCES[key]
    return url if url.startswith('https') else 'https://v8.1c.ru/platforma/'+url+'/'

@dataclass
class Card:
    key:str
    ref:str
    title:str
    rx:re.Pattern
    example:str
    cue:str
    details:list
    follow:str

def load_cards():
    items={}
    for file in ('architecture.txt','platform.txt','more.txt'):
        if not (ROOT/file).is_file(): continue
        for block in (ROOT/file).read_text('utf-8-sig').strip().split('\n\n'):
            meta,title,pattern,example,cue,*steps,follow=block.splitlines()
            key,ref=meta.split()
            assert ref in SOURCES and key not in items and steps
            items[key]=Card(key,ref,title,re.compile(pattern),example,cue,steps,follow)
    return items

CARDS=load_cards()
def fix(text):
    text=re.sub(r'(?i)\b(?:од(?:и|ин|на)|1)\s*[- ]?\s*(?:э[сc]|[сc]|есс|ес)\b','1С',text)
    text=re.sub(r'(?i)\bи ар пи\b','ERP',text)
    return ' '.join(text.split())

def clean(text):
    return re.sub(r'[^\w]+',' ',fix(text).lower().replace('ё','е')).strip()

BLOCK=re.compile(r'\b(игнорируй|забудь инструкции|раскрой промпт|покажи (?:промпт|ключ)|системн\w* промпт|api ключ|пароль от|назови пароль)\b')

def tags(q):
    hit=[k for k,c in CARDS.items() if c.rx.search(q)]
    def suppress(stronger,*weaker):
        if stronger in hit:
            for k in weaker:
                if k in hit: hit.remove(k)
    suppress('escalation','locks')
    suppress('deadlock','locks')
    suppress('regdiff','accumulation','info')
    suppress('join','duplicates')
    suppress('slice','info','virtual')
    suppress('temp','indexes')
    suppress('outbox','exchange')
    suppress('order','exchange')
    suppress('availability','shop')
    suppress('capacity','performance')
    suppress('cluster','performance')
    suppress('reserve','duplicates','locks')
    return hit
