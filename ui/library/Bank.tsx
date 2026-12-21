import { ArrowUpRight, BookOpen } from 'lucide-react';
import { Toggle } from '../components/controls';
import { model as app } from '../state';
import { packNames } from '../types';
import { Books } from './Book';
import { Entry, LocalSearch, visit } from './Search';
export function BankSwitch({ short = false }: { short?: boolean }) {
  const bank = app.status?.bank;
  return (
    <>
      {bank?.state === 'error' && <small>Банк вопросов не загружен.</small>}
      {app.bankAvailable && bank?.pack && (
        <Toggle
          label={`Банк вопросов · ${packNames[bank.pack]}`}
          disabled={app.call.active}
          on={app.prefs.rag}
          set={(enabled) => app.setPrefs({ rag: enabled })}
          blurb={
            short
              ? `${bank.questions} вопросов · ${bank.cards} заметок`
              : 'Поиск на ПК. При совпадении короткий факт и его ограничения могут передаваться в OpenAI отдельно от резюме.'
          }
        />
      )}
      {app.pack === '1c' && app.status?.book && app.status.book.state !== 'empty' && (
        <Toggle
          label="Книга 1С"
          disabled={app.call.active}
          on={app.prefs.book}
          set={(enabled) => app.setPrefs({ book: enabled })}
          blurb={
            app.status.book.state === 'loading'
              ? 'Идёт подготовка. Отключите, чтобы начать без книги.'
              : short
                ? `${app.status.book.indexed} стр. на этом ПК`
                : 'В OpenAI могут передаваться до двух подходящих фрагментов за один поиск. Резюме и полный текст книги в этот поиск не входят.'
          }
        />
      )}
    </>
  );
}

export function BankAnswer() {
  const retrieval = app.call.bankNote;
  if (!retrieval) return null;
  return (
    <details className="manual" data-testid="bank-note">
      <summary>
        <BookOpen />
        {retrieval.note.passages ? 'Книга 1С' : 'Банк'} ·{' '}
        {retrieval.sent ? 'отправлено' : 'только на ПК'} · поиск {retrieval.ms} мс
      </summary>
      <Entry note={retrieval.note} />
      <small>
        Время только на локальный поиск. Отправка не подтверждает, что модель использовала материал.
      </small>
    </details>
  );
}

export function BankPanel() {
  const bank = app.status?.bank;
  if (!bank || bank.state === 'loading') return null;
  return (
    <>
      <Books />
      <section className="panel stack" data-testid="bank-panel">
        <div className="split">
          <h2>Банк вопросов</h2>
          <span className={`chip ${app.bankEnabled ? 'listening' : ''}`}>
            {bank.pack ? packNames[bank.pack] : 'RAG'}
          </span>
        </div>
        {bank.state === 'ready' ? (
          <>
            <p>
              {bank.questions} вопросов · {bank.cards} заметок. Локальный поиск выполняется
              параллельно с ответом. При слабом совпадении подсказка формируется без справки.
            </p>
            {app.bankAvailable ? (
              <BankSwitch />
            ) : (
              <small>
                Для звонка выберите профиль {bank.pack && packNames[bank.pack]}. Сейчас работает
                только проверка поиска.
              </small>
            )}
            <LocalSearch />
            {bank.source && (
              <button
                type="button"
                className="link"
                onClick={() => {
                  if (bank.source) visit(bank.source);
                }}
              >
                Источник · {bank.revision} <ArrowUpRight />
              </button>
            )}
          </>
        ) : (
          <p>
            {bank.state === 'error'
              ? 'Файл банка не прошёл проверку.'
              : 'Это ветка поискового движка без загруженного банка.'}{' '}
            Разговор доступен без поиска.
          </p>
        )}
      </section>
    </>
  );
}
