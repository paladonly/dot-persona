import { Tooltip } from '@base-ui/react/tooltip';
import {
  AudioLines,
  BookOpen,
  ChevronsUpDown,
  CircleCheck,
  History,
  Layers3,
  LoaderCircle,
  Plus,
  ScanFace,
  Settings2,
  TriangleAlert,
  UserRound,
  X,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { Call } from './call/Call';
import { Consent } from './call/Consent';
import { Dialog, Icon } from './components/controls';
import { Overlay } from './Overlay';
import { HistoryPage } from './pages/History';
import { Persona } from './pages/Persona';
import { PrepPage } from './pages/Preparation';
import { Settings } from './pages/Settings';
import { model as app, type Page } from './state';
import './style.css';
import { packNames } from './types';

const navigation = [
  ['call', 'Разговор', AudioLines],
  ['persona', 'Персона', UserRound],
  ['prep', 'Подготовка', Layers3],
  ['history', 'История', History],
  ['settings', 'Настройки', Settings2],
] as const;
const initials = (name: string) =>
  name.startsWith('Пример · ')
    ? (
        { 'Пример · 1С': '1С', 'Пример · Python': 'Py', 'Пример · Продукт': 'PM' } as Record<
          string,
          string
        >
      )[name] || name[0]
    : name[0];
function Profiles() {
  function selectProfile(id?: string) {
    if (app.dirty && !confirm('Оставить несохранённые изменения и сменить профиль?')) return;
    if (
      app.call.lines.length &&
      !app.call.historySaved &&
      !confirm('Очистить несохранённый разговор при смене профиля?')
    )
      return;
    app.runSafely(async () => {
      await app.select(id);
      if (!id) {
        app.page = 'persona';
        app.notify(false);
      }
    });
  }
  return (
    <Dialog
      title="Профили"
      close={() => {
        app.showProfiles = false;
        app.notify(false);
      }}
    >
      <div className="profiles">
        {app.profiles.map((profile) => (
          <button
            type="button"
            key={profile.id}
            onClick={() => selectProfile(profile.id)}
            className={profile.id === app.profile.id ? 'chosen' : ''}
          >
            <div className="avatar">{initials(profile.name)}</div>
            <div className="grow">
              <b className="ellip">{profile.name}</b>
              <span className="dim ellip">{profile.role}</span>
            </div>
            {profile.id === app.profile.id && <CircleCheck size={18} />}
          </button>
        ))}
      </div>
      <button type="button" className="primary full" onClick={() => selectProfile()}>
        <Plus />
        Создать персону
      </button>
    </Dialog>
  );
}
function Sidebar() {
  function navigate(key: Page) {
    app.page = key;
    app.notify(false);
  }
  const ready = app.status?.ready,
    viaCodex = app.prefs.provider === 'codex',
    connected = viaCodex ? app.status?.codex?.state === 'ready' : app.status?.cloud;
  return (
    <aside className="nav">
      <div className="brand">
        <Icon size={36} />
        Dot Persona
      </div>
      <button
        type="button"
        data-testid="profiles"
        className="profile"
        onClick={() => {
          app.showProfiles = true;
          app.notify(false);
        }}
        disabled={!app.launched || app.call.active}
        title={
          app.call.active ? 'Во время разговора персона закреплена' : 'Выбрать или добавить профиль'
        }
      >
        <div className="avatar">{initials(app.profile.name) || <ScanFace />}</div>
        <div className="grow">
          <b className="ellip">{app.profile.name || 'Новая персона'}</b>
          <span className="ellip">
            {app.dirty ? 'Есть изменения' : app.profile.role || 'Настройте профиль'}
          </span>
        </div>
        <ChevronsUpDown size={15} />
      </button>
      <nav aria-label="Разделы">
        {navigation.map(([key, label, Icon]) => (
          <button
            type="button"
            data-testid={`nav-${key}`}
            key={key}
            className={`navitem ${app.page === key ? 'current' : ''}`}
            aria-current={app.page === key ? 'page' : undefined}
            onClick={() => navigate(key)}
          >
            <Icon />
            {label}
            {key === 'call' && app.call.active && <i className="dot" />}
            {key === 'persona' && app.dirty && <i className="dot warn" />}
            {key === 'prep' &&
              app.status?.job &&
              app.status.job.percent > 0 &&
              app.status.job.percent < 100 && <LoaderCircle className="spin" />}
          </button>
        ))}
      </nav>
      <button
        type="button"
        className="navitem help"
        onClick={() => app.runSafely(() => window.desktop.help())}
      >
        <BookOpen />
        Как пользоваться
      </button>
      <div className="process">
        <span>
          {ready ? (
            <i className={`dot ${connected ? '' : 'warn'}`} />
          ) : (
            <LoaderCircle className="spin" />
          )}
          {ready
            ? viaCodex
              ? connected
                ? 'Codex · ChatGPT'
                : app.status?.codex?.state === 'checking'
                  ? 'Проверяю Codex…'
                  : 'Настроить Codex'
              : connected
                ? 'Ключ OpenAI добавлен'
                : 'API не подключён'
            : 'Запуск…'}
        </span>
        <small>
          {ready
            ? app.pack === '1c' && app.status?.docs
              ? `Справка 1С · ${app.status.docs.toLocaleString('ru-RU')}`
              : `Материалы · ${packNames[app.pack]}`
            : 'Подготавливаю звук и поиск'}
        </small>
      </div>
    </aside>
  );
}
function App() {
  useSyncExternalStore(app.subscribe, app.snapshot);
  useEffect(() => {
    app.runSafely(() => app.init());
  }, []);
  const { glass } = app.prefs;
  useEffect(() => {
    window.desktop.glass?.(glass);
  }, [glass]);
  return (
    <div className="app" style={{ '--glass': glass } as React.CSSProperties}>
      <div className="titlebar" aria-hidden="true" />
      <div className="shell">
        <Sidebar />
        <main className="workspace">
          {app.page === 'call' ? (
            <Call />
          ) : app.page === 'persona' ? (
            <Persona key={app.profile.id} />
          ) : app.page === 'prep' ? (
            <PrepPage key={app.profile.id} />
          ) : app.page === 'history' ? (
            <HistoryPage />
          ) : (
            <Settings />
          )}
          {app.page !== 'call' && app.call.active && (
            <button
              type="button"
              className="return"
              onClick={() => {
                app.page = 'call';
                app.notify(false);
              }}
            >
              <AudioLines />К разговору
            </button>
          )}
        </main>
      </div>
      {app.notice && (
        <div role="status" className={`toast${app.noticeError ? ' error' : ''}`}>
          {app.noticeError ? <TriangleAlert /> : <CircleCheck />}
          <span>{app.notice}</span>
          <button
            type="button"
            aria-label="Закрыть сообщение"
            onClick={() => {
              app.notice = '';
              app.notify(false);
            }}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {app.showProfiles && <Profiles />}
      {app.connectDialog && <Consent />}
    </div>
  );
}
const overlay = new URLSearchParams(location.search).get('view') === 'overlay';
if (overlay) document.body.classList.add('pip');
const root = document.getElementById('root');
if (root)
  createRoot(root).render(
    <Tooltip.Provider delay={450}>{overlay ? <Overlay /> : <App />}</Tooltip.Provider>,
  );
