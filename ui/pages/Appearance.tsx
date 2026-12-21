import { AudioLines, PictureInPicture2 } from 'lucide-react';
import { Range } from '../components/controls';
import { model as app } from '../state';
import { defaults, type Preferences } from '../types';

export function Appearance() {
  const preferences = app.prefs;
  const set = (update: Partial<Preferences>) => app.setPrefs(update);
  return (
    <section
      id="settings-appearance"
      tabIndex={-1}
      className="panel stack"
      data-testid="appearance"
    >
      <div className="split">
        <h2>Оформление</h2>
        <button
          type="button"
          className="link"
          onClick={() =>
            set({
              glass: defaults.glass,
              overlayOpacity: defaults.overlayOpacity,
              overlayScale: defaults.overlayScale,
            })
          }
        >
          Сбросить
        </button>
      </div>
      <Range
        name="Прозрачность панелей"
        value={preferences.glass}
        min={0}
        max={1}
        step={0.01}
        fmt={`${Math.round(100 * preferences.glass)}%`}
        onChange={(glass) => set({ glass })}
      />
      <div className="appearance-preview" aria-hidden="true">
        <div style={{ opacity: preferences.overlayOpacity }}>
          <span>
            <AudioLines /> Dot Persona
          </span>
          <strong style={{ fontSize: preferences.overlayScale }}>
            Вот как выглядит подсказка во время разговора.
          </strong>
        </div>
      </div>
      <Range
        name="Видимость оверлея"
        value={preferences.overlayOpacity}
        min={0.45}
        max={1}
        step={0.01}
        fmt={`${Math.round(100 * preferences.overlayOpacity)}%`}
        onChange={(overlayOpacity) => set({ overlayOpacity })}
      />
      <Range
        name="Текст в оверлее"
        value={preferences.overlayScale}
        min={13}
        max={25}
        step={1}
        fmt={`${preferences.overlayScale} px`}
        onChange={(overlayScale) => set({ overlayScale })}
      />
      <button
        type="button"
        className="secondary"
        onClick={() => app.runSafely(() => app.toggleOverlay())}
      >
        <PictureInPicture2 /> {app.overlay ? 'Скрыть оверлей' : 'Показать оверлей'}
      </button>
      <small>
        Ноль процентов делает панели непрозрачными. В оверлее размер текста и видимость можно менять
        кнопкой «Аа» во время разговора.
      </small>
    </section>
  );
}
