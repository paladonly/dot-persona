const { spawnSync } = require('node:child_process');
const { existsSync, mkdirSync } = require('node:fs');
const { resolve } = require('node:path');

const root = resolve(__dirname, '..');
const virtualenv = resolve(
  root,
  '.venv',
  process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
);
const python = process.env.PYTHON || (existsSync(virtualenv) ? virtualenv : 'python');
const sources = ['persona', 'tests', 'tools', 'voice_tests', 'app.py', 'bundle.py'];
const env = { ...process.env, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' };

function run(command, ...args) {
  console.log('\n›', command === python ? 'python' : 'node', ...args);
  const result = spawnSync(command, args, { stdio: 'inherit', cwd: root, env });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const node = (...args) => run(process.execPath, ...args);
const py = (...args) => run(python, ...args);

function verifySource() {
  node(require.resolve('@biomejs/biome/bin/biome'), 'check', '--error-on-warnings');
  node(require.resolve('typescript/bin/tsc'), '--noEmit');
  py('-m', 'ruff', 'format', '--check', ...sources);
  py('-m', 'ruff', 'check', ...sources);
  py('-m', 'mypy');
}

function verifyLogic() {
  py(
    '-W',
    'error::RuntimeWarning',
    '-m',
    'unittest',
    'discover',
    '-s',
    'tests',
    '-t',
    '.',
    '-p',
    'test_*.py',
  );
  node('--test', 'tests/*.test.cjs');
  node('tests/speech.cjs');
  for (const pack of ['1c', 'python']) {
    py('tools/check_bank.py', '--strict', '--pack', pack, '--loops', '12');
    if (process.argv.includes('--sources')) {
      py('tools/build_bank.py', '--fetch', '--check', '--pack', pack);
      py('tools/check_headings.py', '--pack', pack);
    }
  }
  py('tools/replay_banks.py', '--check');
}

function verifyInterface() {
  node('build.cjs');
  node('voice_tests/test_player.cjs');
  node('tests/guide.cjs');
  for (const flags of [
    ['--webrtc'],
    ['--bank'],
    ['--bank', '--python'],
    ['--roles'],
    ['--windows'],
    ['--integrated'],
    ['--layout'],
  ])
    py('tests/browser.py', ...flags);
}

mkdirSync(resolve(root, 'runtime/screens'), { recursive: true });
verifySource();
verifyLogic();
if (process.argv.includes('--browser')) verifyInterface();
console.log('\nПроверки пройдены.');
