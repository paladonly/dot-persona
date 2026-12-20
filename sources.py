"""Optional public reading. Requests are GETs to compile-time URLs only, never prompts or API calls."""
from html.parser import HTMLParser
import re,asyncio,ssl
from paths import ROOT
import aiohttp
import certifi
from brain import SOURCES,source
from memory import terms,compact
from vault import timestamp
from roles import PY_DOCS
ALLOWED=frozenset(source(k) for k in SOURCES)|frozenset(doc[2] for doc in PY_DOCS.values())

class Article(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title='';self.parts=[];self.buff=[];self.skip=0;self.section=''
    def handle_starttag(self,tag,attrs):
        if tag in ('script','style','nav','footer','header','noscript','svg'):self.skip+=1
        if not self.skip and tag in ('title','p','li','h2'):
            self.section=tag;self.buff=[]
    def handle_data(self,data):
        if self.section and not self.skip:self.buff.append(data)
    def handle_endtag(self,tag):
        if tag in ('script','style','nav','footer','header','noscript','svg'):self.skip=max(0,self.skip-1)
        if self.section==tag:
            t=compact(' '.join(self.buff),820)
            if tag=='title':self.title=t
            elif len(t)>65 and not re.search(r'cookie|браузер|подпи[сш]|навигац|этот сайт|обратная связь|политик[аи] конфид|©|accept all|sign in|authorization',t,re.I):self.parts.append(t)
            self.section='';self.buff=[]
    def digest(self,title):
        target=terms(title+' '+self.title.split('|')[0])
        matches=[(len(target&terms(p)),-i,p) for i,p in enumerate(self.parts)]
        if not matches:return ''
        text=max(matches)[-1]
        chunk=' '.join(text.split()[:20])
        return chunk+('…' if len(text)>len(chunk) else '')

async def read_public(pairs):
    limit=asyncio.Semaphore(3)
    # Keep certificate and host validation on, including systems with an incomplete Windows CA store.
    def trusted_roots():
        ctx=ssl.create_default_context()
        ctx.load_verify_locations(cafile=certifi.where())
        return ctx
    tls=await asyncio.to_thread(trusted_roots)
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=13,connect=6),
              trust_env=False,cookie_jar=aiohttp.DummyCookieJar(),headers={'User-Agent':'DotPersona/0.10 source review'}) as client:
        async def fetch(title,url):
            if url not in ALLOWED:raise ValueError('Неизвестный адрес')
            row=dict(topic=title,url=url,title='',excerpt='',time=timestamp(),ok=False)
            try:
                async with limit,client.get(url,allow_redirects=False,ssl=tls) as response:
                    if response.status!=200 or response.content_type!='text/html':return row
                    data=bytearray()
                    async for block in response.content.iter_chunked(16384):
                        data.extend(block)
                        if len(data)>900000:return row
                    doc=Article()
                    doc.feed(data.decode(response.charset or 'utf-8','replace'))
                    doc.close()
                    if doc.title:row.update(title=compact(doc.title,160),excerpt=doc.digest(title),ok=True)
            except (TimeoutError,aiohttp.ClientError,ValueError,LookupError):pass
            return row
        return await asyncio.gather(*(fetch(title,url) for title,url in pairs))
