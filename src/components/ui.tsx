import { useState, type CSSProperties, type ReactNode } from 'react';
import type { Advance, Color, Credits, SpecialBuilding } from '../data';
import { COLOR_NAMES, COLORS, contrastRatio, nationByName } from '../data';
import { Icon } from './Icon';

/** CSS variables that paint an advance's one or two colors. */
export function advanceColors(a: Pick<Advance, 'colors'>): CSSProperties {
  const [x, y = x] = a.colors;
  return {
    '--swatch-a': `var(--${x})`,
    '--swatch-b': `var(--${y})`,
    '--tint-a': `var(--${x}-tint)`,
    '--tint-b': `var(--${y}-tint)`,
    '--on-a': x === 'yellow' || x === 'orange' ? 'var(--on-yellow)' : 'var(--on-swatch)',
    '--on-b': y === 'yellow' || y === 'orange' ? 'var(--on-yellow)' : 'var(--on-swatch)',
  } as CSSProperties;
}

/** Text on a nation's color: white or near-black (as on yellow Advance cards), whichever contrasts more. */
export function nationStyle(color: string): CSSProperties {
  return {
    '--nation': color,
    '--on-nation': contrastRatio(color, '#ffffff') >= contrastRatio(color, '#1d1a0c') ? '#ffffff' : '#1d1a0c',
  } as CSSProperties;
}

/** The Special Building has no card color, so its field is grey. */
export const GREY_FIELD: CSSProperties = {
  '--swatch-a': '#7b8088',
  '--swatch-b': '#7b8088',
  '--tint-a': 'var(--card-3)',
  '--tint-b': 'var(--card-3)',
  '--on-a': '#ffffff',
  '--on-b': '#ffffff',
} as CSSProperties;

export function colorNames(a: Pick<Advance, 'colors'>): string {
  return a.colors.map((c) => COLOR_NAMES[c]).join(' / ');
}

/** Trusted, bundled rules text that contains simple markup (<b>, <em>, <br/>). */
export function RulesText({ html, as: Tag = 'p' }: { html: string; as?: 'p' | 'span' }) {
  return <Tag dangerouslySetInnerHTML={{ __html: html }} />;
}

export function CreditPills({ credits }: { credits: Partial<Credits> }) {
  return (
    <div className="credit-row">
      {COLORS.filter((c) => credits[c]).map((c) => (
        <span key={c} className={`credit-pill c-${c}`}>
          {COLOR_NAMES[c]} <span className="num">+{credits[c]}</span>
        </span>
      ))}
    </div>
  );
}

export function Stepper({
  value,
  min,
  max,
  onChange,
  label,
  editable = false,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  label: string;
  /** Show a field you can type into between the buttons, for wide ranges. */
  editable?: boolean;
}) {
  return (
    <span className="stepper" role="group" aria-label={label}>
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label={`Decrease ${label}`}>
        <Icon name="minus" />
      </button>
      {editable ? (
        <StepperInput value={value} min={min} max={max} onChange={onChange} label={label} />
      ) : (
        <output aria-live="polite">{value}</output>
      )}
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={`Increase ${label}`}>
        <Icon name="plus" />
      </button>
    </span>
  );
}

function StepperInput({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (v: number) => void; label: string }) {
  // A draft lets the field sit empty while typing; it settles back to the value on blur.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      aria-label={label}
      value={draft ?? String(value)}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        const text = e.target.value.replace(/[^0-9]/g, '').slice(0, 3);
        setDraft(text);
        if (text !== '') onChange(Math.max(min, Math.min(max, Number(text))));
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
    />
  );
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
  columns,
}: {
  options: { value: T; label: ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  /** Lay the options out in rows of this many instead of one row. */
  columns?: number;
}) {
  return (
    <div
      className={`segmented${columns ? ' segmented-grid' : ''}`}
      role="group"
      aria-label={label}
      style={columns ? ({ '--segmented-columns': columns } as CSSProperties) : undefined}
    >
      {options.map((o) => (
        <button key={String(o.value)} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function colorClass(c: Color) {
  return `c-${c}`;
}

/** A small square in a nation's token color, or nothing for a nation Megatracker doesn't know. */
export function NationSwatch({ nation }: { nation: string }) {
  const color = nationByName(nation)?.color;
  if (!color) return null;
  return <span className="nation-swatch" style={{ background: color }} aria-hidden />;
}

/**
 * Nations to choose from, listed in A.S.T. order, each on its token color. Used wherever a
 * player picks their nation, so every chooser looks and works the same.
 */
export function NationList({
  nations,
  selected,
  onPick,
  label = 'Nation',
}: {
  nations: SpecialBuilding[];
  /** The id of the nation picked, if any. */
  selected: string | undefined;
  onPick: (n: SpecialBuilding) => void;
  label?: string;
}) {
  return (
    <ul className="nation-list" aria-label={label}>
      {nations.map((n) => (
        <li key={n.id}>
          <button type="button" className="nation-option" style={nationStyle(n.color)} aria-pressed={selected === n.id} onClick={() => onPick(n)}>
            <span className="nation-ast num">{n.ast}</span>
            <span className="nation-name">{n.civ}</span>
            {selected === n.id && <Icon name="check" />}
          </button>
        </li>
      ))}
    </ul>
  );
}
