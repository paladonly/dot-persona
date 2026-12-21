import { release } from 'node:os';
import { join } from 'node:path';
import { app, BrowserWindow, type BrowserWindowConstructorOptions, screen } from 'electron';
import type { Meter, View } from '../ui/types';
import { assets, product, smoke } from './config';

const windows = process.platform === 'win32';
const acrylic = windows && Number(release().split('.')[2]) >= 22621;
const COMPACT_HEIGHT = 293;
const FULL_HEIGHT = 590;

function clamp(value: number | undefined, min: number, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(1, Math.max(min, value))
    : fallback;
}

export function setGlass(window: BrowserWindow, amount: number) {
  if (windows && !acrylic && !window.isDestroyed())
    window.setOpacity(1 - 0.095 * clamp(amount, 0, 0.72));
}

function createWindow(floating: boolean, options: BrowserWindowConstructorOptions) {
  const window = new BrowserWindow({
    ...options,
    show: false,
    icon: join(assets, 'icon.ico'),
    title: product,
    autoHideMenuBar: true,
    backgroundColor: acrylic ? '#00000000' : floating ? '#07182c' : '#dceeff',
    backgroundMaterial: acrylic ? 'acrylic' : 'none',
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      backgroundThrottling: false,
      spellcheck: false,
      partition: 'persona-temp',
      devTools: !app.isPackaged,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.on('will-attach-webview', (event) => event.preventDefault());
  window.setMenu(null);
  window.once('ready-to-show', () => {
    if (smoke || window.isDestroyed()) return;
    if (floating) window.showInactive();
    else window.show();
  });
  return window;
}

export function createMainWindow() {
  return createWindow(false, {
    width: 1300,
    height: 875,
    minWidth: 900,
    minHeight: 610,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#163554', height: 36 },
  });
}

export function sendAction(main: BrowserWindow, action: string) {
  if (!main.isDestroyed()) main.webContents.send('action', action);
}

export class OverlayWindow {
  window?: BrowserWindow;
  private state?: View;

  constructor(
    private readonly main: BrowserWindow,
    private readonly origin: string,
  ) {}

  async toggle(show: boolean) {
    if (this.window && !this.window.isDestroyed()) {
      if (!show) this.window.close();
      else if (!smoke) this.window.showInactive();
      return;
    }
    if (!show) return;
    const area = screen.getDisplayMatching(this.main.getBounds()).workArea;
    const width = Math.min(448, area.width - 22);
    const height = Math.min(
      this.state?.prefs.compact ? COMPACT_HEIGHT : FULL_HEIGHT,
      area.height - 40,
    );
    const overlay = createWindow(true, {
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: true,
      x: area.x + area.width - width - 18,
      y: area.y + 22,
      width,
      height,
      minHeight: 262,
      minWidth: 348,
      maxWidth: 950,
    });
    this.window = overlay;
    this.visibility(this.state?.prefs.overlayOpacity);
    overlay.setAlwaysOnTop(true, 'floating');
    overlay.on('closed', () => {
      if (this.window === overlay) {
        this.window = undefined;
        this.state = undefined;
        sendAction(this.main, 'pip-closed');
      }
    });
    await overlay.loadURL(`${this.origin}/?view=overlay`);
  }

  private visibility(amount?: number) {
    if (this.window && !this.window.isDestroyed()) this.window.setOpacity(clamp(amount, 0.45, 0.9));
  }

  private resize(compact: boolean) {
    if (!this.window) return;
    const bounds = this.window.getBounds();
    const area = screen.getDisplayMatching(bounds).workArea;
    const height = compact ? COMPACT_HEIGHT : Math.min(FULL_HEIGHT, area.height - 40);
    const y = Math.max(area.y, Math.min(bounds.y, area.y + area.height - height));
    this.window.setBounds({ ...bounds, y, height });
  }

  update(view: View) {
    if (this.state?.prefs.overlayOpacity !== view.prefs.overlayOpacity)
      this.visibility(view.prefs.overlayOpacity);
    this.state = view;
    this.refresh();
  }

  levels(values: Meter) {
    if (
      !this.state ||
      !Array.isArray(values) ||
      values.length !== 3 ||
      !values.every(Number.isFinite)
    )
      return;
    this.state.meters = values;
    if (this.window && !this.window.isDestroyed())
      this.window.webContents.send('pip-levels', values);
  }

  private refresh() {
    if (this.state && this.window && !this.window.isDestroyed())
      this.window.webContents.send('pip-state', this.state);
  }

  command(action: string, value?: number | boolean) {
    if (!this.window || this.window.isDestroyed()) return;
    switch (action) {
      case 'refresh':
        this.refresh();
        break;
      case 'alpha':
      case 'scale':
        if (typeof value === 'number' && Number.isFinite(value)) {
          if (action === 'alpha') this.visibility(value);
          const property = action === 'alpha' ? 'overlayOpacity' : 'overlayScale';
          sendAction(this.main, ['appearance', property, value].join('/'));
        }
        break;
      case 'compact':
      case 'quiet':
        if (typeof value === 'boolean') {
          if (action === 'compact') this.resize(value);
          const property = action === 'compact' ? 'compact' : 'quietOverlay';
          sendAction(this.main, ['appearance', property, value].join('/'));
        }
        break;
      case 'close':
        this.window.close();
        break;
      case 'main':
        this.main.show();
        this.main.focus();
        break;
      case 'mute':
      case 'stop':
      case 'pause':
      case 'cut':
        sendAction(this.main, action);
        break;
    }
  }
}
