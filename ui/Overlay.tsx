import {
  ArrowUpRight,
  AudioLines,
  ChevronsDownUp,
  ChevronsUpDown,
  MessagesSquare,
  Pause,
  Play,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { Channels } from './components/Audio';
import { Icon, Range, ToolButton } from './components/controls';
import { Lines } from './components/Transcript';
import { monitor } from './monitor';
import { active, clock, phase, type View } from './types';
export function Overlay() {
  const [view, setView] = useState<View>(),
    [showAppearance, setShowAppearance] = useState(false);
  useEffect(() => {
    const offLevels = window.desktop.onLevels?.(monitor.update);
    const unsubscribe = window.desktop.onState((snapshot) => {
      monitor.update(snapshot.meters);
      setView(snapshot);
    });
    window.desktop.command('refresh');
    return () => {
      unsubscribe();
      offLevels?.();
    };
  }, []);
  const send = window.desktop.command;
  const [openedReference, openReference] = useState<string>();
  const detail = Boolean(view?.reference && view.reference.key === openedReference);
  if (!view) return <div className="overlay">Dot Persona</div>;
  const { compact, overlayOpacity: opacity, overlayScale: scale, quietOverlay: quiet } = view.prefs;
  const listening = view.stage === 'listening',
    microphoneStatus = view.hasMic
      ? view.talking
        ? 'Вы говорите'
        : view.transcribing
          ? 'Микрофон · текст'
          : 'Микрофон · уровень'
      : 'Микрофон выключен';
  const windows = view.prefs.source === 'windows',
    last = view.lines.at(-1),
    lines = quiet ? (last?.who === 'assistant' ? [last] : []) : view.lines;
  const note =
    view.stage === 'paused'
      ? windows
        ? `Windows отключён${view.prefs.keys ? ' · Ctrl+F8 слушать' : ''}`
        : view.mode === 'check'
          ? 'Пауза'
          : 'Звук на паузе · сеанс открыт'
      : listening
        ? view.mode === 'check'
          ? 'Проверка каналов'
          : view.mode === 'codex'
            ? 'Codex Live'
            : 'OpenAI API'
        : view.name;
  return (
    <main
      className={`overlay${compact ? ' small' : ''}`}
      style={{ '--chat': `${scale}px` } as React.CSSProperties}
    >
      <header>
        <Icon size={24} />
        <b>Dot Persona</b>
        <span className={`pipstat ${view.stage}`}>
          <i />
          {phase[view.stage]}
        </span>
        <time>{clock(view.seconds)}</time>
        <ToolButton title="Открыть главное окно" onClick={() => send('main')}>
          <ArrowUpRight />
        </ToolButton>
        <ToolButton
          title="Компактный режим"
          pressed={compact}
          onClick={() => send('compact', !compact)}
        >
          {compact ? <ChevronsUpDown /> : <ChevronsDownUp />}
        </ToolButton>
        <ToolButton title="Скрыть окно" onClick={() => send('close')}>
          <X />
        </ToolButton>
      </header>
      <Channels windows={windows} compact />
      <div className="channelnote">
        <span className="ellip">{note}</span>
        {listening && view.reference ? (
          <button
            type="button"
            className="reading-button ellip"
            data-testid="overlay-reference"
            title={view.reference.title}
            aria-expanded={detail}
            onClick={() => openReference(detail ? undefined : view.reference?.key)}
          >
            {detail ? 'Свернуть' : view.reference.passages?.length ? 'Книга · ' : 'Справка · '}
            {!detail && view.reference.title}
          </button>
        ) : (
          listening && (
            <span className={`ellip ${view.context ? 'material' : view.talking ? 'speaking' : ''}`}>
              {view.context ||
                (windows ? (view.prefs.keys ? 'Ctrl+F7 пауза' : 'Звук Windows') : microphoneStatus)}
            </span>
          )
        )}
      </div>
      {listening && detail && view.reference && (
        <section className="reading-note" data-testid="overlay-reading">
          <b>{view.reference.title} · на ПК</b>
          {view.reference.fact && <p>{view.reference.fact}</p>}
          {view.reference.boundary && <p>{view.reference.boundary}</p>}
          {view.reference.passages?.map((passage) => (
            <p key={`${passage.volume}-${passage.page}`}>
              <b>
                Том {passage.volume} · с. {passage.page}
              </b>{' '}
              {passage.text}
            </p>
          ))}
        </section>
      )}
      {view.error && <div className="alert">{view.error}</div>}
      {showAppearance && (
        <div className="opts">
          <Range
            name="Видимость"
            min={0.45}
            max={1}
            value={opacity}
            step={0.01}
            fmt={`${Math.round(100 * opacity)}%`}
            onChange={(value) => send('alpha', value)}
          />
          <Range
            name="Текст"
            min={13}
            max={25}
            value={scale}
            step={1}
            fmt={`${scale} px`}
            onChange={(value) => send('scale', value)}
          />
        </div>
      )}
      {lines.length ? (
        <Lines lines={lines} mini thinking={view.thinking} />
      ) : (
        <div className="quiet">
          {listening
            ? view.mode === 'check'
              ? windows
                ? 'Включите звук в другом приложении'
                : 'Включите звук на вкладке'
              : quiet
                ? 'Жду новую подсказку'
                : 'Здесь появятся реплики и подсказки'
            : phase[view.stage]}
        </div>
      )}
      <footer>
        <ToolButton
          title="Прозрачность и размер текста"
          onClick={() => setShowAppearance(!showAppearance)}
          className={showAppearance ? 'tinted' : ''}
        >
          Аа
        </ToolButton>
        <ToolButton
          title={quiet ? 'Показать весь чат' : 'Только последняя подсказка'}
          pressed={quiet}
          className={quiet ? 'tinted' : ''}
          onClick={() => send('quiet', !quiet)}
        >
          <MessagesSquare />
        </ToolButton>
        <ToolButton
          title="Выключить или включить голос"
          pressed={view.prefs.mute}
          onClick={() => send('mute')}
        >
          {view.prefs.mute ? <VolumeX /> : <Volume2 />}
        </ToolButton>
        <ToolButton title="Приглушить на 3,8 секунды · F9" onClick={() => send('cut')}>
          <AudioLines />
        </ToolButton>
        <span className="grow" />
        {(['listening', 'paused'].includes(view.stage) ||
          (windows && view.stage === 'connecting')) && (
          <ToolButton
            title={
              view.stage === 'paused'
                ? 'Продолжить · Ctrl+F8'
                : 'Остановить прослушивание · Ctrl+F7'
            }
            onClick={() => send('pause')}
          >
            {view.stage === 'paused' ? <Play /> : <Pause />}
          </ToolButton>
        )}
        {active(view.stage) && (
          <button type="button" className="danger" title="Завершить" onClick={() => send('stop')}>
            <Square fill="currentColor" size={14} />
            Стоп
          </button>
        )}
      </footer>
    </main>
  );
}
