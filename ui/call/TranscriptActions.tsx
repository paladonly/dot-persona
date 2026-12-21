import { AudioLines, Bookmark, Check, Volume2, VolumeX } from 'lucide-react';
import { ToolButton } from '../components/controls';
import { model as app } from '../state';

export function TranscriptActions() {
  return (
    <div className="toolbar">
      {app.call.stage === 'ended' && (
        <button
          type="button"
          data-testid="save-meeting"
          className="action"
          disabled={app.call.historySaved || app.saving}
          onClick={() => app.runSafely(() => app.storeHistory())}
        >
          {app.call.historySaved ? <Check /> : <Bookmark />}
          {app.call.historySaved ? 'Сохранено' : 'Сохранить текст'}
        </button>
      )}
      <span className="grow" />
      <ToolButton
        className="square"
        title="Прервать подсказку · F9"
        onClick={() => app.handleAction('cut')}
      >
        <AudioLines />
      </ToolButton>
      <ToolButton
        className="square"
        title={app.prefs.mute ? 'Включить голос' : 'Выключить голос'}
        onClick={() => app.handleAction('mute')}
      >
        {app.prefs.mute ? <VolumeX /> : <Volume2 />}
      </ToolButton>
    </div>
  );
}
