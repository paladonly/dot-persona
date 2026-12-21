import {
  BookOpen,
  LoaderCircle,
  PictureInPicture2,
  ShieldCheck,
  WandSparkles,
  X,
} from 'lucide-react';
import { Lines } from '../components/Transcript';
import { BankAnswer } from '../library/Bank';
import { BookBar } from '../library/Book';
import { model as app } from '../state';
import { phase } from '../types';

import { CallSettings } from './CallSettings';
import { CallStatus } from './CallStatus';
import { TranscriptActions } from './TranscriptActions';
export function Call() {
  return (
    <div className="page call">
      <div className="pagehead">
        <div>
          <h1>Разговор</h1>
          <p className="ellip">
            {app.profile.role || app.profile.name || 'Настройте персону для начала работы'}
          </p>
        </div>
        <button
          type="button"
          data-testid="overlay"
          className={app.overlay ? 'secondary soft' : 'secondary'}
          onClick={() => app.runSafely(() => app.toggleOverlay())}
        >
          <PictureInPicture2 />
          {app.overlay ? 'Скрыть оверлей' : 'Показать оверлей'}
        </button>
      </div>
      <div className="callgrid">
        <section className="chat panel">
          <div className="chathead">
            <span className={`chip ${app.status?.ready ? app.call.stage : 'connecting'}`}>
              <i className="dot" />
              {app.status?.ready ? phase[app.call.stage] : 'Загрузка…'}
            </span>
            <span className="grow" />
            <ShieldCheck size={16} />
            <span className="ellip privacy">
              {app.call.context ||
                (app.call.stage === 'paused'
                  ? 'Звук приостановлен'
                  : app.call.stage === 'listening' && app.call.mode !== 'check'
                    ? 'Аудио идёт в OpenAI'
                    : 'Без записи аудио на ПК')}
            </span>
          </div>
          {app.call.warning && (
            <div className="alert">
              {app.call.warning}
              <button
                type="button"
                className="tiny"
                title="Закрыть"
                onClick={() => {
                  app.call.warning = '';
                  app.notify(false);
                }}
              >
                <X size={15} />
              </button>
            </div>
          )}
          {app.call.lines.length ? (
            <Lines lines={app.call.lines} thinking={app.call.thinking} />
          ) : (
            <CallStatus />
          )}
          {!app.call.active && <BookBar />}
          {(app.call.analysis.pending || app.call.analysis.text) && (
            <details className="manual">
              <summary>
                {app.call.analysis.pending ? <LoaderCircle className="spin" /> : <WandSparkles />}
                Astra · {app.call.analysis.pending ? 'проверяю вопрос' : 'последний разбор'}
              </summary>
              <article>
                {app.call.analysis.text}
                <p>
                  {app.call.analysis.sources.map((source) => (
                    <button
                      type="button"
                      className="inlineLink"
                      key={source.url}
                      title={source.url}
                      onClick={() => app.runSafely(() => window.desktop.visit(source.url))}
                    >
                      {source.title}
                    </button>
                  ))}
                </p>
              </article>
            </details>
          )}
          <BankAnswer />
          {app.call.manual.length > 0 && (
            <details className="manual">
              <summary>
                <BookOpen />
                Источники по вопросу · {app.call.manual.length}
              </summary>
              <div>
                {app.call.manual.map((doc) => (
                  <article key={doc.title}>
                    <b>{doc.title}</b>
                    {doc.url ? (
                      <div>
                        <button
                          type="button"
                          className="link"
                          onClick={() => {
                            if (doc.url) window.desktop.visit(doc.url);
                          }}
                        >
                          {doc.summary}
                        </button>
                      </div>
                    ) : (
                      <p>{doc.summary}</p>
                    )}
                    {doc.syntax && <code>{doc.syntax}</code>}
                  </article>
                ))}
              </div>
            </details>
          )}
          {app.call.lines.length > 0 && <TranscriptActions />}
        </section>
        <CallSettings />
      </div>
    </div>
  );
}
