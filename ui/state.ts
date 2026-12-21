import { CallSession } from './call/session';
import { errorText } from './errors';
import type { ServerEvent } from './protocol/events';
import { api } from './protocol/http';
import { Wire } from './protocol/socket';
import {
  blank,
  defaults,
  type Line,
  type Mode,
  type Pack,
  type Preferences,
  type Prep,
  type Profile,
  type Row,
  type Status,
  speechPrefs,
} from './types';

export type Page = 'call' | 'persona' | 'prep' | 'history' | 'settings';
export class Store {
  readonly call = new CallSession(this);
  pack: Pack = 'open';
  research = '';
  private revision = 0;
  private readonly listeners = new Set<() => void>();
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  snapshot = () => this.revision;
  launched = false;
  page: Page = 'call';
  status?: Status;
  profiles: Row[] = [];
  history: Row[] = [];
  profile: Profile = blank();
  form: Profile = this.profile;
  dirty = false;
  prep: Prep | null = null;
  selectedDocument = '';
  notice = '';
  noticeError = '';
  overlay = false;
  showProfiles = false;
  prefs: Preferences = { ...defaults };
  readonly socket = new Wire();
  checkingLogin = false;
  selectedMode: Mode = 'codex';
  saving = false;
  devices: MediaDeviceInfo[] = [];
  connectDialog = false;
  private toastTimeout = 0;
  get windows() {
    return this.prefs.source === 'windows';
  }
  get bankAvailable() {
    const bank = this.status?.bank;
    return bank?.state === 'ready' && bank.pack === this.pack;
  }
  get bookEnabled() {
    return this.pack === '1c' && this.status?.book?.state === 'ready' && this.prefs.book;
  }
  get bookPending() {
    return this.pack === '1c' && this.status?.book?.state === 'loading' && this.prefs.book;
  }
  get bankEnabled() {
    return (this.bankAvailable && this.prefs.rag) || this.bookEnabled;
  }
  historyEntry?: Row & { history: Line[] };
  notify = (syncOverlay = true) => {
    this.revision++;
    for (const listener of this.listeners) listener();
    if (this.overlay && syncOverlay) window.desktop.push(this.call.view());
  };
  toast(text: string, error = false) {
    this.notice = text;
    this.noticeError = error ? text : '';
    this.notify(false);
    clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => {
      this.notice = '';
      this.noticeError = '';
      this.notify(false);
    }, 4700);
  }
  async runSafely(run: () => Promise<unknown>) {
    try {
      await run();
    } catch (noticeError) {
      this.toast(errorText(noticeError), true);
    }
  }
  async init() {
    await this.socket.start(this.handleServerEvent, () => {
      this.call.finish(
        'Приложение потеряло связь с локальным процессом. Перезапустите Dot Persona.',
      );
    });
    window.desktop.onAction(this.handleAction);
    this.status = await api('status');
    const saved = await api('prefs');
    const { profile, interrupt: _legacyDuck, source, ...settings } = saved;
    this.prefs = {
      ...defaults,
      provider: this.status.defaultProvider ?? defaults.provider,
      ...settings,
      ...speechPrefs(settings),
      source: window.desktop.systemAudio && source !== 'tab' ? 'windows' : 'tab',
    };
    this.selectedMode = this.prefs.provider === 'live' ? 'live' : 'codex';
    await this.refresh();
    const example =
      window.desktop.systemAudio && this.status?.bank?.pack === '1c'
        ? 'Пример · 1С'
        : 'Пример · Python';
    const first =
      this.profiles.length === 3 &&
      this.profiles.every((profileItem) => profileItem.name.startsWith('Пример · '))
        ? this.profiles.find((row) => row.name === example)
        : undefined;
    await this.select(
      this.profiles.find((row) => row.id === profile)?.id || first?.id || this.profiles[0]?.id,
    );
    if (!this.profile.id) this.page = 'persona';
    this.launched = true;
    this.notify(false);
    const outputs = async () => {
      this.devices = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter(
        (device) => device.kind === 'audiooutput' && device.deviceId,
      );
      if (
        this.prefs.device &&
        !this.devices.some((device) => device.deviceId === this.prefs.device)
      ) {
        this.setPrefs({ mute: true, device: '' });
        this.call.warning =
          'Выбранное устройство отключено. Подсказки заглушены. Проверьте вывод звука.';
      }
      this.notify();
    };
    await outputs();
    navigator.mediaDevices.addEventListener('devicechange', outputs);
    this.notify();
    const timer = window.setInterval(() => this.call.tick(performance.now()), 120);
    window.addEventListener('beforeunload', () => {
      clearInterval(timer);
      this.call.disconnect();
      this.socket.close();
    });
  }
  async checkCli() {
    if (this.checkingLogin) return;
    this.checkingLogin = true;
    this.notify(false);
    try {
      const state = await api('cliStatus');
      if (this.status) this.status.codex = state;
    } finally {
      this.checkingLogin = false;
      this.notify(false);
    }
  }
  async refresh() {
    const list = await api('list');
    this.profiles = list.profiles;
    this.history = list.meetings;
    this.notify(false);
  }
  private selection = 0;
  async select(id?: string) {
    if (this.call.active || this.call.pending) throw Error('Сначала завершите разговор.');
    const revision = ++this.selection;
    const selected = id
      ? await api('profile', { id })
      : { profile: blank(), prep: null, pack: undefined, research: '' };
    if (revision !== this.selection || this.call.active || this.call.pending) return;
    this.pack = selected.pack || 'open';
    this.research = selected.research || '';
    this.call.resetTranscript();
    this.profile = selected.profile;
    this.form = structuredClone(this.profile);
    this.dirty = false;
    this.prep = selected.prep;
    this.selectedDocument = Object.keys(this.prep?.docs || {})[0] || '';
    if (id) {
      clearTimeout(this.saveTimeout);
      await api('prefs', { values: { ...this.prefs, profile: id } });
    }
    if (revision !== this.selection) return;
    this.showProfiles = false;
    this.notify();
  }
  async save() {
    if (this.call.active) throw Error('Сначала завершите разговор.');
    if (
      this.call.lines.length &&
      !this.call.historySaved &&
      !confirm('При сохранении профиля текущая расшифровка будет очищена. Продолжить?')
    )
      return;
    const savedProfile = await api('save', { p: this.form });
    this.form = savedProfile;
    this.profile = savedProfile;
    this.dirty = false;
    await this.refresh();
    await this.select(savedProfile.id);
    this.toast('Профиль сохранён на этом компьютере');
  }
  async prepare(depth: string, mode: string, captureConsent: boolean) {
    if (!this.profile.id) throw Error('Сначала сохраните профиль.');
    await api('prepare', { depth, mode, id: this.profile.id, agreed: captureConsent });
    this.status = await api('status');
    this.notify();
  }
  async materials() {
    const id = this.profile.id;
    if (!id) return;
    const data = await api('profile', { id });
    if (id !== this.profile.id) return;
    this.prep = data.prep;
    this.selectedDocument = Object.keys(this.prep?.docs || {})[0] || '';
    this.notify(false);
  }
  async storeHistory() {
    if (!this.profile.id || !this.call.lines.length || this.saving || this.call.historySaved)
      return;
    const lines = this.call.lines;
    this.saving = true;
    this.notify(false);
    try {
      await api('remember', {
        id: this.profile.id,
        history: lines.map((line) => ({
          text: line.text,
          who: line.who,
          time: line.time,
        })),
        mode: this.call.mode,
        duration: this.call.seconds,
      });
      if (this.call.lines === lines) this.call.historySaved = true;
      await this.refresh();
      this.toast('Текст встречи сохранён в истории');
    } finally {
      this.saving = false;
      this.notify();
    }
  }
  private saveTimeout = 0;
  private persist() {
    clearTimeout(this.saveTimeout);
    this.saveTimeout = window.setTimeout(
      () =>
        this.runSafely(() => api('prefs', { values: { ...this.prefs, profile: this.profile.id } })),
      250,
    );
  }
  setPrefs(update: Partial<Preferences>) {
    this.prefs = { ...this.prefs, ...update };
    this.call.voice?.configure(this.prefs);
    this.persist();
    this.notify();
  }
  async toggleOverlay() {
    this.overlay = !this.overlay;
    this.notify();
    await window.desktop.overlay(this.overlay);
    this.notify();
  }
  handleAction = (action: string) => {
    if (action.startsWith('appearance/')) {
      const [, property, value] = action.split('/');
      if (property === 'overlayScale')
        this.setPrefs({ overlayScale: Math.min(25, Math.max(13, Number(value) || 16)) });
      if (property === 'overlayOpacity')
        this.setPrefs({ overlayOpacity: Math.min(1, Math.max(0.45, Number(value) || 0.96)) });
      if (property === 'compact') this.setPrefs({ compact: value === 'true' });
      if (property === 'quietOverlay') this.setPrefs({ quietOverlay: value === 'true' });
      return;
    }
    switch (action) {
      case 'pip-closed':
        this.overlay = false;
        break;
      case 'mute':
        this.setPrefs({ mute: !this.prefs.mute });
        break;
      case 'stop':
        this.call.finish();
        break;
      case 'pause':
        this.call.pause();
        break;
      case 'listen-off':
        this.call.pause(true);
        break;
      case 'listen-on':
        this.call.pause(false);
        break;
      case 'cut':
        this.call.cut();
        break;
    }
    this.notify();
  };
  showCall() {
    this.page = 'call';
    this.connectDialog = false;
  }
  private handleServerEvent = (message: ServerEvent | ArrayBuffer) => {
    if (message instanceof ArrayBuffer || 'id' in message) {
      this.call.handle(message);
      return;
    }
    if (message.type === 'bookBusy') {
      this.toast(
        'Чтобы выбрать другую книгу, завершите разговор или дождитесь конца импорта.',
        true,
      );
      return;
    }
    if (message.type === 'status') {
      const changed = this.status?.book?.state === 'loading' && message.book?.state !== 'loading';
      this.status = message;
      this.notify(false);
      if (changed && message.book?.error) this.toast(message.book.error, true);
      else if (changed && message.book?.state === 'ready' && !message.book.reused)
        this.toast(`Книга 1С готова · в поиске ${message.book.indexed} стр.`);
      return;
    }
    if (message.type === 'job') {
      if (this.status) this.status.job = message.job;
      if ((message.job.percent === 100 || message.job.error) && message.job.id === this.profile.id)
        this.runSafely(() => this.materials());
      this.notify(false);
      return;
    }
  };
}

export const model = new Store();
export function go(page: Page) {
  model.page = page;
  model.notify(false);
}
