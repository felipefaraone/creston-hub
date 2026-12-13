import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Icon, type IconKey } from './Icon.tsx';

/* Buttons, segments and options, ported from prototype v4.2 (.btn, .seg, .opt).
   Every action is ink. Disabled controls look disabled (003 §6). */

type ButtonKind = 'primary' | 'quiet' | 'ghost';

const BUTTON: Record<ButtonKind, string> = {
  primary: 'border-ink bg-ink text-on-ink',
  ghost: 'border-ink bg-paper text-ink',
  quiet: 'border-rule bg-paper text-body',
};

export function Button({
  kind = 'primary',
  tiny,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: ButtonKind; tiny?: boolean }) {
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center rounded-control border px-4 text-t4 font-semibold tracking-[-0.01em] whitespace-nowrap disabled:cursor-default disabled:opacity-30 ${
        tiny ? 'min-h-tap-sm px-[13px]' : 'min-h-tap'
      } ${BUTTON[kind]} ${className}`}
      {...rest}
    />
  );
}

/** A square button with only an icon, for the small, repeated actions on a row (edit, remove):
    it takes a third of the room of a worded button, so rows keep one height on a phone (13 Dec).
    The words are its accessible name and its tooltip. Remove is red only on hover. */
export function IconButton({
  icon,
  label,
  danger,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconKey; label: string; danger?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`grid size-tap-sm flex-none place-items-center rounded-control border border-rule bg-paper text-body disabled:opacity-30 ${
        danger ? 'hover:border-red hover:text-red' : 'hover:bg-wash'
      } ${className}`}
      {...rest}
    >
      <Icon n={icon} size={17} />
    </button>
  );
}

/** Icon buttons side by side at the end of a row. */
export function IconActions({ children }: { children: ReactNode }) {
  return (
    <div data-icons className="flex justify-end gap-2">
      {children}
    </div>
  );
}

/** A row of buttons, wrapping on narrow screens. */
export function Buttons({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`flex flex-wrap items-center gap-2 ${className}`}>{children}</div>;
}

/** A segmented control: one choice of two to four, all visible, never scrolling sideways. More
    than four, or labels too long for a phone, means the screen needs fewer parts (11 Dec). */
export function Seg<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-[2px] rounded-box bg-line p-[3px]">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            data-seg
            className={`min-h-[38px] min-w-0 flex-1 truncate rounded-chip border-0 px-2 text-t4 whitespace-nowrap ${
              on ? 'bg-paper font-semibold text-ink shadow-segment' : 'bg-transparent font-medium text-body'
            }`}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** One option in a list of choices (.opt). Shows a lock and "closed" when it can no longer be picked. */
export function Opt({
  on,
  closed,
  tail,
  onClick,
  children,
}: {
  on: boolean;
  closed?: boolean;
  tail?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={closed}
      className={`mt-[7px] flex min-h-[48px] w-full items-center gap-[10px] rounded-control border px-[14px] text-left text-t4 font-medium disabled:cursor-default disabled:opacity-[0.42] ${
        on ? 'border-ink bg-ink text-on-ink' : 'border-rule bg-paper text-inherit'
      }`}
      onClick={onClick}
    >
      {closed && <Icon n="lock" size={14} />}
      {children}
      {(closed || tail) && (
        <span className="ml-auto font-mono text-t5 opacity-[0.72]">{closed ? 'closed' : tail}</span>
      )}
    </button>
  );
}

/** A selectable chip (.chip), for days and meals in short forms. */
export function Chip({
  on,
  disabled,
  onClick,
  children,
}: {
  on: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      className={`flex min-h-[42px] items-center rounded-chip border px-[11px] py-2 text-t4 disabled:cursor-not-allowed disabled:opacity-35 ${
        on ? 'border-ink bg-ink text-on-ink' : 'border-rule bg-paper'
      }`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** A screen's title block: small caps eyebrow, the headline, one line of explanation. */
export function Title({ eyebrow, title, lede }: { eyebrow: string; title: string; lede?: ReactNode }) {
  return (
    <>
      <div className="font-mono text-t6 font-medium tracking-[0.1em] text-mute uppercase">{eyebrow}</div>
      {/* On a computer the bell sits in the top right corner of the page; the headline stops short of it. */}
      <h1
        data-title
        className="mt-2 mb-[5px] text-t1 leading-[1.13] font-semibold tracking-[-0.032em] desktop:pr-[60px]"
      >
        {title}
      </h1>
      {lede && (
        <p data-lede className="m-0 text-t4 text-body">
          {lede}
        </p>
      )}
    </>
  );
}

/** An on/off switch (Felipe, 6 Dec: every on/off setting is a switch, as in any settings screen).
    Green when on. A setting she cannot change is a switch that is on and greyed out. */
export function Switch({
  on,
  label,
  disabled,
  onChange,
}: {
  on: boolean;
  /** What it switches, for screen readers. */
  label: string;
  disabled?: boolean;
  onChange?: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange?.(!on)}
      className={`relative h-[28px] w-[46px] flex-none cursor-pointer rounded-full border transition-colors duration-150 disabled:cursor-default disabled:opacity-45 ${
        on ? 'border-green bg-green' : 'border-rule bg-line'
      }`}
    >
      <span
        aria-hidden
        className={`absolute top-[2px] left-[2px] size-[22px] rounded-full bg-paper shadow-[0_1px_2px_rgba(15,17,21,.25)] transition-transform duration-150 ${
          on ? 'translate-x-[18px]' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

/** A row with words on the left and a switch on the right; tapping the words flips it too. */
export function SwitchRow({
  title,
  subtitle,
  on,
  disabled,
  onChange,
}: {
  title: string;
  subtitle?: string;
  on: boolean;
  disabled?: boolean;
  onChange?: (on: boolean) => void;
}) {
  return (
    <div
      className={`flex min-h-row items-center gap-[13px] border-b border-line px-[15px] py-[13px] last:border-b-0 ${
        disabled ? '' : 'cursor-pointer'
      }`}
      onClick={disabled ? undefined : () => onChange?.(!on)}
    >
      <span className="min-w-0 flex-1">
        <span data-row-title className="block truncate text-t4 font-medium">
          {title}
        </span>
        {subtitle && (
          <span data-row-subtitle className="mt-[3px] block truncate text-t4 leading-[1.45] text-mute">
            {subtitle}
          </span>
        )}
      </span>
      <span onClick={(e) => e.stopPropagation()} className="flex flex-none">
        <Switch on={on} label={title} disabled={disabled} onChange={onChange} />
      </span>
    </div>
  );
}

/** A status at the end of a row: Going, Invited, Empty, Nothing set. The only status chip in the
    app (13 Dec: Pill and State were two looks for one job). Round and borderless, so it never
    looks like a button: a box with a border is something to press, a pill is something to read. */
export function State({ tone, children }: { tone?: 'go' | 'wait'; children: ReactNode }) {
  const look =
    tone === 'go' ? 'bg-ok-bg text-ok' : tone === 'wait' ? 'bg-warn-bg text-warn' : 'bg-wash text-body';
  return (
    <span
      data-state
      className={`inline-flex min-w-0 items-center justify-center overflow-hidden rounded-full px-[11px] py-[5px] text-center text-t5 font-semibold whitespace-nowrap ${look}`}
    >
      {children}
    </span>
  );
}

/** An empty list (.none): a dashed box that says so, never a blank space. */
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-banner border border-dashed border-rule bg-paper px-4 py-[18px] text-t4 text-mute">
      {children}
    </div>
  );
}

/** A hint under a field or a group of options. */
export function Hint({ children }: { children: ReactNode }) {
  return (
    <p data-hint className="mt-[7px] mb-0 text-t4 leading-[1.5] text-mute">
      {children}
    </p>
  );
}

/** A field label. */
export function Label({ htmlFor, children }: { htmlFor?: string; children: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mt-4 block text-t4 font-semibold text-body">
      {children}
    </label>
  );
}

export const fieldClass =
  'mt-[6px] min-h-[46px] w-full rounded-control border border-rule bg-wash px-[13px] py-[11px] text-t3';

/** A search box: a magnifier inside it, the same height as a chip beside it (42px). */
export function SearchField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="relative block w-full max-w-[300px] min-w-0 flex-1">
      <span className="pointer-events-none absolute top-1/2 left-[12px] -translate-y-1/2 text-mute">
        <Icon n="search" size={16} />
      </span>
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-[42px] w-full rounded-control border border-rule bg-paper pr-3 pl-[36px] text-t4"
      />
    </label>
  );
}

/** A note in a window: waiting (amber) or refused (red). */
export function Note({ tone, children }: { tone: 'wait' | 'no'; children: ReactNode }) {
  return (
    <div
      role={tone === 'no' ? 'alert' : undefined}
      className={`mt-3 rounded-box border px-[13px] py-[11px] text-t4 leading-[1.5] ${
        tone === 'no' ? 'border-no-line bg-no-bg text-red' : 'border-warn-line bg-warn-bg text-warn'
      }`}
    >
      {children}
    </div>
  );
}
