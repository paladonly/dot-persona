const fs = require('node:fs');
const { gunzipSync } = require('node:zlib');
const path = require('node:path');
const { Resvg } = require('@resvg/resvg-js');
const esbuild = require('esbuild');

const output = 'static';
const write = (name, contents) => fs.writeFileSync(path.join(output, name), contents);

function buildIcons() {
  const svg = fs.readFileSync(path.join(output, 'mark.svg'));
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const images = sizes.map((width) =>
    new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render().asPng(),
  );
  write('logo.png', images.at(-1));
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  for (const [index, image] of images.entries()) {
    const entry = 6 + index * 16;
    const width = sizes[index] % 256;
    header[entry] = width;
    header[entry + 1] = width;
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(image.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += image.length;
  }
  write('icon.ico', Buffer.concat([header, ...images]));
}

function packageRoot(input) {
  const filename = fs.realpathSync(input);
  const marker = `${path.sep}node_modules${path.sep}`;
  const index = filename.lastIndexOf(marker);
  if (index < 0) return;
  const segments = filename.slice(index + marker.length).split(path.sep);
  return path.join(
    filename.slice(0, index),
    'node_modules',
    ...segments.slice(0, segments[0].startsWith('@') ? 2 : 1),
  );
}

function writeNotices(inputs) {
  const roots = new Set(inputs.filter((name) => name.includes('node_modules/')).map(packageRoot));
  const notices = [];
  for (const directory of roots) {
    if (!directory) continue;
    const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
    const license = fs
      .readdirSync(directory)
      .find((name) => /^licen[sc]e(\.(md|txt))?$/i.test(name));
    if (!license) throw Error(`Missing license for ${manifest.name}`);
    const body = fs
      .readFileSync(path.join(directory, license), 'utf8')
      .replace(/\r\n/g, '\n')
      .trim();
    notices.push(`${manifest.name} ${manifest.version}\n\n${body}`);
  }
  write('third-party.txt', `${notices.sort().join(`\n\n${'='.repeat(64)}\n\n`)}\n`);
  return notices.length;
}

function buildPlayer() {
  const directory = 'voice_tests';
  const load = (name) => fs.readFileSync(path.join(directory, name), 'utf8');
  const raw = gunzipSync(fs.readFileSync(path.join(directory, 'fixtures.json.gz')));
  const clips = JSON.stringify(JSON.parse(raw.toString('utf8'))).replaceAll('<', '\\u003c');
  const page = load('player.template.html')
    .replace('__STYLE__', () => load('player.css'))
    .replace('__SCRIPT__', () => load('player.js'))
    .replace('__CLIPS__', () => clips);
  fs.writeFileSync(path.join(directory, 'LIVE_TEST.html'), page);
}

function build() {
  buildPlayer();
  buildIcons();
  esbuild.buildSync({
    entryPoints: ['desktop/main.ts', 'desktop/preload.ts'],
    bundle: true,
    outdir: 'runtime/shell',
    outExtension: { '.js': '.cjs' },
    platform: 'node',
    external: ['electron'],
    target: 'node22',
    minifySyntax: true,
    minifyWhitespace: true,
    legalComments: 'none',
  });
  const { metafile } = esbuild.buildSync({
    entryPoints: ['ui/client.tsx', 'ui/capture.ts', 'ui/input.ts'],
    outdir: output,
    bundle: true,
    metafile: true,
    minify: true,
    legalComments: 'external',
    sourcemap: false,
    target: 'chrome120',
    jsx: 'automatic',
    loader: { '.woff2': 'file' },
    assetNames: '[name]-[hash]',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const licenses = writeNotices(Object.keys(metafile.inputs));
  const files = Object.keys(metafile.outputs).map((file) => path.basename(file));
  files.push(
    'logo.png',
    'icon.ico',
    'mark.svg',
    'index.html',
    'loading.html',
    'capture.html',
    'third-party.txt',
  );
  write('manifest.json', `${JSON.stringify(files.sort(), null, 2)}\n`);
  console.log('Frontend built', files.length, 'files,', licenses, 'licenses');
}
build();
