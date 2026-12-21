import { ArrowRight, Headphones } from 'lucide-react';
import { CheckBox, Dialog, Range, Toggle } from '../components/controls';
import { BankSwitch } from '../library/Bank';
import { model as app } from '../state';

export function Consent() {
  const online = app.selectedMode !== 'check',
    viaCodex = app.selectedMode === 'codex',
    preferences = app.prefs,
    windows = app.windows;
  const close = () => {
    if (!app.call.pending) {
      app.connectDialog = false;
      app.notify(false);
    }
  };
  return (
    <Dialog
      title={
        viaCodex
          ? 'Codex Live через ChatGPT'
          : online
            ? 'GPT-Live через API'
            : 'Проверка аудиоканалов'
      }
      close={close}
    >
      <p>
        {windows
          ? 'Весь звук Windows, включая уведомления и другие приложения. Закройте лишнее. Dot Persona исключает свой звук и не открывает микрофон.'
          : 'В браузере выберите вкладку звонка и включите передачу её звука. Для подсказок используйте наушники.'}
      </p>
      <div className="notice">
        <Headphones />
        <span>
          {online
            ? 'В OpenAI передаются ' +
              (windows ? 'системный звук' : 'звук вкладки') +
              ', задание и стиль ответа. ' +
              (preferences.recall
                ? 'Также передаются роль, цель и выдержки резюме.'
                : 'Факты профиля отключены.')
            : 'Звук остаётся на компьютере. Только проверка уровня, без расшифровки и подсказок.'}
        </span>
      </div>
      {online && (
        <>
          <Toggle
            label="Память персоны"
            on={preferences.recall}
            set={(enabled) => app.setPrefs({ recall: enabled })}
            blurb="Подсказывать с учётом опыта. При смене условий решать задачу заново."
          />
          <BankSwitch />
          {!windows &&
            (app.status?.cloud ? (
              <Toggle
                label="Мои реплики в чате · API"
                on={app.call.transcribe}
                set={(enabled) => {
                  app.call.transcribe = enabled;
                  app.call.microphoneConsent = false;
                  app.call.usageConsent = false;
                  app.notify(false);
                }}
                blurb={
                  app.call.transcribe
                    ? 'Микрофон передаётся в OpenAI Transcribe. ' +
                      (preferences.recall
                        ? 'Ваши реплики служат контекстом для голоса.'
                        : 'Текст виден только в чате.')
                    : 'Микрофон используется только для индикатора и не влияет на громкость подсказки.'
                }
              />
            ) : (
              <p className="smalltext">
                Микрофон по желанию показывает уровень вашей речи. Громкость подсказки остаётся
                прежней.
              </p>
            ))}
          <Range
            name="Завершить через"
            value={preferences.minutes}
            min={1}
            max={60}
            step={1}
            onChange={(value) => app.setPrefs({ minutes: value })}
            fmt={`${preferences.minutes} мин`}
          />
          {viaCodex ? (
            <>
              <CheckBox
                on={app.call.usageConsent}
                set={(enabled) => {
                  app.call.usageConsent = enabled;
                  app.notify(false);
                }}
              >
                Использовать лимиты моего аккаунта ChatGPT в Codex без API-ключа.{' '}
                {windows
                  ? 'При возобновлении прослушивания откроется новый голосовой сеанс.'
                  : 'Во время паузы сеанс остаётся открытым.'}
              </CheckBox>
              {app.call.transcribe && (
                <CheckBox
                  on={app.call.microphoneConsent}
                  set={(enabled) => {
                    app.call.microphoneConsent = enabled;
                    app.notify(false);
                  }}
                >
                  Разрешаю отдельно оплачиваемую расшифровку микрофона через API.
                </CheckBox>
              )}
            </>
          ) : (
            <>
              <p className="smalltext">
                Аудио, расшифровка и дополнительные запросы могут оплачиваться отдельно.{' '}
                {preferences.expert &&
                  `Включена помощь Astra. ${preferences.web ? 'Разрешён веб-поиск.' : ''}`}{' '}
                <button
                  type="button"
                  className="link"
                  onClick={() =>
                    window.desktop.visit('https://developers.openai.com/api/docs/pricing')
                  }
                >
                  Сверить тариф
                </button>
              </p>
              <CheckBox
                on={app.call.usageConsent}
                set={(enabled) => {
                  app.call.usageConsent = enabled;
                  app.notify(false);
                }}
              >
                Разрешаю расход API-кредитов на этот сеанс
                {app.call.transcribe ? ' и расшифровку микрофона' : ''}
                {preferences.expert ? ' и дополнительные запросы Astra' : ''}. Лимит времени не
                ограничивает сумму списания.
              </CheckBox>
            </>
          )}
        </>
      )}
      <CheckBox
        on={app.call.captureConsent}
        set={(enabled) => {
          app.call.captureConsent = enabled;
          app.notify(false);
        }}
      >
        Участники заранее согласовали захват речи и{' '}
        {online ? 'обработку в OpenAI' : 'локальную обработку'}.
      </CheckBox>
      <div className="buttons end">
        <button type="button" className="secondary" onClick={close}>
          Отмена
        </button>
        <button
          type="button"
          data-testid="start-capture"
          disabled={!app.call.canStart(app.selectedMode)}
          className="primary"
          onClick={() => app.runSafely(() => app.call.begin(app.selectedMode))}
        >
          {online && app.bookPending
            ? 'Книга загружается…'
            : windows
              ? 'Включить звук Windows'
              : 'Выбрать вкладку'}{' '}
          <ArrowRight />
        </button>
      </div>
    </Dialog>
  );
}
