import { ArrowUpRight, Search } from 'lucide-react';
import { useState } from 'react';
import { api } from '../protocol/http';
import { model as app } from '../state';
import type { BankNote } from '../types';
export function visit(url: string) {
  app.runSafely(() => window.desktop.visit(url));
}
export function Entry({ note }: { note: BankNote }) {
  return (
    <article className="bank-entry">
      <strong>{note.title}</strong>
      {note.fact && <p>{note.fact}</p>}
      {note.boundary && (
        <p>
          <b>{note.key === 'register-pair' ? 'Вторая сторона' : 'Границы применения'}</b> ·{' '}
          {note.boundary}
        </p>
      )}
      {note.passages?.map((passage) => (
        <div className="passage" key={`${passage.volume}-${passage.page}`}>
          <b>
            Том {passage.volume} · с. {passage.page}
          </b>
          <p>{passage.text}</p>
        </div>
      ))}
      {note.url && (
        <div className="buttons wrap">
          <button type="button" className="link" onClick={() => visit(note.url)}>
            Документация <ArrowUpRight />
          </button>
          {note.question && (
            <button type="button" className="link" onClick={() => visit(note.question)}>
              Вопрос на GitHub <ArrowUpRight />
            </button>
          )}
        </div>
      )}
    </article>
  );
}

const example = 'Чем отличаются регистры накопления от регистров расчёта?';
export function LocalSearch({ bookOnly = false }: { bookOnly?: boolean }) {
  const [query, change] = useState(bookOnly ? example : ''),
    [pending, wait] = useState(false);
  const [result, setResult] = useState<{ scope: string; hit: BankNote | null; ms: number }>();
  const book = bookOnly || app.bookEnabled;
  const rag = !bookOnly && (app.prefs.rag || !book);
  const scope = [
    book,
    rag,
    app.status?.book?.state,
    app.status?.book?.indexed,
    app.status?.bank?.digest,
  ].join('/');
  const found = result?.scope === scope ? result : undefined;
  async function search() {
    if (!query.trim() || pending) return;
    wait(true);
    try {
      setResult({ scope, ...(await api('bankProbe', { q: query.trim(), book, rag })) });
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <form
        className="stack bank-test"
        onSubmit={(event) => {
          event.preventDefault();
          app.runSafely(search);
        }}
      >
        <label className="field">
          {bookOnly ? 'Искать только в книге' : 'Проверить поиск без звонка'}
          <textarea
            value={query}
            onChange={(event) => {
              change(event.target.value);
              setResult(undefined);
            }}
            disabled={pending}
            placeholder="Введите свой технический вопрос"
            rows={3}
            maxLength={700}
          />
        </label>
        <button
          type="submit"
          className="secondary"
          data-testid={bookOnly ? 'book-probe' : 'bank-probe'}
          disabled={pending || !query.trim()}
        >
          <Search />
          Найти на компьютере
        </button>
      </form>
      {found && (
        <div className="bank-result" data-testid={bookOnly ? 'book-result' : 'bank-result'}>
          <small>
            {found.hit ? 'Совпадение' : 'Нет уверенного совпадения'} · {found.ms} мс · без отправки
            в OpenAI
          </small>
          {found.hit && <Entry note={found.hit} />}
        </div>
      )}
    </>
  );
}
