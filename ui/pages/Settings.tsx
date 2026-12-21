import { AudioLines, Cable, Keyboard, PanelsTopLeft } from 'lucide-react';
import { Range, Toggle } from '../components/controls';
import { Header } from '../components/Page';
import { BankPanel } from '../library/Bank';
import { model as app } from '../state';
import type { Preferences } from '../types';
import { Appearance } from './Appearance';
import { ApiSettings, CodexSettings, Components } from './Connections';
import { SpeechSettings } from './SpeechSettings';

const shortcuts = [
  ['sound', AudioLines, 'Звук'],
  ['appearance', PanelsTopLeft, 'Оформление'],
  ['keyboard', Keyboard, 'Клавиши'],
  ['api', Cable, 'API'],
] as const;

function jump(section: string) {
  const panel = document.getElementById(`settings-${section}`);
  panel?.focus({ preventScroll: true });
  panel?.scrollIntoView({
    block: 'start',
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  });
}

function SoundSettings() {
  const preferences = app.prefs;
  const set = (update: Partial<Preferences>) => app.setPrefs(update);
  return (
    <section id="settings-sound" tabIndex={-1} className="panel stack">
      <h2>Звук GPT-Live</h2>
      <Toggle
        label="Озвучивать подсказки"
        on={!preferences.mute}
        set={(enabled) => set({ mute: !enabled })}
      />
      <Range
        name="Громкость"
        min={0}
        max={1}
        value={preferences.volume}
        step={0.01}
        fmt={`${Math.round(100 * preferences.volume)}%`}
        onChange={(value) => set({ volume: value })}
      />
      <label className="field">
        Устройство для подсказок
        <select
          disabled={app.call.active}
          value={preferences.device}
          onChange={(event) => set({ device: event.target.value })}
        >
          <option value="">Вывод по умолчанию в Windows</option>
          {app.devices
            .filter((device) => device.deviceId !== 'default')
            .map((device, index) => (
              <option value={device.deviceId} key={device.deviceId}>
                {device.label || `Выход ${index + 1}`}
              </option>
            ))}
        </select>
      </label>
      <small>
        Когда вы говорите, подсказку по-прежнему слышно. В режиме Windows приложение не использует
        микрофон.
      </small>
    </section>
  );
}

function Hotkeys() {
  const preferences = app.prefs;
  const set = (update: Partial<Preferences>) => app.setPrefs(update);
  return (
    <section id="settings-keyboard" tabIndex={-1} className="panel stack">
      <Toggle
        label="Горячие клавиши"
        disabled={app.call.active}
        on={preferences.keys}
        set={(enabled) => set({ keys: enabled })}
        blurb="Действуют во время разговора во всех окнах."
      />
      {app.call.active && app.call.hotkeys.length > 0 && (
        <div className="alert">Заняты клавиши {app.call.hotkeys.join(', ')}</div>
      )}
      <div className="specs">
        {[
          ['Остановить прослушивание', 'Ctrl + F7'],
          ['Возобновить прослушивание', 'Ctrl + F8'],
          ['Приглушить на 3,8 с', 'F9'],
          ['Выключить или включить голос', 'Ctrl + F9'],
        ].map(([label, combo]) => (
          <div key={combo}>
            <span>{label}</span>
            <kbd>{combo}</kbd>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Settings() {
  return (
    <div className="page">
      <Header title="Настройки" sub="Звук, оформление и подключение">
        <nav className="settings-shortcuts" aria-label="Разделы настроек">
          {shortcuts.map(([section, Icon, title]) => (
            <button
              type="button"
              key={section}
              onClick={() => jump(section)}
              aria-controls={`settings-${section}`}
            >
              <Icon />
              {title}
            </button>
          ))}
        </nav>
      </Header>
      <div className="scroll">
        <div className="twocol">
          <div className="stack">
            <SoundSettings />
            <SpeechSettings />
            <Appearance />
            <BankPanel />
            <Components />
          </div>
          <div className="stack">
            <CodexSettings />
            <ApiSettings />
            <Hotkeys />
          </div>
        </div>
      </div>
    </div>
  );
}
