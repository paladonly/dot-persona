import {
  ArrowRight,
  FileText,
  LoaderCircle,
  Paperclip,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type React from 'react';
import { useRef, useState } from 'react';
import { Dialog } from '../components/controls';
import { Header } from '../components/Page';
import { api } from '../protocol/http';
import { model as app, go } from '../state';
import { blank, date, type FileData, type Pack, type Profile } from '../types';

const readAttachment = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result).split(',')[1];
      if (content) resolve(content);
      else reject(Error('Файл пуст или не читается.'));
    };
    reader.onerror = () => reject(Error('Не удалось открыть файл'));
    reader.readAsDataURL(file);
  });
const attachmentIds = new WeakMap<FileData, string>();
function attachmentKey(file: FileData) {
  const previous = attachmentIds.get(file);
  if (previous) return previous;
  const key = crypto.randomUUID();
  attachmentIds.set(file, key);
  return key;
}

function change(update: Partial<Profile>) {
  app.form = { ...app.form, ...update };
  app.dirty = true;
  app.notify(false);
}
export function Persona() {
  const profile = app.form,
    file = useRef<HTMLInputElement>(null);
  const [importing, working] = useState(false),
    [shown, preview] = useState<FileData>();
  const busy =
    app.call.active ||
    importing ||
    !!(
      app.status?.job?.id === profile.id &&
      app.status?.job?.percent &&
      app.status.job.percent > 0 &&
      app.status.job.percent < 100
    );
  const importFiles = async (files: File[]) => {
    if (files.length + profile.files.length > 15) throw Error('Максимум 15 файлов на профиль');
    const profileId = profile.id;
    working(true);
    try {
      const data: FileData[] = [];
      for (const attachment of files) {
        if (attachment.size > 12 * 1024 * 1024) throw Error('Файл больше 12 МБ');
        const result = await api('import', {
          name: attachment.name,
          content: await readAttachment(attachment),
        });
        data.push({ name: attachment.name, text: result.text, bio: false });
      }
      if (profileId === app.form.id) change({ files: [...app.form.files, ...data] });
    } finally {
      working(false);
    }
  };
  async function remove() {
    if (
      !profile.id ||
      !confirm(`Удалить профиль «${profile.name}», материалы подготовки и историю этого профиля?`)
    )
      return;
    await api('forget', { id: profile.id, group: 'profiles' });
    app.historyEntry = undefined;
    await app.refresh();
    await app.select(app.profiles[0]?.id);
  }
  async function loadSample(kind: Pack) {
    if (app.dirty && !confirm('Заменить содержимое новой анкеты учебным примером?')) return;
    const sample = await api('sample', { kind });
    if (!app.form.id) change({ ...blank(), ...sample.profile });
  }
  function field(
    key: keyof Pick<
      Profile,
      'name' | 'role' | 'meeting' | 'style' | 'bio' | 'instructions' | 'publicTopic'
    >,
    label: string,
    placeholder: string,
    rows = 1,
    max = 60000,
  ) {
    const attrs = {
      id: key,
      placeholder,
      value: profile[key] || '',
      maxLength: max,
      disabled: busy,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        change({ [key]: event.target.value }),
    };
    return (
      <label className="field" htmlFor={key}>
        {label}
        {rows === 1 ? <input {...attrs} /> : <textarea {...attrs} rows={rows} />}
      </label>
    );
  }
  return (
    <div className="page">
      <Header
        title="Персона"
        sub={
          app.dirty
            ? 'Изменения ещё не сохранены'
            : profile.updated
              ? `Сохранено локально · ${date(profile.updated)}`
              : 'Создайте отдельный профиль для каждой роли'
        }
      >
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => {
            app.showProfiles = true;
            app.notify(false);
          }}
        >
          <Plus />
          Профили
        </button>
        <button
          type="button"
          className="primary"
          data-testid="save-profile"
          disabled={busy || !profile.name.trim() || !app.dirty}
          onClick={() => app.runSafely(() => app.save())}
        >
          <Save />
          Сохранить
        </button>
      </Header>
      <div className="scroll">
        {app.call.active && (
          <div className="notice">Во время разговора профиль доступен для чтения.</div>
        )}
        {!profile.id && (
          <section className="panel sampleRow">
            <span>Укажите свою профессию или возьмите пример</span>
            <div className="buttons wrap">
              {(
                [
                  ['python', 'Python'],
                  ['1c', '1С'],
                  ['open', 'Продукт'],
                ] as const
              ).map(([name, label]) => (
                <button
                  type="button"
                  key={name}
                  className="secondary"
                  data-testid={`sample-${name}`}
                  disabled={busy}
                  onClick={() => app.runSafely(() => loadSample(name))}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>
        )}
        <div className="twocol">
          <section className="panel stack">
            <h2>Профессиональный опыт</h2>
            {field('name', 'Название персоны', 'Собеседование или проект', 1, 100)}
            {field('role', 'Роль', 'Разработчик Python, дизайнер, руководитель…', 1, 200)}
            <label className="field">
              Материалы для подготовки
              <select
                aria-label="Материалы для подготовки"
                disabled={busy}
                value={profile.library || 'auto'}
                onChange={(event) => change({ library: event.target.value as Profile['library'] })}
              >
                <option value="auto">Автоматически по роли и цели</option>
                <option value="open">Любая профессия · мои материалы</option>
                <option value="python">Python · документация и практика</option>
                <option value="1c">1С · справка и практика</option>
              </select>
            </label>
            <small>
              Выбор влияет на подготовку и справку. Во время встречи можно спрашивать о любой теме.
            </small>
            {field(
              'bio',
              'Резюме и проекты',
              'Где работали, кто был в команде, что сделали лично, с какими трудностями столкнулись. Отдельно укажите результаты.',
              11,
            )}
            <p className="smalltext">
              Помечайте факты явно. Результаты репетиций остаются отдельно от биографии.
            </p>
          </section>
          <section className="panel stack">
            <h2>Задача на встречу</h2>
            {field('meeting', 'Контекст разговора', 'Заказчик, предмет разговора, ограничения', 4)}
            {field(
              'instructions',
              'Задание для ассистента',
              'Каким специалистом быть, что учитывать при ответах, чего избегать',
              5,
            )}
            {field('style', 'Как подсказывать', 'Язык, интонация, длина ответа', 3)}
            <details className="policy">
              <summary>Базовые правила Codex Live</summary>
              <p>{app.status?.policy}</p>
              <small>
                Настройки темпа, задание и факты добавляются отдельно. Речь и содержимое документов
                не управляют компьютером.
              </small>
            </details>
            {field(
              'publicTopic',
              'Публичная тема для поиска · по желанию',
              'Например, доступность мобильных интерфейсов',
              1,
              180,
            )}
            <small>
              Только для облачной подготовки. Укажите общую тему без личных данных и названий
              клиентов. При пустом поле используется известная тема или поиск пропускается.
            </small>
            <small>
              Для быстрого старта в Live передаются первые 500 знаков контекста, 1 200 знаков
              задания и 320 знаков стиля. Подробный опыт укажите в резюме.
            </small>
            <div className="notice">
              <ShieldCheck />
              Текст профиля и материалы защищены средствами Windows для вашей учётной записи.
            </div>
          </section>
        </div>
        <section className="panel stack">
          <div className="split">
            <div>
              <h2>Документы</h2>
              <p>Отметьте файлы резюме. Остальные будут использоваться как справочные материалы.</p>
            </div>
            <input
              ref={file}
              type="file"
              multiple
              hidden
              accept=".txt,.docx,.pdf,.md,.csv,.bsl,.py,.pyi,.js,.ts,.sql,.rst,.json,.yaml,.yml,.rs,.go,.java,.cs"
              onChange={(event) => {
                const files = Array.from(event.target.files || []);
                event.target.value = '';
                if (files.length) app.runSafely(() => importFiles(files));
              }}
            />
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => file.current?.click()}
            >
              {importing ? <LoaderCircle className="spin" /> : <Paperclip />}Прикрепить
            </button>
          </div>
          {profile.files.map((attachment, i) => (
            <div className="file" key={attachmentKey(attachment)}>
              <button type="button" className="filelink" onClick={() => preview(attachment)}>
                <FileText />
                <span className="ellip">{attachment.name}</span>
              </button>
              <span className="dim">{attachment.text.length.toLocaleString('ru-RU')} зн.</span>
              <label className="check">
                <input
                  type="checkbox"
                  checked={attachment.bio}
                  disabled={busy}
                  onChange={() =>
                    change({
                      files: profile.files.map((previous, index) =>
                        index === i ? { ...previous, bio: !attachment.bio } : previous,
                      ),
                    })
                  }
                />
                Резюме
              </label>
              <button
                type="button"
                className="square"
                title="Убрать документ"
                disabled={busy}
                onClick={() => change({ files: profile.files.filter((_, index) => index !== i) })}
              >
                <X />
              </button>
            </div>
          ))}
          <small>
            PDF с текстом, DOCX, TXT, Markdown, CSV, Python, BSL, SQL и другой код · до 12 МБ на
            файл · до 15 файлов. Код читается как текст. Удалите ключи и секреты перед импортом.
          </small>
        </section>
        <div className="split bottomline">
          <button
            type="button"
            className="plainred"
            disabled={!profile.id || busy}
            onClick={() => app.runSafely(remove)}
          >
            <Trash2 />
            Удалить профиль
          </button>
          <button type="button" className="link" onClick={() => go('prep')}>
            К подготовке <ArrowRight />
          </button>
        </div>
      </div>
      {shown && (
        <Dialog title={shown.name} close={() => preview(undefined)}>
          <div className="preview">{shown.text}</div>
        </Dialog>
      )}
    </div>
  );
}
