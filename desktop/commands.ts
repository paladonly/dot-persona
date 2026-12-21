import {
  type BrowserWindow,
  globalShortcut,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  ipcMain,
} from 'electron';
import type { Meter, View } from '../ui/types';
import type { Backend } from './backend';
import { testing } from './config';
import { chooseBooks, exportNotes, openGuide, visit } from './files';
import { type OverlayWindow, sendAction, setGlass } from './windows';

const shortcuts = {
  'Control+F7': 'listen-off',
  'Control+F8': 'listen-on',
  F9: 'cut',
  'Control+F9': 'mute',
};

function registerKeys(main: BrowserWindow, enabled: boolean) {
  globalShortcut.unregisterAll();
  if (!enabled || testing) return [];
  const unavailable: string[] = [];
  for (const [key, action] of Object.entries(shortcuts)) {
    try {
      const registered = globalShortcut.register(key, () => sendAction(main, action));
      if (!registered) unavailable.push(key);
    } catch {
      unavailable.push(key);
    }
  }
  return unavailable;
}

export function bind(main: BrowserWindow, overlay: OverlayWindow, backend: Backend) {
  function fromMain<Args extends unknown[], Result>(handler: (...args: Args) => Result) {
    return (event: IpcMainInvokeEvent | IpcMainEvent, ...args: Args) => {
      if (main.isDestroyed() || event.sender !== main.webContents) return;
      return handler(...args);
    };
  }

  ipcMain.handle(
    'auth',
    fromMain(() => backend.token),
  );
  ipcMain.handle('help', fromMain(openGuide));
  ipcMain.handle(
    'visit',
    fromMain((address: string) => visit(address, backend.origin)),
  );
  ipcMain.handle(
    'pick-books',
    fromMain(async () => {
      const paths = await chooseBooks(main);
      return paths.length > 0 && backend.importBooks(paths);
    }),
  );
  ipcMain.handle(
    'export',
    fromMain((docs: Record<string, string>) => exportNotes(main, docs)),
  );
  ipcMain.handle(
    'keys',
    fromMain((enabled: boolean) => registerKeys(main, enabled)),
  );
  ipcMain.handle(
    'overlay',
    fromMain((show: boolean) => overlay.toggle(show)),
  );
  ipcMain.on(
    'glass',
    fromMain((amount: number) => setGlass(main, amount)),
  );
  ipcMain.on(
    'pip-state',
    fromMain((state: View) => overlay.update(state)),
  );
  ipcMain.on(
    'pip-levels',
    fromMain((values: Meter) => overlay.levels(values)),
  );
  ipcMain.on('pip-cmd', (event, action: string, value?: number | boolean) => {
    if (
      overlay.window &&
      !overlay.window.isDestroyed() &&
      event.sender === overlay.window.webContents
    )
      overlay.command(action, value);
  });
}
