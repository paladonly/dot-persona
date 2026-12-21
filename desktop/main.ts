import { join } from 'node:path';
import { app, type BrowserWindow, dialog, globalShortcut, type WebContents } from 'electron';
import { Backend } from './backend';
import { bind } from './commands';
import {
  assets,
  bookArgument,
  edition,
  product,
  root,
  smoke,
  testing,
  withoutBook,
} from './config';
import { createMainWindow, OverlayWindow } from './windows';

const backend = new Backend();
let main: BrowserWindow | undefined;
let startupBook = withoutBook ? '' : bookArgument(process.argv);
let leaving = false;

app.setName(product);
app.setAppUserModelId('DotPersona.Desktop');
if (testing) {
  app.setPath('userData', join(root, 'runtime', 'test-electron'));
  app.disableHardwareAcceleration();
}
if (smoke) app.commandLine.appendSwitch('mute-audio');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');

function fail(message: string) {
  if (leaving) return;
  leaving = true;
  backend.stop();
  if (testing) console.error(message);
  else dialog.showErrorBox(product, message);
  app.exit(1);
}

function allowAudioOutput(contents: WebContents | null, permission: string) {
  return Boolean(
    main &&
      !main.isDestroyed() &&
      contents === main.webContents &&
      permission === 'speaker-selection' &&
      backend.origin &&
      contents.getURL() === `${backend.origin}/`,
  );
}

function secondInstance(args: string[], data: unknown) {
  const extra = data && typeof data === 'object' ? data : {};
  const book = 'book' in extra ? extra.book : undefined;
  const noBook = 'noBook' in extra && extra.noBook === true;
  const selection = 'edition' in extra ? extra.edition : undefined;
  if (main && !main.isDestroyed()) {
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
  }
  const file = bookArgument(['--book', book]) || bookArgument(args);
  const differentBook =
    (!withoutBook && (noBook || args.includes('--no-book'))) || (withoutBook && file);
  const differentEdition = selection && selection !== edition;
  if (differentEdition || differentBook) {
    if (!testing)
      void dialog.showMessageBox({
        type: 'info',
        title: product,
        message:
          'Dot Persona уже открыта. Завершите разговор и закройте приложение, чтобы запустить другой режим.',
      });
    return;
  }
  if (file && !withoutBook && !leaving && !backend.importBooks([file])) startupBook = file;
}

type SmokeTest = (
  window: BrowserWindow,
  overlay: () => BrowserWindow | undefined,
  root: string,
  app: Electron.App,
) => Promise<void>;

async function start() {
  const window = createMainWindow();
  main = window;
  const session = window.webContents.session;
  session.setPermissionRequestHandler((contents, permission, done) =>
    done(allowAudioOutput(contents, permission)),
  );
  session.setPermissionCheckHandler(allowAudioOutput);
  window.on('closed', () => app.quit());
  await Promise.all([
    backend.start(() => fail('Локальный процесс завершён. Откройте Dot Persona заново.')),
    window.loadFile(join(assets, 'loading.html')),
  ]);
  if (leaving) return;
  if (startupBook) {
    backend.importBooks([startupBook]);
    startupBook = '';
  }
  const overlay = new OverlayWindow(window, backend.origin);
  bind(window, overlay, backend);
  await window.loadURL(`${backend.origin}/`);
  if (smoke) {
    const test: SmokeTest = require(join(__dirname, 'smoke.cjs'));
    await test(window, () => overlay.window, root, app);
  }
}

app.on('before-quit', () => {
  leaving = true;
  globalShortcut.unregisterAll();
  backend.stop();
});
app.on('window-all-closed', () => app.quit());
if (app.requestSingleInstanceLock({ book: startupBook, noBook: withoutBook, edition })) {
  app.on('second-instance', (_event, args, _cwd, extra) => secondInstance(args, extra));
  app
    .whenReady()
    .then(start)
    .catch((error: unknown) =>
      fail(error instanceof Error ? error.message : 'Ошибка запуска Dot Persona.'),
    );
} else app.quit();
