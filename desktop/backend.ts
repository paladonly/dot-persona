import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { edition, root, smoke, testing, withoutBook } from './config';

const startupDeadline = 60_000;
const runtime = join(root, 'runtime');

function environment() {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
    PYTHONNOUSERSITE: '1',
    PYTHONDONTWRITEBYTECODE: '1',
    DOT_PERSONA_EDITION: edition,
  };
  for (const name of Object.keys(env)) {
    if (
      name.startsWith('OPENAI_') ||
      ['PYTHONPATH', 'PYTHONHOME', 'PERSONA_DATA', 'DP_BOOK'].includes(name)
    )
      delete env[name];
  }
  if (testing)
    env.PERSONA_DATA = smoke
      ? mkdtempSync(join(runtime, 'desktop-test-'))
      : join(runtime, 'desktop-test-data');
  return env;
}

function handshake(line: string) {
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  if (!message || typeof message !== 'object' || !('address' in message) || !('token' in message))
    return;
  const { address, token } = message;
  if (
    typeof address !== 'string' ||
    !/^127\.0\.0\.1:\d+$/.test(address) ||
    typeof token !== 'string' ||
    !token
  )
    return;
  return { origin: `http://${address}`, token };
}

export class Backend {
  private service?: ChildProcessWithoutNullStreams;
  origin = '';
  token = '';

  async start(onExit: () => void) {
    const python = join(runtime, 'python', 'python.exe');
    if (!existsSync(python)) throw Error('В комплекте не найден Python 3.12.');
    const args = ['-u', '-X', 'utf8', '-m', 'persona'];
    if (testing) args.push('--test');
    if (withoutBook) args.push('--no-book');
    const child = spawn(python, args, {
      cwd: root,
      env: environment(),
      windowsHide: true,
      stdio: 'pipe',
    });
    this.service = child;
    child.stderr.on('data', (data: Buffer) => {
      if (testing) process.stderr.write(data);
    });
    child.on('exit', onExit);
    child.stdin.on('error', onExit);
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(Error('Локальный сервер не ответил за минуту.')),
        startupDeadline,
      );
      const output = createInterface({ input: child.stdout });
      child.once('error', (error) => {
        clearTimeout(timeout);
        reject(error);
      });
      output.on('line', (line) => {
        if (this.origin) return;
        const ready = handshake(line);
        if (!ready) return;
        clearTimeout(timeout);
        this.origin = ready.origin;
        this.token = ready.token;
        resolve();
      });
    });
  }

  importBooks(books: string[]): boolean {
    if (withoutBook || !this.service?.stdin.writable || !this.origin) return false;
    this.service.stdin.write(`${JSON.stringify({ books })}\n`);
    return true;
  }

  stop() {
    if (this.service?.stdin.writable) this.service.stdin.end('q');
  }
}
