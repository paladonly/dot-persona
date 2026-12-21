import { Switch } from '@base-ui/react/switch';
import { Toggle as Segment } from '@base-ui/react/toggle';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import { Tooltip } from '@base-ui/react/tooltip';
import { type LucideIcon, X } from 'lucide-react';
import { type CSSProperties, type ReactNode, useEffect, useId, useRef } from 'react';

export function Icon({ size = 30 }: { size?: number }) {
  return <img className="logo" src="/mark.svg" width={size} height={size} alt="" />;
}

interface ButtonProps {
  title: string;
  onClick: () => void;
  pressed?: boolean;
  children: ReactNode;
  className?: string;
}

export function ToolButton({ title, pressed, children, onClick, className }: ButtonProps) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        className={className}
        aria-label={title}
        aria-pressed={pressed}
        onClick={onClick}
      >
        {children}
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner side="top" sideOffset={7} collisionPadding={8}>
          <Tooltip.Popup className="tooltip">{title}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

type Option<Value extends string> = {
  value: Value;
  label: string;
  testId: string;
  icon?: LucideIcon;
};

interface SegmentsProps<Value extends string> {
  label: string;
  className?: string;
  options: readonly Option<Value>[];
  value: Value;
  onChange: (selection: Value) => void;
}

export function Segments<Value extends string>({
  label,
  className = '',
  options,
  value,
  onChange,
}: SegmentsProps<Value>) {
  return (
    <ToggleGroup<Value>
      aria-label={label}
      className={`switcher ${className}`}
      value={[value]}
      onValueChange={([next]) => {
        if (next) onChange(next);
      }}
    >
      {options.map(({ value: choice, label: text, testId, icon: Glyph }) => (
        <Segment
          key={choice}
          value={choice}
          data-testid={testId}
          className={choice === value ? 'selected' : ''}
        >
          {Glyph && <Glyph />}
          {text}
        </Segment>
      ))}
    </ToggleGroup>
  );
}

export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      aria-labelledby={titleId}
      ref={ref}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="dialogbody">
        <div className="split">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="square" onClick={close} aria-label="Закрыть">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

interface BinaryProps {
  on: boolean;
  set: (value: boolean) => void;
}

export function Toggle({
  label,
  blurb,
  on,
  set,
  disabled,
}: BinaryProps & { label: string; blurb?: string; disabled?: boolean }) {
  const switchId = useId();
  const labelId = useId(),
    descriptionId = useId();
  return (
    <label className="toggle" htmlFor={switchId}>
      <span className="toggle-copy">
        <strong id={labelId}>{label}</strong>
        {blurb && <span id={descriptionId}>{blurb}</span>}
      </span>
      <Switch.Root
        id={switchId}
        className="switch"
        aria-labelledby={labelId}
        aria-describedby={blurb ? descriptionId : undefined}
        checked={on}
        onCheckedChange={set}
        disabled={disabled}
        nativeButton
        render={<button type="button" />}
      >
        <Switch.Thumb className="switch-thumb" />
      </Switch.Root>
    </label>
  );
}

export function CheckBox({ on, set, children }: BinaryProps & { children: ReactNode }) {
  return (
    <label className="check">
      <input type="checkbox" checked={on} onChange={(event) => set(event.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

interface RangeProps {
  name: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  fmt: string;
}

export function Range({ name, value, min, max, step, onChange, fmt }: RangeProps) {
  return (
    <label className="range">
      <span className="split">
        <span>{name}</span>
        <b>{fmt}</b>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={name}
        aria-valuetext={fmt}
        onChange={(event) => onChange(event.target.valueAsNumber)}
        style={{ '--progress': `${(100 * (value - min)) / (max - min)}%` } as CSSProperties}
      />
    </label>
  );
}
