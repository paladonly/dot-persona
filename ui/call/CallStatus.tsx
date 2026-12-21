import { AudioLines } from 'lucide-react';
import { Wave } from '../components/Audio';
import { model as app } from '../state';

import { connect, selectMode } from './actions';
import { ConnectButton } from './ConnectButton';
import { OutputTest } from './OutputTest';
export function CallStatus() {
  return (
    <div className="idle">
      <div className="signal">
        <Wave />
      </div>
      {app.call.stage === 'pairing' ? (
        <>
          <h2>Выберите вкладку звонка</h2>
          <p>
            В браузере нажмите «Выбрать вкладку» и разрешите доступ к её звуку. Ссылка действует три
            минуты.
          </p>
          <button
            type="button"
            className="secondary"
            onClick={() => app.runSafely(() => app.call.copyPair())}
          >
            Новая ссылка для другого браузера
          </button>
        </>
      ) : app.call.stage === 'connecting' ? (
        <>
          <h2>
            {app.windows && !app.call.voice ? 'Подключаю звук Windows…' : 'Подключаю GPT-Live…'}
          </h2>
          <p>Дождитесь статуса «Слушаю» перед началом разговора.</p>
        </>
      ) : app.call.active ? (
        <>
          <h2>
            {app.call.stage === 'paused'
              ? 'Звук на паузе'
              : app.call.mode === 'check'
                ? 'Проверка звука'
                : 'Слушаю собеседника'}
          </h2>
          <p>
            {app.call.stage === 'paused'
              ? 'Нажмите «Продолжить», чтобы вернуться к разговору.'
              : app.call.mode === 'check'
                ? app.windows
                  ? 'Включите тестовую реплику в браузере. Должен двигаться индикатор Windows. Затем остановите её и проверьте наушники. Сигнал из Dot Persona не должен попадать в Windows.'
                  : 'Включите звук на вкладке и проверьте оба индикатора. В этом режиме речь не передаётся в OpenAI.'
                : 'Здесь появятся расшифровка и подсказки.'}
          </p>
          {app.windows && app.call.mode === 'check' && app.call.stage === 'listening' && (
            <OutputTest />
          )}
        </>
      ) : (
        <>
          <h2>
            {app.selectedMode === 'check'
              ? 'Проверка звука'
              : app.selectedMode === 'codex'
                ? 'Разговор с Codex'
                : 'Разговор с GPT-Live'}
          </h2>
          <p>
            {app.selectedMode !== 'check'
              ? app.windows
                ? 'Подключите звук Windows. Вопросы и подсказки появятся здесь и в оверлее.'
                : 'Выберите вкладку звонка. Подсказки прозвучат в наушниках и появятся в оверлее.'
              : app.windows
                ? 'Проверьте системный звук и наушники до звонка.'
                : 'Проверьте звук вкладки и микрофона до звонка. API и списаний нет.'}
          </p>
          <div className="launch">
            <ConnectButton />
            {app.selectedMode !== 'check' && (
              <button
                type="button"
                className="secondary"
                data-testid="check-audio"
                disabled={!app.profile.id || !app.status?.ready || app.call.pending}
                onClick={() => {
                  selectMode('check');
                  connect();
                }}
              >
                <AudioLines size={16} />
                Проверить звук
              </button>
            )}
          </div>
          <button
            type="button"
            className="link"
            onClick={() => {
              app.showProfiles = true;
              app.notify(false);
            }}
          >
            Сменить персону
          </button>
        </>
      )}
    </div>
  );
}
