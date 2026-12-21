import { ArrowUpRight, RefreshCw, X } from 'lucide-react';
import { useState } from 'react';
import { Toggle } from '../components/controls';
import { api } from '../protocol/http';
import { model as app } from '../state';
import { type Preferences, packNames } from '../types';

export function Components() {
  const status = app.status;
  return (
    <section className="panel stack">
      <h2>Компоненты</h2>
      <div className="specs">
        <div>
          <span>Голос</span>
          <b>GPT-Live</b>
        </div>
        <div>
          <span>Микрофон</span>
          <b>Локально · API по выбору</b>
        </div>
        <div>
          <span>Материалы</span>
          <b>{packNames[app.pack]}</b>
        </div>
        {app.pack === '1c' && (
          <>
            <div>
              <span>Справка 1С</span>
              <b>{status?.platform || '—'}</b>
            </div>
            <div>
              <span>Разделов справки</span>
              <b>{status?.docs.toLocaleString('ru-RU') || '—'}</b>
            </div>
          </>
        )}
        <div>
          <span>Интервью</span>
          <b>Codex или Astra</b>
        </div>
      </div>
    </section>
  );
}

export function CodexSettings() {
  const status = app.status;
  const preferences = app.prefs;
  const set = (update: Partial<Preferences>) => app.setPrefs(update);
  return (
    <section id="settings-codex" tabIndex={-1} className="panel stack">
      <div className="split">
        <h2>Codex Live</h2>
        <span
          data-testid="cli-state"
          className={`chip ${status?.codex?.state === 'ready' ? 'listening' : ''}`}
        >
          {
            {
              ready: 'Вход выполнен',
              missing: 'Не найден',
              test: 'Тест',
              signin: 'Нужен вход',
              unknown: 'Не отвечает',
              checking: 'Проверяю…',
            }[status?.codex?.state || 'checking']
          }
        </span>
      </div>
      <p>
        Голос и подготовка через аккаунт ChatGPT. Используются лимиты Codex. Поддержка голоса
        зависит от версии CLI и аккаунта.
      </p>
      <label className="field">
        Какую голосовую модель запросить
        <select
          aria-label="Голос Codex"
          value={preferences.codexVoice}
          disabled={app.call.active}
          onChange={(event) => set({ codexVoice: event.target.value as Preferences['codexVoice'] })}
        >
          <option value="gpt-live-1.2">GPT-Live 1.2</option>
          <option value="auto">По умолчанию в Codex</option>
        </select>
      </label>
      <small>
        Версия в ответе сервиса может отсутствовать. Если сеанс не запускается, выберите вариант по
        умолчанию.
      </small>
      <Toggle
        label="Предпочитать GPT-6 Luna для уточнений"
        blurb="Если модель доступна в Codex, она поможет с разбором сложных вопросов. Иначе используется обычная текстовая модель аккаунта. Подготовка всегда идёт с настройками Codex."
        disabled={app.call.active}
        on={preferences.fastAdvisor}
        set={(enabled) => set({ fastAdvisor: enabled })}
      />
      {status?.codex?.state !== 'ready' && (
        <small>
          Установите Codex CLI. В терминале выполните <code>codex login</code> и войдите через
          ChatGPT.
        </small>
      )}
      {status?.codex?.version && <small>Codex CLI {status.codex.version} · WebRTC</small>}
      <div className="buttons wrap">
        <button
          type="button"
          className="secondary"
          data-testid="cli-check"
          disabled={app.checkingLogin}
          onClick={() => app.runSafely(() => app.checkCli())}
        >
          <RefreshCw className={app.checkingLogin ? 'spin' : ''} />
          Проверить вход
        </button>
        <button
          type="button"
          className="link"
          onClick={() => window.desktop.visit('https://developers.openai.com/codex/cli/')}
        >
          Установка <ArrowUpRight />
        </button>
      </div>
    </section>
  );
}

export function ApiSettings() {
  const preferences = app.prefs,
    status = app.status;
  const [value, setKey] = useState('');
  const set = (update: Partial<Preferences>) => app.setPrefs(update);
  const connect = async (key: string) => {
    const secret = key.trim();
    await api('key', { key: secret });
    setKey('');
    app.status = await api('status');
    app.toast(
      secret
        ? 'Ключ добавлен до закрытия приложения. Доступ проверится при запуске.'
        : 'Ключ удалён из процесса',
    );
  };
  return (
    <section id="settings-api" tabIndex={-1} className="panel stack">
      <div className="split">
        <h2>OpenAI API</h2>
        <span className={`chip ${status?.cloud ? 'listening' : ''}`}>
          {status?.cloud ? 'Ключ добавлен' : 'Выключен'}
        </span>
      </div>
      <p>
        Для прямого подключения GPT-Live, расшифровки микрофона и Astra. Это отдельные платные
        функции. Для Codex Live ключ не нужен.
      </p>
      {status?.cloud ? (
        <button
          type="button"
          className="secondary"
          disabled={app.call.active}
          onClick={() => app.runSafely(() => connect(''))}
        >
          <X />
          Удалить ключ
        </button>
      ) : (
        <form
          className="keyline"
          onSubmit={(event) => {
            event.preventDefault();
            app.runSafely(() => connect(value));
          }}
        >
          <input
            type="password"
            aria-label="API-ключ"
            placeholder="sk-…"
            autoComplete="off"
            maxLength={500}
            value={value}
            onChange={(event) => setKey(event.target.value)}
          />
          <button type="submit" className="secondary" disabled={!value.trim() || app.call.active}>
            Добавить
          </button>
        </form>
      )}
      <small>
        Ключ хранится в памяти локального процесса до выхода. Без подтверждения запросов нет.
      </small>
      <div className="buttons wrap">
        <button
          type="button"
          className="link"
          onClick={() => window.desktop.visit('https://platform.openai.com/api-keys')}
        >
          Ключи API <ArrowUpRight />
        </button>
        <button
          type="button"
          className="link"
          onClick={() =>
            window.desktop.visit(
              'https://help.openai.com/en/articles/20001626-api-credits-benefit-for-eligible-chatgpt-subscriptions',
            )
          }
        >
          Кредиты Pro <ArrowUpRight />
        </button>
        <button
          type="button"
          className="link"
          onClick={() => window.desktop.visit('https://developers.openai.com/api/docs/pricing')}
        >
          Цены <ArrowUpRight />
        </button>
      </div>
      <div className="rule" />
      <h3>Только для прямого API</h3>
      <Toggle
        label="Привлекать Astra"
        disabled={app.call.active}
        blurb="Дополнительный разбор сложных вопросов. Расходует API-кредиты отдельно."
        on={preferences.expert}
        set={(enabled) => set({ expert: enabled, web: enabled ? preferences.web : false })}
      />
      <Toggle
        label="Разрешить веб-поиск Astra"
        disabled={!preferences.expert || app.call.active}
        blurb="Поисковые запросы могут содержать детали разговора. Возможна дополнительная оплата."
        on={preferences.web && preferences.expert}
        set={(enabled) => set({ web: enabled })}
      />
    </section>
  );
}
