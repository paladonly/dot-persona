"""Per-user profiles and prep artifacts. Windows DPAPI, no plaintext fallback."""
from paths import DATA
import os, re, ctypes, datetime, io, json, zipfile, secrets
from ctypes import wintypes
from xml.etree import ElementTree as ET
from pathlib import Path

class Blob(ctypes.Structure):
    _fields_ = [('size',wintypes.DWORD), ('data',ctypes.c_void_p)]

def crypt(data, protect=True):
    assert isinstance(data,bytes)
    buf=ctypes.create_string_buffer(data)
    ins=Blob(len(data),ctypes.addressof(buf))
    out=Blob()
    fn=ctypes.windll.crypt32.CryptProtectData if protect else ctypes.windll.crypt32.CryptUnprotectData
    if not fn(ctypes.byref(ins),None,None,None,None,1,ctypes.byref(out)):
        raise ctypes.WinError()
    try:
        return ctypes.string_at(out.data,out.size)
    finally:
        ctypes.windll.kernel32.LocalFree(ctypes.c_void_p(out.data))

def ident(i):
    if not re.fullmatch(r'[0-9a-f]{24}',str(i)):raise ValueError('Некорректный идентификатор')
    return i

def uid():
    return secrets.token_hex(12)

def timestamp():
    return datetime.datetime.now().astimezone().isoformat(timespec='seconds')

def read(path):
    return json.loads(crypt(path.read_bytes(),False))

def write(path, obj):
    path.parent.mkdir(exist_ok=True,parents=True)
    encrypted=crypt(json.dumps(obj,ensure_ascii=False).encode())
    temp=path.with_suffix('.partial')
    temp.write_bytes(encrypted)
    os.replace(temp,path)

def extract(name,data):
    if len(data)>12*1024*1024:raise ValueError('До 12 МБ на файл')
    ext=Path(name).suffix.lower()
    if ext in ('.md','.txt','.bsl','.csv','.py','.pyi','.js','.ts','.sql','.rst','.json','.yaml','.yml','.go','.rs','.java','.cs'):
        try:value=data.decode('utf-8-sig')
        except UnicodeDecodeError:value=data.decode('cp1251',errors='replace')
    elif ext=='.docx':
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            info=z.getinfo('word/document.xml')
            if info.file_size>24_000_000:raise ValueError('Слишком большой документ')
            xml=z.read(info)
            if b'<!DOCTYPE' in xml or b'<!ENTITY' in xml:raise ValueError('Этот документ не поддерживается')
            root=ET.fromstring(xml)
            value='\n'.join(''.join(n.text or '' for n in p.iter() if n.tag.endswith('}t')) for p in root.iter() if p.tag.endswith('}p'))
    elif ext=='.pdf':
        from pypdf import PdfReader
        pdf=PdfReader(io.BytesIO(data))
        if pdf.is_encrypted:raise ValueError('PDF защищён паролем')
        if len(pdf.pages)>120:raise ValueError('Выберите PDF до 120 страниц')
        value='\n'.join((p.extract_text() or '') for p in pdf.pages)
    else:raise ValueError("Выберите PDF, DOCX, Markdown, текст, таблицу CSV или исходный код")
    value=value.replace('\x00','').strip()
    if not value: raise ValueError('Нет текстового слоя. Для скана нужен OCR.')
    if len(value)>120000:raise ValueError('Файл содержит более 120 000 символов. Выберите нужный фрагмент.')
    return value

def clean_persona(obj):
    profile={k:str(obj.get(k,'')).strip() for k in ('name','role','bio','instructions','meeting','style')}
    from roles import LABELS
    library=obj.get('library','auto')
    if library not in ('auto',*LABELS):raise ValueError('Неизвестный набор материалов')
    profile['library']=library
    public=' '.join(str(obj.get('publicTopic','')).split())
    if len(public)>180 or re.search(r'(?i)https?://|@|sk-[a-z\d_-]{12,}|github_pat_|ghp_|[\d]{8,}',public):
        raise ValueError('Укажите общую тему без контактов, ключей и ссылок, до 180 символов')
    profile['publicTopic']=public
    if not profile['name']:raise ValueError('Введите название персоны')
    if len(profile['name'])>100 or len(profile['role'])>200:raise ValueError('Сократите название или роль')
    if any(len(v)>60000 for v in profile.values()):raise ValueError('Максимум 60 000 символов в одном поле')
    files=[{'name':Path(str(f['name'])).name[:180],'text':str(f['text']).strip(),'bio':bool(f.get('bio'))} for f in obj.get('files',[])]
    if len(files)>15 or sum(len(f['text']) for f in files)>300000:raise ValueError('До 15 файлов и 300 000 символов вместе')
    profile.update(files=files,updated=timestamp(),id=ident(obj['id']) if obj.get('id') else uid())
    return profile

def demo_profile():
    return clean_persona(dict(
        name="Пример · 1С",role="Архитектор 1С",
        bio="Учебный пример. Факты относятся только к вымышленному проекту.\n"
            "Проект «Маяк» — интернет-магазин. Я отвечал за обмен заказами между сайтом и 1С:ERP. "
            "Аналитик Ирина описывала правила резерва. Архитектор Антон отвечал за витрину.\n"
            "После таймаута сайт отправлял заказ повторно. Я добавил внешний ключ и проверку дублей в транзакции. "
            "Мы проверили повтор на стенде. Количественных результатов в резюме нет.",
        meeting="Масштабирование магазина. Пиковая нагрузка на каталог, изображения, остатки и обмен заказами.",
        instructions="Подсказывай, как объяснить решение и компромиссы. Не придумывай мой опыт. Отвечай на вопросы о 1С и смежных системах.",
        style="По-русски, от первого лица, сразу с сути. В наушники одну короткую фразу."))

class Vault:
    def __init__(self,root=DATA):
        self.root=Path(root)
        self.root.mkdir(parents=True,exist_ok=True)
        if not (self.root/'initialized').exists() and not list((self.root/'profiles').glob('*.dp')):
            from roles import sample_profile
            for kind in ('1c','open','python'):self.save(sample_profile(kind))
            (self.root/'initialized').write_bytes(b'1')
    def path(self,group,pid):
        if group not in ('profiles','meetings','prep'):raise ValueError('Неверная коллекция')
        return self.root/group/(ident(pid)+'.dp')
    def profile(self,pid):
        return read(self.path('profiles',pid))
    def save(self,obj):
        obj=clean_persona(obj)
        path=self.path('profiles',obj['id'])
        write(path,obj)
        return obj
    def list(self,group):
        rows=[]
        for path in (self.root/group).glob('*.dp'):
            try:obj=read(path)
            except (OSError,ValueError):continue
            if not isinstance(obj,dict) or not obj.get('updated'):continue
            rows.append({k:obj.get(k) for k in ('id','name','role','updated','owner','duration','title','mode')})
        return sorted(rows,key=lambda x:x['updated'],reverse=True)
    def remember(self,pid,history,duration,mode):
        if not isinstance(history,list) or not history:raise ValueError('Нет сообщений')
        p=self.profile(pid)
        transcript=[{'who':m['who'],'text':str(m['text'])[:5000],'time':str(m.get('time',''))[:8]} for m in history[-800:] if m.get('who') in ('guest','me','assistant','note')]
        obj=dict(id=uid(),owner=pid,name=p['name'],title=p['meeting'][:78] or p['role'],updated=timestamp(),duration=max(0,int(duration)),mode=mode,history=transcript)
        write(self.path('meetings',obj['id']),obj)
        return obj['id']
    def forget(self,group,pid):
        if group=='profiles':
            for meeting in self.list('meetings'):
                if meeting['owner']==pid:self.path('meetings',meeting['id']).unlink()
            self.path('prep',pid).unlink(missing_ok=True)
        self.path(group,pid).unlink(missing_ok=True)
    def prep(self,p):
        file=self.path('prep',p['id'])
        if file.exists():
            try:obj=read(file)
            except (OSError,ValueError):return None
            if isinstance(obj,dict) and obj.get('fingerprint')==fingerprint(p):return obj
        return None

def fingerprint(p):
    import hashlib
    content={k:v for k,v in p.items() if k!='updated'}
    # Old snapshots for unrelated roles could carry 1C-only references from an earlier release.
    from roles import scope
    if scope(p)!='1c':content['prepVersion']=2
    return hashlib.sha256(json.dumps(content,ensure_ascii=False,sort_keys=True).encode()).hexdigest()
