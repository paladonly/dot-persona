"""Build the Windows application with the shared, verified OpenAI client runtime. No network calls."""
import argparse
import hashlib
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parent
RUNTIME = ROOT / 'runtime'
DIST = ROOT / 'dist' / 'openai' / 'Dot Persona'
RUNTIME_MARKER = '2e8b6861d214bdd432ca7df792b80d51085dd988f176c8f2f0c407df9a760416'
ACCEPTED_DIGESTS = {RUNTIME_MARKER}
PACKAGES = {'aiohappyeyeballs','aiohttp','aiosignal','attr','attrs','certifi','frozenlist',
            'idna','multidict','propcache','pypdf','typing_extensions','yarl'}
PY_FILES = (
    'package.json', 'paths.py', 'server.py', 'brain.py', 'architecture.txt', 'platform.txt',
    'microphone.py', 'live.py', 'codex_client.py', 'prep.py', 'vault.py', 'memory.py',
    'reading.py', 'reference.py', 'sources.py', 'roles.py','rag.py', 'win_audio.py','textbook.py','knowledge.py',
)
PUBLIC_FILES = {
    'README.md': 'Начало работы.md', 'START.md': 'Быстрый старт.md', 'Проверки.md': 'Проверки.md',
    'THIRD_PARTY.md': 'Компоненты.md', 'guide.html': 'Как пользоваться.html',
    'handoff/ASTRA_GPT_LIVE.md': 'ASTRA_GPT_LIVE.md', 'handoff/LIVE_TEST.html': 'LIVE_TEST.html',
    'handoff/timings.py': 'timings.py', 'handoff/compare_voice.py': 'compare_voice.py',
    'РАЗРАБОТКА.md': 'РАЗРАБОТКА.md',
}
if (ROOT/'question_bank.json').is_file():
    PY_FILES+=('question_bank.json',)
    PUBLIC_FILES['bank_sources/UPSTREAM-LICENSE.txt']='licenses/questions-MIT.txt'
    PUBLIC_FILES['bank_sources/README.md']='Источники вопросов.md'
PUBLIC_FILES['RAG.md']='RAG.md'
BINARY_FOLDERS = ('python', 'vendor')


def runtime_path(name):
    """Select only third-party runtime files. Always build app code and assets from this checkout."""
    rel = PurePosixPath(name)
    if len(rel.parts)<2 or rel.is_absolute() or '..' in rel.parts or '\\' in name or ':' in name or rel.parts[0] != 'Dot Persona':
        raise ValueError('Unsafe archive entry')
    parts = rel.parts[1:]
    if len(parts)>4 and parts[:3] == ('resources', 'app', 'runtime') and parts[3] in BINARY_FOLDERS:
        return Path(*parts[3:])
    if len(parts) == 1 and (rel.suffix in {'.dll', '.pak', '.bin', '.dat', '.json'}
                            or rel.name in {'version', 'Dot Persona.exe', 'LICENSES.chromium.html', 'LICENSE'}):
        return Path('electron', rel.name)
    if parts[0] in {'locales', 'licenses'}:
        return Path('electron', *parts)
    return None


def restore(archive):
    with archive.open('rb') as handle:
        if hashlib.file_digest(handle, 'sha256').hexdigest() not in ACCEPTED_DIGESTS:
            raise ValueError('SHA-256 mismatch. Use the original Dot Persona 0.11.0 Windows x64 release ZIP.')
        handle.seek(0)
        with zipfile.ZipFile(handle) as z:
            for info in z.infolist():
                if info.is_dir():
                    continue
                path = runtime_path(info.filename)
                if path is None:
                    continue
                target = RUNTIME / path
                if not target.resolve().is_relative_to(RUNTIME.resolve()):
                    raise ValueError('Runtime path points outside the project')
                target.parent.mkdir(parents=True, exist_ok=True)
                with z.open(info) as source, target.open('wb') as out:
                    shutil.copyfileobj(source, out, length=1024 * 1024)
    (RUNTIME / '.version').write_text(RUNTIME_MARKER, encoding='ascii')


def copy_tree(source, target):
    shutil.copytree(source, target, dirs_exist_ok=True, ignore=shutil.ignore_patterns(
        '__pycache__', '*.pyc', '*.log', '.git', '.env', '*.db', '*.sqlite*', '*.pem.local'
    ))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', nargs='?', type=Path, help='Official Windows ZIP. Required on first build.')
    args = parser.parse_args()
    if args.archive:
        restore(args.archive)
    marker = RUNTIME / '.version'
    if not marker.is_file() or marker.read_text(encoding='ascii') != RUNTIME_MARKER:
        parser.error('Pass the original Windows ZIP once to restore the runtime.')
    build()


def build():
    if 'question_bank.json' in PY_FILES:
        import paths
        from rag import load
        if not load(ROOT/'question_bank.json')[0]:raise ValueError('Cannot distribute an invalid question bank')
    subprocess.run(['node', 'build.cjs'], cwd=ROOT, check=True)
    DIST.mkdir(parents=True,exist_ok=True)
    for path in (RUNTIME / 'electron').iterdir():
        if path.is_file():shutil.copy2(path,DIST/path.name)
        elif path.name=='locales':copy_tree(path,DIST/path.name)
        elif path.name=='licenses':
            for name in ('lucide-react.txt','manrope.txt','react.txt','react-dom.txt'):
                (DIST/'licenses').mkdir(exist_ok=True)
                shutil.copy2(path/name,DIST/'licenses'/name)
    app = DIST / 'resources' / 'app'
    app.mkdir(parents=True, exist_ok=True)
    copy_tree(RUNTIME/'python', app/'runtime'/'python')
    target=app/'runtime'/'vendor'
    target.mkdir(parents=True,exist_ok=True)
    for path in (RUNTIME/'vendor').iterdir():
        key=path.name.split('-',1)[0] if path.name.endswith('.dist-info') else path.stem
        if key not in PACKAGES:continue
        if path.is_dir():copy_tree(path,target/path.name)
        else:shutil.copy2(path,target/path.name)
    for name in PY_FILES:
        shutil.copy2(ROOT / name, app / name)
    for folder in ('desktop', 'static'):
        copy_tree(ROOT / folder, app / folder)
    copy_tree(ROOT / 'guide', DIST / 'guide')
    for src, dst in PUBLIC_FILES.items():
        shutil.copy2(ROOT / src, DIST / dst)
    print(DIST / 'Dot Persona.exe')


if __name__ == '__main__':
    main()
