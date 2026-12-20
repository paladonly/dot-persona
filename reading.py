"""Source shelf for the human. This module has no path for sending suggestions to GPT-Live."""
from memory import terms,snippets,compact
from brain import tags,clean,CARDS,source,BLOCK
from prep import link_ok
import reference,re

class Reading:
    def __init__(self,profile,prepared=None,personal=True):
        self.attachments=[]
        if personal:
            for file in profile['files']:
                if not file.get('bio'):
                    for value in snippets(file['text']):
                        self.attachments.append((terms(value),file['name'],value))
        self.reading={i['key']:i for i in (prepared or {}).get('reading',[]) if i.get('key') in CARDS}
        self.sources=[u for u in (prepared or {}).get('sources',[]) if link_ok(u)]
    def find(self,text):
        q=clean(text)
        if not q or BLOCK.search(q):return []
        result=[]
        exact=reference.lookup(text,2)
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
        for key in tags(q)[:2]:
            if key not in self.reading:continue
            record=self.reading[key]
            if record.get('url')!=source(CARDS[key].ref):continue
            result.append({'title':CARDS[key].title,'summary':'Из подготовки · открыть первоисточник',
                          'url':record['url'],'kind':'url'})
        return result[:4]
