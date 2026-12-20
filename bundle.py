"""Build the Windows application with the shared, verified 0.9.0 / 0.10.x runtime. No network calls."""
import argparse
import hashlib
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parent
RUNTIME = ROOT / 'runtime'
DIST = ROOT / 'dist' / 'Dot Persona'
# The dependency set is identical in these releases. Keep the existing local marker valid.
RUNTIME_MARKER = '2db68d43041ea1f382d9f7306c280b639cb900a4ea6717bd9301bee3e8daf29c'
ACCEPTED_DIGESTS = {
    RUNTIME_MARKER,  # 0.9.0
    '09a925eba02df7e2fd44a59c2162f735350dac027df1f240a8f9dcee02c8a710',  # 0.10.1
    '5b9d9cd0d053756282729c4f3797c7144667875c75e6dd35e33aa31eafaea54f',  # 0.10.0
}
PY_FILES = (
    'package.json', 'paths.py', 'server.py', 'brain.py', 'architecture.txt', 'platform.txt',
    'voice.py', 'speech.ps1', 'live.py', 'prep.py', 'engine.py', 'vault.py', 'memory.py',
    'local.py', 'reading.py', 'reference.py', 'sources.py', 'roles.py',
)
PUBLIC_FILES = {
    'README.md': 'Начало работы.md', 'Проверки.md': 'Проверки.md',
    'THIRD_PARTY.md': 'Компоненты.md', 'guide.html': 'Как пользоваться.html',
    'handoff/ASTRA_GPT_LIVE.md': 'ASTRA_GPT_LIVE.md', 'handoff/LIVE_TEST.html': 'LIVE_TEST.html',
    'handoff/timings.py': 'timings.py',
}
BINARY_FOLDERS = ('python', 'llama', 'models', 'vendor')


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
            raise ValueError('SHA-256 mismatch. Use the original Dot Persona 0.10.1, 0.10.0 or 0.9.0 Windows x64 release ZIP.')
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
    subprocess.run(['node', 'build.cjs'], cwd=ROOT, check=True)
    copy_tree(RUNTIME / 'electron', DIST)
    app = DIST / 'resources' / 'app'
    app.mkdir(parents=True, exist_ok=True)
    for folder in BINARY_FOLDERS:
        copy_tree(RUNTIME / folder, app / 'runtime' / folder)
    for name in PY_FILES:
        shutil.copy2(ROOT / name, app / name)
    for folder in ('desktop', 'static'):
        copy_tree(ROOT / folder, app / folder)
    for folder in ('guide', 'licenses'):
        copy_tree(ROOT / folder, DIST / folder)
    for src, dst in PUBLIC_FILES.items():
        shutil.copy2(ROOT / src, DIST / dst)
    print(DIST / 'Dot Persona.exe')


if __name__ == '__main__':
    main()
