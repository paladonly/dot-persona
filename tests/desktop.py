from pathlib import Path
import os,subprocess,sys
root=Path(__file__).resolve().parents[1]
env={k:v for k,v in os.environ.items() if not k.startswith(('ELECTRON_','OPENAI_'))}
args=[str(root/'dist'/'openai'/'Dot Persona'/'Dot Persona.exe')] if len(sys.argv)==1 else [sys.argv[1]]
r=subprocess.run(args+['--persona-smoke'],timeout=125,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,creationflags=subprocess.CREATE_NO_WINDOW)
out=r.stdout.decode('utf-8','replace')
print(out,flush=True)
if r.returncode or 'OK: desktop' not in out:sys.exit(1)
