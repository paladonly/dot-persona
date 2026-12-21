import {
  AudioWaveform,
  ChevronRight,
  Laptop,
  Layers3,
  PanelTop,
  Pause,
  Play,
  Radio,
  Square,
} from 'lucide-react';
import { Channels } from '../components/Audio';
import { Range, Segments, Toggle } from '../components/controls';
import { BankSwitch } from '../library/Bank';
import { model as app, go } from '../state';
import { clock, type Mode, modes } from '../types';
import { selectMode } from './actions';
import { ConnectButton } from './ConnectButton';
export function CallSettings() {
  const preferences = app.prefs,
    mode = app.call.active ? app.call.mode : app.selectedMode,
    live = mode === 'live',
    viaCodex = mode === 'codex',
    ready = app.status?.codex?.state === 'ready';
  return (
    <aside className="rail">
      {!app.call.active ? (
        <section className="panel">
          <h3>
            <Radio />
            Режим разговора
          </h3>
          <Segments<Mode>
            label="Режим разговора"
            className="providers"
            value={mode}
            onChange={selectMode}
            options={[
              { value: 'codex', label: 'Codex', testId: 'codex' },
              { value: 'live', label: 'API', testId: 'online' },
              { value: 'check', label: 'Проверка', testId: 'check' },
            ]}
          />
          {window.desktop.systemAudio && (
            <fieldset className="capture-choice">
              <legend>Источник звука</legend>
              <Segments<'windows' | 'tab'>
                label="Источник звука"
                value={preferences.source}
                onChange={(source) => app.setPrefs({ source })}
                options={[
                  { value: 'windows', label: 'Windows', icon: Laptop, testId: 'source-windows' },
                  { value: 'tab', label: 'Вкладка', icon: PanelTop, testId: 'source-tab' },
                ]}
              />
            </fieldset>
          )}
          <p>
            {viaCodex
              ? ready
                ? 'Голос и текст через ChatGPT. Используются лимиты Codex.'
                : 'Для голоса войдите в Codex через ChatGPT.'
              : live
                ? 'Голос и текст через OpenAI API. Требуются кредиты.'
                : 'Только уровни звука. Без распознавания, ответов и списаний.'}
          </p>
          {app.call.lines.length > 0 && <ConnectButton />}
        </section>
      ) : (
        <section className="panel">
          <div className="split">
            <h3>{modes[app.call.mode]}</h3>
            <time>{clock(app.call.seconds)}</time>
          </div>
          {viaCodex && (
            <small>
              Голос · {preferences.codexVoice === 'auto' ? 'авто' : preferences.codexVoice}
              {app.call.advisor && ` / разбор · ${app.call.advisor}`}
            </small>
          )}
          <p>
            {app.windows
              ? app.call.stage === 'paused'
                ? 'Звук Windows отключён. Новых ответов не будет.'
                : app.call.mode === 'check'
                  ? 'Windows · без API'
                  : 'Windows · лимит ' +
                    preferences.minutes +
                    ' мин. Пауза закроет голосовой сеанс.'
              : viaCodex
                ? `ChatGPT · лимит ${preferences.minutes} мин. Пауза сохраняет соединение.`
                : live
                  ? 'GPT-Live · лимит ' +
                    preferences.minutes +
                    ' мин. Пауза звука не останавливает оплату.'
                  : 'Проверка каналов · без API'}
          </p>
          {preferences.keys && (
            <div className="listen-keys">
              <span>
                <kbd>Ctrl+F7</kbd> Пауза
              </span>
              <span>
                <kbd>Ctrl+F8</kbd> Слушать
              </span>
            </div>
          )}
          {app.call.hotkeys.length > 0 && (
            <small role="alert">Клавиши заняты · {app.call.hotkeys.join(', ')}</small>
          )}
          <div className="buttons">
            {(app.windows || !['pairing', 'connecting'].includes(app.call.stage)) && (
              <button
                type="button"
                data-testid="pause"
                className="secondary grow"
                onClick={() => app.call.pause()}
              >
                {app.call.stage === 'paused' ? <Play /> : <Pause />}
                {app.call.stage === 'paused' ? 'Продолжить' : 'Пауза'}
              </button>
            )}
            <button
              type="button"
              data-testid="stop"
              className="danger grow"
              onClick={() => app.call.finish()}
            >
              <Square size={13} fill="currentColor" />
              Завершить
            </button>
          </div>
        </section>
      )}
      <section className="panel">
        <div className="split">
          <h3>
            <AudioWaveform />
            Аудиоканалы
          </h3>
          <button type="button" className="link" onClick={() => go('settings')}>
            Настроить
          </button>
        </div>
        <Channels
          windows={app.windows}
          source={app.windows ? 'Все приложения' : 'Звук вкладки'}
          mic={
            !app.call.active
              ? 'Микрофон'
              : app.call.hasMic
                ? app.call.microphoneName || 'Микрофон'
                : 'Отключён'
          }
          output={
            preferences.mute
              ? 'Без звука'
              : app.devices.find((device) => device.deviceId === preferences.device)?.label ||
                'Вывод Windows'
          }
        />
        <div className="rule" />
        <Range
          name="Громкость подсказок"
          min={0}
          max={1}
          value={preferences.volume}
          step={0.01}
          fmt={`${Math.round(100 * preferences.volume)}%`}
          onChange={(value) => app.setPrefs({ volume: value, mute: false })}
        />
      </section>
      <section className="panel memory">
        <button type="button" className="split" onClick={() => go('prep')}>
          <h3>
            <Layers3 />
            Память персоны
          </h3>
          <ChevronRight size={17} />
        </button>
        <label className="field">
          Как отвечать
          <select
            aria-label="Глубина ответа"
            data-testid="depth"
            value={preferences.answerDepth}
            disabled={app.call.active}
            onChange={(event) =>
              app.setPrefs({ answerDepth: event.target.value as typeof preferences.answerDepth })
            }
          >
            <option value="brief">Кратко · суть и причина</option>
            <option value="interview">Собеседование · на примере</option>
            <option value="deep">Подробно · как устроено</option>
          </select>
        </label>
        <p>
          {app.prep?.done
            ? `Подготовлено тем · ${app.prep.topics.length}`
            : 'Персона сможет отвечать и без подготовки.'}
        </p>
        <BankSwitch short />
        <Toggle
          label="Учитывать опыт"
          disabled={app.call.active}
          on={preferences.recall}
          set={(enabled) => app.setPrefs({ recall: enabled })}
        />
      </section>
    </aside>
  );
}
