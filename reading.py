"""Source shelf for the human. This module has no path for sending suggestions to GPT-Live."""
from memory import terms,snippets,compact
from brain import tags,clean,CARDS,source,BLOCK
from prep import link_ok
import reference,re
from urllib.parse import urlsplit
from roles import scope,PY_DOCS

class Reading:
    def __init__(self,profile,prepared=None,personal=True):
        self.pack=scope(profile)
        self.attachments=[]
        if personal:
            for file in profile['files']:
                if not file.get('bio'):
                    for value in snippets(file['text']):
                        self.attachments.append((terms(value),file['name'],value))
        self.reading={i['key']:i for i in (prepared or {}).get('reading',[]) if personal and i.get('key') in (PY_DOCS if self.pack=='python' else CARDS)}
        # Use the research document as a local index of citations. Never use interview
        # answers as facts, and never send these passages to the voice model.
        self.citations=[]
        if personal and prepared:
            sources={u for u in prepared.get('sources',[]) if link_ok(u)}
            for name,body in prepared.get('docs',{}).items():
                if not name.startswith('05 · ') or not isinstance(body,str):continue
                for line in body[:36000].splitlines():
                    for found in re.findall(r'https://[^\s)\]>"]+',line):
                        url=found.rstrip('.,…')
                        if url not in sources:continue
                        label=compact(re.sub(r'https://\S+|[#*\[\]()]',' ',line),150).strip(' -')
                        keys=terms(label+' '+urlsplit(url).path.replace('-',' '))
                        if keys:self.citations.append((keys,label,url))
    def find(self,text):
        q=clean(text)
        if not q or BLOCK.search(q):return []
        result=[]
        exact=reference.lookup(text,2) if self.pack=='1c' else []
        for doc in exact:
            if doc['exact']:
                result.append({**doc,'title':'Справка 1С · '+doc['title'],'kind':'reference'})
        words=terms(text)-{'делат','такое','котор','будет','какие','какой','сдела','помог','нужно','нужен','вопро'}
        if len(words)>1:
            selected=[]
            for keys,name,value in self.attachments:
                same=words&keys
                if len(same)>=2 and len(same)/max(1,len(words))>=.3:
                    selected.append((len(same),name,value))
            selected.sort(key=lambda i:-i[0])
            for _,name,value in selected[:2]:
                result.append({'title':name,'summary':compact(value,400),'kind':'attachment'})
        if self.pack=='python':
            for key,record in self.reading.items():
                title,pattern,url,*_=PY_DOCS[key]
                if record.get('url')==url and re.search(pattern,q):
                    result.append({'title':title,'summary':'Из подготовки · открыть первоисточник','url':url,'kind':'url'})
        for key in (tags(q)[:2] if self.pack=='1c' else []):
            if key not in self.reading:continue
            record=self.reading[key]
            if record.get('url')!=source(CARDS[key].ref):continue
            result.append({'title':CARDS[key].title,'summary':'Из подготовки · открыть первоисточник',
                          'url':record['url'],'kind':'url'})
        if len(words)>=2 and len(result)<4:
            seen={d.get('url') for d in result}
            ranked=sorted(((len(keys&words),label,url) for keys,label,url in self.citations),reverse=True)
            for score,label,url in ranked:
                if score<2 or len(result)>=4:break
                if url in seen:continue
                result.append({'title':label or 'Из исследования','url':url,'kind':'url',
                               'summary':'Исследование · '+urlsplit(url).hostname})
                seen.add(url)
        return result[:4]
