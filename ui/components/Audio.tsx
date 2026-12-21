import { Mic, Monitor, Volume2 } from 'lucide-react';
import { useLevels } from '../monitor';

const strands = Array.from({ length: 31 }, (_, index) => {
  const phase = index / 30;
  const y = (value: number) => Math.round(value);
  const d = [
    'M 0 90',
    `C 55 90, 84 ${y(98 - 22 * phase)}, 125 ${y(72 + 30 * phase)}`,
    `S 185 ${y(25 + 152 * phase)}, 247 ${y(95 - 30 * phase)}`,
    `S 305 ${y(162 - 145 * phase)}, 371 ${y(80 + 24 * phase)}`,
    'S 462 90, 520 90',
  ].join(' ');
  return { d, opacity: 0.28 + 0.56 * Math.abs(phase - 0.5) };
});

const marks = Array.from({ length: 65 }, (_, index) => index * 8 + 4);

export function Wave() {
  const level = Math.max(...useLevels());
  const scale = level > 0.015 ? 0.6 + Math.min(level * 2, 0.51) : 1;
  return (
    <svg viewBox="0 -10 520 200" className="wave" aria-hidden="true">
      <defs>
        <linearGradient id="waveFill">
          <stop stopColor="#0b74dd" stopOpacity="0" />
          <stop offset=".19" stopColor="#138ff0" />
          <stop offset=".42" stopColor="#0058da" />
          <stop offset=".6" stopColor="#0079eb" />
          <stop offset=".82" stopColor="#01bcde" />
          <stop offset="1" stopColor="#6acaef" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g
        className="ribbon"
        stroke="url(#waveFill)"
        fill="none"
        strokeWidth="1.15"
        style={{ transform: `scaleY(${scale})` }}
      >
        {strands.map(({ d, opacity }) => (
          <path key={d} d={d} opacity={opacity} />
        ))}
      </g>
      {marks.map((x) => (
        <circle key={x} cx={x} cy="90" r="1.1" fill="#2688cd" opacity=".29" />
      ))}
    </svg>
  );
}

interface ChannelProps {
  windows?: boolean;
  compact?: boolean;
  mic?: string;
  source?: string;
  output?: string;
}

export function Channels({
  windows = false,
  compact = false,
  mic = 'Микрофон',
  source = 'Звук вкладки',
  output = 'Наушники',
}: ChannelProps) {
  const values = useLevels();
  const channels = [
    { id: 0, name: windows ? 'Windows' : 'Собеседник', device: source, icon: Monitor },
    { id: 1, name: 'Вы', device: mic, icon: Mic },
    { id: 2, name: 'Подсказка', device: output, icon: Volume2 },
  ] as const;
  return (
    <div className={`meters${compact ? ' compact' : ''}${windows ? ' system' : ''}`}>
      {channels.map(({ id, name, device, icon: Glyph }) => {
        if (id === 1 && windows) return null;
        const level = Math.min(1, Math.max(values[id], 0));
        return (
          <div key={id} className={`channel ch${id}`}>
            <Glyph size={compact ? 13 : 16} />
            <div className="grow">
              <div className="split">
                <b>{name}</b>
                {!compact && (
                  <span className="dim ellip" title={device}>
                    {device}
                  </span>
                )}
              </div>
              <meter
                className="bar"
                min={0}
                max={100}
                value={Math.round(level * 100)}
                aria-label={name}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
