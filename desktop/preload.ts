import { contextBridge, type IpcRendererEvent, ipcRenderer } from 'electron';

type Bridge = Window['desktop'];
type Floating = Pick<Bridge, 'onLevels' | 'onState' | 'command'>;
type Main = Omit<Bridge, keyof Floating>;

function on<Value>(channel: string, callback: (value: Value) => void) {
  const handler = (_event: IpcRendererEvent, value: Value) => callback(value);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

const overlay: Floating = {
  command: (name, value) => ipcRenderer.send('pip-cmd', name, value),
  onLevels: (callback) => on('pip-levels', callback),
  onState: (callback) => on('pip-state', callback),
};

const main: Main = {
  systemAudio: process.platform === 'win32',
  glass: (amount) => ipcRenderer.send('glass', amount),
  pickBooks: () => ipcRenderer.invoke('pick-books'),
  auth: () => ipcRenderer.invoke('auth'),
  visit: (url) => ipcRenderer.invoke('visit', url),
  help: () => ipcRenderer.invoke('help'),
  keys: (enabled) => ipcRenderer.invoke('keys', enabled),
  overlay: (visible) => ipcRenderer.invoke('overlay', visible),
  pushLevels: (levels) => ipcRenderer.send('pip-levels', levels),
  push: (state) => ipcRenderer.send('pip-state', state),
  onAction: (callback) => on('action', callback),
  exportDocs: (documents) => ipcRenderer.invoke('export', documents),
};

if (location.protocol === 'http:' && location.hostname === '127.0.0.1') {
  const view = new URLSearchParams(location.search).get('view');
  contextBridge.exposeInMainWorld('desktop', view === 'overlay' ? overlay : main);
}
