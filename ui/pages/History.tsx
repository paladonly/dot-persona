import { History, Trash2 } from 'lucide-react';
import { Empty, Header } from '../components/Page';
import { Lines } from '../components/Transcript';
import { api } from '../protocol/http';
import { model as app } from '../state';
import { clock, date, type Mode, modes } from '../types';
export function HistoryPage() {
  const rows = app.history.filter((record) => record.owner === app.profile.id),
    selected = app.historyEntry?.owner === app.profile.id ? app.historyEntry : undefined;
  async function enter(id: string) {
    app.historyEntry = await api('history', { id });
    app.notify(false);
  }
  async function remove(id: string) {
    if (!confirm('Удалить сохранённую расшифровку?')) return;
    await api('forget', { id, group: 'meetings' });
    app.historyEntry = undefined;
    await app.refresh();
  }
  return (
    <div className="page">
      <Header title="История" sub={app.profile.name || 'Выберите профиль'} />
      {rows.length ? (
        <div className="history panel">
          <div className="historylist">
            {rows.map((record) => (
              <button
                type="button"
                className={record.id === selected?.id ? 'chosen' : ''}
                key={record.id}
                onClick={() => app.runSafely(() => enter(record.id))}
              >
                <b>{record.title || record.name}</b>
                <small>
                  {date(record.updated)} · {clock(record.duration)}
                </small>
                <span>{modes[record.mode as Mode]}</span>
              </button>
            ))}
          </div>
          {selected ? (
            <div className="historybody">
              <div className="split">
                <b>{date(selected.updated)}</b>
                <button
                  type="button"
                  title="Удалить эту запись"
                  className="square"
                  onClick={() => app.runSafely(() => remove(selected.id))}
                >
                  <Trash2 />
                </button>
              </div>
              <Lines lines={selected.history} />
            </div>
          ) : (
            <Empty icon={History} title="Выберите встречу">
              Нажмите на запись слева, чтобы открыть расшифровку.
            </Empty>
          )}
        </div>
      ) : (
        <section className="panel grow flexcol">
          <Empty title="Пока нет сохранённых разговоров" icon={History}>
            После встречи нажмите «Сохранить текст». История хранится на этом компьютере, отдельно
            для каждой персоны.
          </Empty>
        </section>
      )}
    </div>
  );
}
