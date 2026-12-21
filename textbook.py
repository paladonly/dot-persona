"""Local 1C reference library. Separate from resume, logs, chat and public releases."""
import hashlib
import io
import os
from pathlib import Path
import re
import subprocess
import zipfile

from vault import read, write

SCHEMA = 'dot-persona-1c-library/1'
MAX_PDF = 190 * 1024 * 1024
MAX_PAGES = 1000
MAX_CHARS = 10000000
NAME = '1c-library.dp'


class BookError(ValueError):
    """User-facing text only. Paths and document text stay on the PC."""


def archive_pdf(source, volume):
    # The Windows libarchive reader writes only to stdout. Never extract paths
    # from a RAR to disk, even when it contains unrelated files or links.
    tool = Path(os.environ['SystemRoot'])/'System32'/'tar.exe'
    if not tool.is_file():
        raise BookError('Распакуйте RAR и выберите файлы Vol_01.pdf и Vol_02.pdf вместе.')
    name = f'Vol_{volume:02}.pdf'
    with subprocess.Popen([str(tool), '-xOf', str(source), name, '*/'+name],
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0)) as proc:
        try:
            data = proc.stdout.read(MAX_PDF + 1)
            if len(data) > MAX_PDF:
                raise BookError('Том PDF больше 190 МБ.')
            # tar may return a missing-pattern warning for the unused root or
            # nested variant. Require exactly one complete PDF below.
            proc.wait(timeout=10)
        finally:
            if proc.poll() is None:proc.kill()
    if not data.startswith(b'%PDF-') or b'%%EOF' not in data[-2048:]:
        raise BookError('Не найден полный том в RAR. Распакуйте архив и выберите оба PDF.')
    return io.BytesIO(data)


def checked_files(selected):
    if not 1 <= len(selected) <= 2:
        raise BookError('Выберите один архив или один–два PDF одновременно.')
    files = [Path(p) for p in selected]
    if not ((len(files)==1 and files[0].suffix.lower() in ('.rar','.zip'))
            or all(p.suffix.lower()=='.pdf' for p in files)):
        raise BookError('Выберите один RAR, ZIP или один–два PDF.')
    if any(not p.is_file() for p in files):
        raise BookError('Файл недоступен. Проверьте путь или выберите книгу заново.')
    if any(p.stat().st_size>(MAX_PDF if p.suffix.lower()=='.pdf' else 2*MAX_PDF) for p in files):
        raise BookError('Допустимо до 190 МБ на PDF или 380 МБ на архив.')
    return sorted(files,key=lambda p:p.name.lower())


def volume_two(file):
    return bool(re.search(r'(?:vol|том)[ _.-]*0?2\b',file.stem,re.I))


def source_id(selected,stopped):
    """Detect identical content across launches without retaining the path."""
    files=checked_files(selected)
    digest=hashlib.sha256(SCHEMA.encode())
    for file in files:
        digest.update(file.suffix.lower().encode())
        if len(files)==1 and file.suffix.lower()=='.pdf' and volume_two(file):digest.update(b'2')
        part=hashlib.sha256()
        with file.open('rb') as src:
            while chunk:=src.read(1024*1024):
                if stopped():raise InterruptedError
                part.update(chunk)
        digest.update(part.digest())
    return digest.hexdigest()


def volumes(selected):
    files=checked_files(selected)
    if len(files)==1 and files[0].suffix.lower()=='.zip':
        with zipfile.ZipFile(files[0]) as z:
            members = sorted((i for i in z.infolist() if i.filename.lower().endswith('.pdf')
                              and not Path(i.filename).name.startswith('._')),key=lambda i:i.filename)
            if not 1<=len(members)<=2:
                raise BookError('В ZIP должно быть один или два PDF.')
            for v,info in enumerate(members,1):
                if info.file_size > MAX_PDF:raise BookError('Том PDF больше 190 МБ.')
                with io.BytesIO(z.read(info)) as f:yield v,len(members),f
        return
    if len(files)==1 and files[0].suffix.lower()=='.rar':
        for v in (1,2):
            with archive_pdf(files[0],v) as f:yield v,2,f
        return
    for v,p in enumerate(files,1):
        if len(files)==1 and volume_two(p):v=2
        with p.open('rb') as f:yield v,len(files),f


def page_text(raw):
    s=raw.replace('\u00ad','').replace('\ufffe','').replace('\x00','').replace('\r','')
    s=re.sub(r'([а-яА-ЯёЁ])-\s*\n\s*([а-яё])',r'\1\2',s)
    s=re.sub(r'(?im)^\s*(?:\d{1,4}\s*)?Профессиональная разработка в системе [«"]?1С:Предприятие 8[»"]?\s*$','\n',s)
    s=re.sub(r'(?im)^\s*(?:Том [12]|\d{1,4})\s*$','\n',s)
    s=re.sub(r'(?im)^.{0,220}\.{5,}.*$',' ',s)
    return '\n'.join(' '.join(t.split()) for t in s.split('\n') if t.strip())[:24000]


def extract_volumes(selected, progress, stopped):
    from pypdf import PdfReader
    pages=[]
    total=0
    for v,count,handle in volumes(selected):
        if stopped():raise InterruptedError
        reader=PdfReader(handle,strict=False)
        if reader.is_encrypted:raise BookError('Выберите PDF без пароля.')
        n=len(reader.pages)
        if n>MAX_PAGES:raise BookError('В одном томе допускается до 1 000 страниц.')
        for idx,page in enumerate(reader.pages):
            if stopped():raise InterruptedError
            if idx%8==0:progress(v,idx+1,n,count)
            text=page_text(page.extract_text() or '')
            total+=len(text)
            if total>MAX_CHARS:raise BookError('В книге слишком много текста. Выберите отдельный том.')
            pages.append((v,idx+1,text))
        progress(v,n,n,count)
        reader.close()
    if total<300:raise BookError('Нет текстового слоя. Нужен PDF с распознанным текстом.')
    return dict(schema=SCHEMA,pages=pages)


def save(path,data):
    write(path,data)


def load(path):
    if not path.is_file():return None
    data=read(path)
    if data.get('schema')!=SCHEMA:raise BookError('Добавьте тома повторно.')
    return data
