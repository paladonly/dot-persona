import {
  ArrowUpRight,
  BookOpen,
  Download,
  FileText,
  KeyRound,
  Layers3,
  RefreshCw,
  Square,
} from 'lucide-react';
import { useState } from 'react';
import { CheckBox } from '../components/controls';
import { Empty, Header } from '../components/Page';
import { api } from '../protocol/http';
import { model as app, go } from '../state';
import { date, packNames } from '../types';

function fragments(parts: string[]) {
  let offset = 0;
  return parts.map((text) => {
    const start = offset;
    offset += text.length + 1;
    return { text, start };
  });
}

function Inline({ value }: { value: string }) {
  const parts = value.split(/(\*\*[^*]+\*\*|https:\/\/[^\s<>()[\]]+)/g);
  return (
    <>
      {fragments(parts).map(({ text: word, start }) =>
        word.startsWith('**') ? (
          <strong key={start}>{word.slice(2, -2)}</strong>
        ) : word.startsWith('https://') ? (
          <button
            type="button"
            className="inlineLink"
            key={start}
            title={word}
            onClick={() =>
              app.runSafely(async () => {
                await window.desktop.visit(word);
              })
            }
          >
            {word}
            <ArrowUpRight size={13} />
          </button>
        ) : (
          word
        ),
      )}
    </>
  );
}
function Markdown({ body }: { body: string }) {
  return (
    <div className="markdown">
      {fragments(body.split(/\n/)).map(({ text, start }) => {
        const line = text.trim();
        if (!line) return null;
        if (line.startsWith('#'))
          return (
            <h3 key={start}>
              <Inline value={line.replace(/^#+ ?/, '')} />
            </h3>
          );
        return (
          <p key={start}>
            <Inline value={line.replace(/^- /, '• ')} />
          </p>
        );
      })}
    </div>
  );
}
export function PrepPage() {
  const [depth, setDepth] = useState('brief'),
    [mode, source] = useState('offline'),
    [confirmed, allow] = useState(false);
  const astra = mode === 'astra',
    viaCodex = mode === 'codex';
  const task = app.status?.job,
    running = !!task && task.percent > 0 && task.percent < 100,
    job = task?.id === app.profile.id ? task : null;
  const data = app.prep;
  const unavailable = !app.profile.id || app.dirty;
  const exportAll = () =>
    app.runSafely(async () => {
      if (
        !data ||
        !confirm(
          'Экспортировать незашифрованные файлы Markdown? В выбранной папке могут оказаться персональные данные.',
        )
      )
        return;
      const directory = await window.desktop.exportDocs(data.docs);
      if (directory) app.toast('Готово. Материалы открыты в Проводнике.');
    });
  return (
    <div className="page">
      <Header title="Подготовка" sub={app.profile.name || 'Нет профиля'}>
        {data && (
          <button type="button" className="secondary" onClick={exportAll}>
            <Download />
            Экспорт .md
          </button>
        )}
      </Header>
      <div className="scroll">
        <section className="panel stack">
          <div className="split">
            <div>
              <h2>Профессиональная память</h2>
              <p>Персона выделит факты, найдёт материалы и проверит решения при смене условий.</p>
            </div>
            <span className="chip">{packNames[app.pack]}</span>
          </div>
          <div className="preprow">
            <label className="field">
              Подготовка
              <select
                aria-label="Источник подготовки"
                disabled={running}
                value={mode}
                onChange={(event) => {
                  source(event.target.value);
                  allow(false);
                }}
              >
                <option value="offline">Индекс профиля · локально</option>
                <option value="codex">Codex · ChatGPT</option>
                {app.pack !== 'open' && (
                  <option value="public">Открытые источники · бесплатно</option>
                )}
                <option value="astra">Astra{app.research ? ' и веб-поиск' : ''} · API</option>
              </select>
            </label>
            <label className="field">
              Глубина
              <select
                disabled={running}
                aria-label="Глубина"
                value={depth}
                onChange={(event) => {
                  setDepth(event.target.value);
                  allow(false);
                }}
              >
                <option value="brief">Краткая · до 4 тем</option>
                <option value="standard">Обычная · до 8 тем</option>
                <option value="deep">Подробная · до 14 тем</option>
              </select>
            </label>
            {running ? (
              <button
                type="button"
                className="danger"
                onClick={() => app.runSafely(() => api('cancelPrep'))}
              >
                <Square />
                Остановить
              </button>
            ) : unavailable ? (
              <button type="button" className="secondary" onClick={() => go('persona')}>
                К профилю
              </button>
            ) : viaCodex && app.status?.codex?.state !== 'ready' ? (
              <button type="button" className="secondary" onClick={() => go('settings')}>
                Настроить Codex
              </button>
            ) : astra && !app.status?.cloud ? (
              <button type="button" className="secondary" onClick={() => go('settings')}>
                <KeyRound />
                Настроить API
              </button>
            ) : (
              <button
                type="button"
                className="primary"
                data-testid="prepare"
                disabled={!app.status?.ready || ((astra || viaCodex) && !confirmed)}
                onClick={() =>
                  app.runSafely(async () => {
                    await app.prepare(depth, mode, confirmed);
                    allow(false);
                  })
                }
              >
                {data ? <RefreshCw /> : <Layers3 />}
                {data ? 'Повторить' : 'Подготовить'}
              </button>
            )}
          </div>
          {unavailable ? (
            <div className="alert">Сначала сохраните профиль.</div>
          ) : viaCodex ? (
            <CheckBox on={confirmed} set={allow}>
              Передать профиль и выдержки документов в Codex для интервью и критики. Разрешаю
              использовать лимиты ChatGPT.{' '}
              {app.research
                ? `Для отдельного веб-поиска используется общая тема «${app.research}».`
                : 'Без поиска. Для него укажите общую тему в профиле.'}{' '}
              Работа займёт несколько минут. Готовые части сохранятся при остановке.
            </CheckBox>
          ) : astra ? (
            <CheckBox on={confirmed} set={allow}>
              Передать профиль и выдержки документов в OpenAI. Разрешаю расход API-кредитов. Число
              запросов —{' '}
              {(depth === 'deep' ? 4 : depth === 'standard' ? 3 : 2) + (app.research ? 1 : 0)}.{' '}
              {app.research
                ? `Включён веб-поиск по теме «${app.research}».`
                : 'Без веб-поиска. Тему можно указать в профиле.'}{' '}
              Стоимость зависит от объёма.
            </CheckBox>
          ) : (
            <div className="smalltext">
              Индекс профиля и ссылки без генерации. Для интервью и критики выберите Codex или
              Astra.
            </div>
          )}
          {mode === 'public' && (
            <div className="notice">
              Будут загружены страницы{' '}
              {app.pack === 'python' ? 'Python, FastAPI или Django' : '1С или Microsoft'} по
              встроенным адресам. Резюме и текст встречи сайтам не передаются.
            </div>
          )}
          {running && task && (
            <div>
              <div className="split">
                <span>{job ? job.stage : 'Подготовка другого профиля'}</span>
                <b>{task.percent}%</b>
              </div>
              <progress value={task.percent} max={100} />
            </div>
          )}
          {job?.error && <div className="alert">{job.stage}</div>}
        </section>
        {data ? (
          <section className="panel papers">
            <div className="paperlist">
              <h3>{data.done ? 'Материалы' : 'Промежуточный результат'}</h3>
              <small>
                {date(data.updated)} ·{' '}
                {data.mode === 'codex'
                  ? 'Codex'
                  : data.mode === 'astra'
                    ? 'Astra'
                    : data.mode === 'public'
                      ? 'Открытые источники'
                      : 'Локально'}
              </small>
              {Object.keys(data.docs).map((name) => (
                <button
                  type="button"
                  key={name}
                  className={app.selectedDocument === name ? 'chosen' : ''}
                  onClick={() => {
                    app.selectedDocument = name;
                    app.notify(false);
                  }}
                >
                  <FileText />
                  {name.replace(/^\d+(?:\.\d+)? · /, '').replace(/\.md$/, '')}
                </button>
              ))}
              <small>При разговоре готовые ответы из репетиции в GPT-Live не передаются.</small>
            </div>
            <div key={app.selectedDocument} className="paper">
              <Markdown body={data.docs[app.selectedDocument] || ''} />
            </div>
          </section>
        ) : (
          <section className="panel">
            <Empty title="Здесь появятся материалы" icon={BookOpen}>
              Карта проектов, источники, технические заметки и пробное интервью. Подготовка
              необязательна для разговора.
            </Empty>
          </section>
        )}
      </div>
    </div>
  );
}
