"""Source shelf for the human. This module has no path for sending suggestions to GPT-Live."""
from memory import terms,snippets,compact
from brain import tags,clean,CARDS,source,BLOCK
from prep import link_ok
import reference,re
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
        self.sources=[u for u in (prepared or {}).get('sources',[]) if link_ok(u)]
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
        return result[:4]
