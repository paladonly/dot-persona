import { model as app } from '../state';
import { defaults, type Preferences } from '../types';

export function SpeechSettings() {
  const preferences = app.prefs;
  const set = (update: Partial<Preferences>) => app.setPrefs(update);
  return (
    <section className="panel stack" data-testid="speech-settings">
      <div className="split">
        <h2>Речь подсказок</h2>
        <button
          type="button"
          className="link"
          data-testid="speech-reset"
          disabled={app.call.active}
          onClick={() =>
            set({
              pace: defaults.pace,
              sentencePause: defaults.sentencePause,
              fillers: defaults.fillers,
              eagerness: defaults.eagerness,
            })
          }
        >
          Сбросить
        </button>
      </div>
      <label className="field">
        Скорость речи
        <select
          data-testid="pace"
          value={preferences.pace}
          disabled={app.call.active}
          onChange={(event) => set({ pace: event.target.value as Preferences['pace'] })}
        >
          <option value="slow">Спокойно · 0,83×</option>
          <option value="natural">Обычный темп</option>
          <option value="fast">Быстро и разборчиво</option>
        </select>
      </label>
      <label className="field">
        Паузы между предложениями
        <select
          data-testid="sentence-pause"
          value={preferences.sentencePause}
          disabled={app.call.active}
          onChange={(event) =>
            set({ sentencePause: event.target.value as Preferences['sentencePause'] })
          }
        >
          <option value="short">Короткие</option>
          <option value="medium">Заметные · около полсекунды</option>
          <option value="long">Длиннее · на вдох</option>
        </select>
      </label>
      <label className="field">
        Слова-паразиты
        <select
          data-testid="fillers"
          value={preferences.fillers}
          disabled={app.call.active}
          onChange={(event) => set({ fillers: event.target.value as Preferences['fillers'] })}
        >
          <option value="off">Без вставок</option>
          <option value="light">Изредка</option>
          <option value="casual">Разговорно · «ну», «вот», «то есть»</option>
        </select>
      </label>
      <div className="speech-sample">
        <b>Пример интонации</b>
        <p>
          {preferences.fillers === 'casual'
            ? 'Ну вот, у нас две заявки. А клиент-то нажал один раз. То есть я бы сначала посмотрел, откуда взялась вторая.'
            : preferences.fillers === 'light'
              ? 'У нас две заявки, а клиент нажал один раз. Ну, я бы посмотрел, откуда взялась вторая.'
              : 'У нас две заявки. Клиент нажал один раз. Я бы проверил, откуда взялась вторая.'}
        </p>
      </div>
      <label className="field">
        Начало ответа
        <select
          data-testid="eagerness"
          value={preferences.eagerness}
          disabled={app.call.active}
          onChange={(event) => set({ eagerness: event.target.value })}
        >
          <option value="high">Раньше · возможны перебивания</option>
          <option value="medium">Сбалансированно</option>
          <option value="low">Дожидаться длинных пауз</option>
        </select>
      </label>
      <small>
        Настройте речь до разговора. «Начало ответа» меняет время ожидания после вопроса. В длинных
        ответах голос плавно возвращается к обычному темпу, текст может опережать звук.
      </small>
    </section>
  );
}
