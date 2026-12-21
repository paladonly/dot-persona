import { BookOpen, BookOpenCheck, FolderOpen, LoaderCircle, Search } from 'lucide-react';
import { useState } from 'react';
import { Dialog, Toggle } from '../components/controls';
import { api } from '../protocol/http';
import { model as app } from '../state';
import type { LibraryInfo } from '../types';
import { LocalSearch } from './Search';

function BookProgress({ lib }: { lib: LibraryInfo }) {
  const { page = 0, total = 0, volume = 1, volumes = 1 } = lib;
  const amount = total
    ? Math.min(0.96, (((volumes === 1 ? 0 : volume - 1) + page / total) / volumes) * 0.96)
    : lib.step === 'indexing'
      ? 0.98
      : 0;
  const label = page
    ? `Том ${volume} · страница ${page} из ${total}`
    : lib.step === 'checking'
      ? 'Проверяю файл…'
      : lib.step === 'unpacking'
        ? 'Открываю тома…'
        : lib.step === 'indexing'
          ? 'Строю индекс и проверяю поиск…'
          : 'Открываю индекс на этом компьютере…';
  return (
    <>
      <small>{label}</small>
      <progress aria-label={label} value={amount || undefined} max={1} />
    </>
  );
}

const selectBook = () => app.runSafely(async () => window.desktop.pickBooks?.());
const cancel = () => app.runSafely(() => api('bookCancel'));
export function BookBar() {
  const library = app.status?.book;
  const [isOpen, setOpen] = useState(false);
  if (
    !library ||
    !window.desktop.pickBooks ||
    (app.pack !== '1c' && !library.error && (library.state === 'empty' || library.reused))
  )
    return null;
  const busy = library.state === 'loading',
    ready = library.state === 'ready';
  const references = library.check?.map((page) => `т. ${page.volume}, с. ${page.page}`).join(' · ');
  const title = busy
    ? 'Готовлю книгу 1С'
    : ready
      ? `Книга 1С · ${library.indexed?.toLocaleString('ru-RU')} стр.`
      : 'Книга 1С';
  return (
    <div className={`bookbar${ready && app.bookEnabled ? ' enabled' : ''}`} data-testid="book-bar">
      <span className="bookmark">
        {busy ? <LoaderCircle className="spin" /> : ready ? <BookOpenCheck /> : <BookOpen />}
      </span>
      <div className="grow">
        <strong>{title}</strong>
        {busy ? (
          <BookProgress lib={library} />
        ) : (
          <small>
            {library.error
              ? (ready ? 'Сохранён прежний индекс. ' : '') + library.error
              : !ready
                ? 'Выберите архив. Поиск настроится автоматически.'
                : app.pack !== '1c'
                  ? 'Для разговора выберите профиль 1С.'
                  : !app.prefs.book
                    ? 'Поиск в разговоре отключён.'
                    : references
                      ? `Регистры · ${references}`
                      : 'Локальный поиск готов. Проверьте свой вопрос.'}
          </small>
        )}
      </div>
      {busy ? (
        <button type="button" className="link" onClick={cancel}>
          Остановить
        </button>
      ) : !ready ? (
        <button type="button" className="secondary" data-testid="book-pick" onClick={selectBook}>
          <FolderOpen size={16} />
          Выбрать RAR
        </button>
      ) : (
        <button
          type="button"
          className="secondary"
          data-testid="book-open"
          onClick={() => setOpen(true)}
        >
          <Search size={16} />
          Проверить
        </button>
      )}
      {ready && isOpen && (
        <Dialog title="Поиск по книге 1С" close={() => setOpen(false)}>
          <p>
            Проверка идёт на этом компьютере, без подключения к OpenAI. Номера страниц указаны по
            PDF.
          </p>
          <LocalSearch bookOnly />
          {app.pack === '1c' ? (
            <Toggle
              label="Использовать в разговоре"
              on={app.prefs.book}
              set={(book) => app.setPrefs({ book })}
              blurb="При совпадении в OpenAI могут уйти короткие выдержки из книги."
            />
          ) : (
            <button
              type="button"
              className="link"
              onClick={() => {
                setOpen(false);
                app.showProfiles = true;
                app.notify(false);
              }}
            >
              Выбрать профиль 1С
            </button>
          )}
          <button
            type="button"
            className="link"
            onClick={() => {
              setOpen(false);
              selectBook();
            }}
          >
            Выбрать другую книгу
          </button>
        </Dialog>
      )}
    </div>
  );
}

export function Books() {
  const library = app.status?.book;
  if (!library || !window.desktop.pickBooks) return null;
  const busy = library.state === 'loading';
  return (
    <section className="panel stack" data-testid="book-panel">
      <div className="split">
        <h2>Книга 1С</h2>
        <BookOpen size={19} />
      </div>
      {busy ? (
        <>
          <BookProgress lib={library} />
          <button type="button" className="secondary" onClick={cancel}>
            Остановить импорт
          </button>
        </>
      ) : (
        <>
          {library.state === 'ready' ? (
            <p>
              Томов · {library.volumes}. В индексе {library.indexed} из {library.pages} страниц.
              Книгу можно подключить к разговору в профиле 1С.
            </p>
          ) : (
            <p>
              Добавьте оба тома «Профессиональной разработки в системе 1С» одним архивом или
              выберите PDF вместе. Индекс хранится на этом компьютере отдельно от резюме.
            </p>
          )}
          <div className="buttons wrap">
            <button
              type="button"
              className="secondary"
              data-testid="book-import"
              disabled={app.call.active}
              onClick={selectBook}
            >
              {library.state === 'ready' ? 'Заменить книгу' : 'Выбрать PDF, ZIP или RAR'}
            </button>
            {library.state === 'ready' && (
              <button
                type="button"
                className="link"
                disabled={app.call.active}
                onClick={() => {
                  if (confirm('Удалить локальный индекс книги? Исходные файлы сохранятся.'))
                    app.runSafely(() => api('bookForget'));
                }}
              >
                Удалить индекс
              </button>
            )}
          </div>
          <small>
            При включённом поиске в OpenAI могут уйти короткие выдержки. Для проверки поиска ниже
            подключение к OpenAI не требуется.
          </small>
        </>
      )}
      {library.error && (
        <div role="alert" className="alert">
          {library.error}
        </div>
      )}
    </section>
  );
}
