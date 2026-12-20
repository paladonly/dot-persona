"""Index titles and descriptions from the locally installed 1C syntax assistant."""
from paths import CACHE
import html
import io
import os
import re
import sqlite3
import zipfile
from pathlib import Path

DB = CACHE/"syntax.sqlite"
VERSION = "3"
IGNORE = set("есть этот можно надо нужно нужна какой какую каких зачем сделать подскажите расскажите такое доступен каком случае функция метод вызов возвращает параметр сервере клиента внешнем работает почему тогда будет про делать когда могут какие пользоваться использовать пример платформе контекст объект значение языке через который которая свойства описание применяют рассмотреть слово параметров".split())
TAG = re.compile(r'<[^>]+>')
CAMEL = re.compile(r'(?<=[а-яa-z])(?=[А-ЯA-Z])')
def plain(value):
    return ' '.join(html.unescape(TAG.sub(' ',value)).split())

def words(text):
    return re.findall('[а-яa-z0-9]+', CAMEL.sub(' ',text).lower().replace('ё','е'))

def installed():
    root = Path(os.environ.get("ProgramFiles", "C:/Program Files"))/"1cv8"
    version = lambda p: tuple(int(n) for n in re.findall(r'\d+', p.name))
    for folder in sorted(root.glob('8.*'), key=version, reverse=True):
        if (folder/'bin/shcntx_ru.hbk').is_file():
            return folder
    return None

def content(filename):
    # HBK is an 1C container. A ZIP section may span several non-adjacent blocks.
    raw = filename.read_bytes()
    for m in re.finditer(rb'\r\n[0-9a-fA-F]{8} [0-9a-fA-F]{8} [0-9a-fA-F]{8} \r\n(?=PK\x03\x04)', raw):
        pos, previous, buf = m.start(), set(), bytearray()
        try:
            while pos != 0x7fffffff and pos not in previous:
                previous.add(pos)
                size, capacity, nxt = (int(x,16) for x in raw[pos:pos+31].split())
                if size and not buf: limit = size
                buf.extend(raw[pos+31:pos+31+capacity])
                pos = nxt
            with zipfile.ZipFile(io.BytesIO(buf[:limit])) as z:
                if len(z.filelist) < 3: continue
                for file in z.filelist:
                    if file.file_size > 1_000_000: continue
                    data = z.read(file).decode('utf-8-sig','replace')
                    hit = re.search(r'<h1[^>]*>(.*?)</h1>',data,re.I|re.S)
                    if not hit: continue
                    title = plain(hit.group(1)).split(' (')[0].strip()
                    if not title: continue
                    body = plain(data[hit.end():])
                    desc = re.search(r'Описание:\s*(.+?)(?=Доступность:|Пример:|См\. также:|Использование в версии:|Методическая информация|$)',body)
                    if desc: desc = desc.group(1)
                    else: desc = re.sub(r'Доступен, начиная с версии [\d.]+','',body)[:340]
                    syntax = re.search(r'Синтаксис:\s*(.{2,200}?\))',body)
                    yield (title, ''.join(words(title)), ' '.join(words(title)), desc.strip()[:550], syntax.group(1) if syntax else '')
        except (ValueError, zipfile.BadZipFile, KeyError, UnboundLocalError):
            continue

def index():
    platform = installed()
    if not platform: return '', 0
    key = VERSION+'/'+platform.name
    if DB.is_file():
        try:
            with sqlite3.connect(DB) as con:
                rec = con.execute('select version,n from info').fetchone()
                if rec and rec[0] == key: return platform.name, rec[1]
        except sqlite3.Error:
            pass
    tmp = DB.with_suffix('.tmp')
    with sqlite3.connect(tmp) as db:
        db.executescript('''
            DROP TABLE IF EXISTS docs;
            DROP TABLE IF EXISTS info;
            DROP TABLE IF EXISTS terms;
            CREATE TABLE info(version text,n int);
            CREATE TABLE docs(id integer primary key,title text,compact text,terms text,details text,syntax text);
            CREATE VIRTUAL TABLE terms USING fts5(title,compact,parts,tokenize='unicode61');
        ''')
        for part in ('shcntx','shquery','shlang'):
            source = platform/'bin'/f'{part}_ru.hbk'
            if source.is_file():
                db.executemany("insert into docs(title,compact,terms,details,syntax) values(?,?,?,?,?)",content(source))
        db.execute("insert into terms(rowid,title,compact,parts) select id,title,compact,terms from docs")
        n = db.execute("select count(*) from docs").fetchone()[0]
        db.execute('insert into info values(?,?)',(key,n))
    db.close()
    tmp.replace(DB)
    return platform.name, n

def lookup(text, max_items=3):
    if not DB.exists(): return []
    tokens=[w for w in words(text) if len(w)>=3 and w not in IGNORE][-22:]
    if not tokens: return []
    search = " OR ".join('"'+(w[:-2] if len(w)>=6 else w)+'"*' for w in dict.fromkeys(tokens))
    terms = words(text)
    sequences = {''.join(terms[i:i+n]) for i in range(len(terms)) for n in range(1,8)}
    with sqlite3.connect(DB) as con:
        res = con.execute('''
           select d.title,d.details,d.syntax,d.terms,d.compact
           from docs d where d.id in
           (select rowid from terms where terms match ? order by rank limit 75)''',(search,)).fetchall()
    scored=[]
    for title,details,syn,ts,compact in res:
        method = ''.join(words(title.split('.')[-1]))
        match = (len(compact)>=6 and compact in sequences) or (
            len(method)>=9 and method in sequences and
            (method in terms or 'Глобальный контекст.' in title or 'метод' in terms or
             'срез' in terms or 'объект' in terms))
        hits = [t for t in set(ts.split()) if len(t)>=3 and any(
            t == w or (len(w)>5 and t.startswith(w[:-2])) or (len(t)>5 and w.startswith(t[:-2])) for w in tokens)]
        if not match and len(hits)<2: continue
        score = (20 + min(len(method),50)/10 if match else 0)+len(hits)*2-len(ts.split())*.45
        if 'Методическая информация' in details or 'В разделе' in details: score-=10
        if 'Глобальный контекст.' in title and match: score+=3
        scored.append((score,{'title':title,'summary':details,'syntax':syn,'exact':match}))
    scored.sort(key=lambda i:-i[0])
    return [d for _,d in scored[:max_items]]

if __name__ == '__main__':
    print(index())
    for q in ["как работает МенеджерВременныхТаблиц?", "Как работает БлокировкаДанных?", "что делает метод получить из временного хранилища?", "что такое срез последних", "Для чего нужен набор записей регистра сведений?"]:
        print(q,[(item['title'],item['summary'][:100]) for item in lookup(q,2)])
