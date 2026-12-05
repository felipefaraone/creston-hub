import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon.tsx';

/* The app's own dropdown, ported from prototype v4.2 `Select` (.dd, .ddmenu, .ddi; 003 §6: every
   dropdown, date and time picker is the app's own component, no native selects or iOS wheels).
   A button that looks like a field (or like a status chip in a row) and opens a short list under
   it, or above it when there is no room below. The chosen item is ink. */

export type Choice = { value: string; label: string; disabled?: boolean };

const SHAPE = {
  field:
    'mt-[6px] min-h-[46px] w-full rounded-control border border-rule bg-wash px-[13px] py-[11px] text-t3',
  state:
    'min-h-tap-sm min-w-act rounded-control border border-rule bg-paper pr-[10px] pl-[13px] text-t4 font-semibold',
};

export function Select({
  label,
  value,
  options,
  onChange,
  placeholder,
  shape = 'field',
  disabled,
  id,
}: {
  /** What she is choosing, for screen readers; the visible label sits outside. */
  label: string;
  value: string;
  options: Choice[];
  onChange: (value: string) => void;
  /** Shown when nothing is chosen. */
  placeholder?: string;
  shape?: keyof typeof SHAPE;
  disabled?: boolean;
  id?: string;
}) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const chosen = options.find((o) => o.value === value);

  const toggle = () => {
    if (open) return setOpen(false);
    const r = button.current!.getBoundingClientRect();
    const height = Math.min(264, options.length * 40 + 12);
    const below = window.innerHeight - r.bottom;
    const width = Math.max(r.width, 200);
    setAt({
      left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
      top: below > height + 8 ? r.bottom + 4 : Math.max(8, r.top - height - 4),
      width,
      height,
    });
    setOpen(true);
  };

  // Bring the chosen item into view and give it the keyboard.
  useLayoutEffect(() => {
    if (!open) return;
    const on =
      list.current?.querySelector<HTMLElement>('[aria-selected="true"]') ??
      list.current?.querySelector<HTMLElement>('[role="option"]:not(:disabled)');
    // Scroll the list itself, never the page: a page scroll would close the list again.
    if (on && list.current)
      list.current.scrollTop = on.offsetTop - list.current.clientHeight / 2 + on.offsetHeight / 2;
    on?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!button.current?.contains(t) && !list.current?.contains(t)) setOpen(false);
    };
    // Escape closes the list only, not the window behind it.
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        button.current?.focus();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const items = [
          ...(list.current?.querySelectorAll<HTMLElement>('[role="option"]:not(:disabled)') ?? []),
        ];
        const i = items.indexOf(document.activeElement as HTMLElement);
        items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
      } else if (e.key === 'Tab') {
        setOpen(false);
      }
    };
    // The list is pinned to where the button was; if the button moves, the list closes. A scroll
    // that had already finished before the tap can still be reported after it, so the test is
    // where the button is now, not that something scrolled.
    const from = button.current?.getBoundingClientRect();
    const moved = (e: Event) => {
      if (list.current?.contains(e.target as Node)) return;
      const now = button.current?.getBoundingClientRect();
      if (!from || !now || Math.abs(now.top - from.top) > 1 || Math.abs(now.left - from.left) > 1)
        setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key, true);
    window.addEventListener('scroll', moved, true);
    window.addEventListener('resize', moved);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key, true);
      window.removeEventListener('scroll', moved, true);
      window.removeEventListener('resize', moved);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${chosen ? chosen.label : (placeholder ?? 'not chosen')}`}
        disabled={disabled}
        className={`flex cursor-pointer items-center justify-between gap-[10px] text-left text-ink disabled:cursor-default disabled:opacity-40 ${SHAPE[shape]}`}
        onClick={toggle}
      >
        <span className={`truncate ${chosen ? '' : 'text-mute'}`}>
          {chosen ? chosen.label : (placeholder ?? '')}
        </span>
        <span
          aria-hidden
          className={`flex-none text-mute transition-transform duration-150 ${open ? '-rotate-90' : 'rotate-90'}`}
        >
          <Icon n="chev" size={15} />
        </span>
      </button>
      {open &&
        at &&
        createPortal(
          <div
            ref={list}
            role="listbox"
            aria-label={label}
            className="scrim-in fixed z-[70] overflow-y-auto rounded-banner border border-rule bg-paper p-[6px] shadow-dropdown"
            style={{ left: at.left, top: at.top, width: at.width, maxHeight: at.height }}
          >
            {options.map((o) => {
              const on = o.value === value;
              return (
                <button
                  key={o.value}
                  type="button"
                  role="option"
                  aria-selected={on}
                  disabled={o.disabled}
                  className={`flex min-h-tap-sm w-full cursor-pointer items-center rounded-mark border-0 px-[10px] text-left text-t4 disabled:cursor-not-allowed disabled:opacity-35 ${
                    on ? 'bg-ink text-on-ink' : 'bg-transparent text-ink hover:bg-wash'
                  }`}
                  onClick={() => {
                    setOpen(false);
                    button.current?.focus();
                    if (!on) onChange(o.value);
                  }}
                >
                  {o.label}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}
