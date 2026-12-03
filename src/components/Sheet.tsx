import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon.tsx';

/* A window, ported from prototype v4.2 `Sheet` (003 §6).
   - A bottom sheet on a phone; a centred window, fixed 560px wide, from 700px.
   - Animates open (220ms) and closed (160ms); `useSheet` keeps the content while it closes.
   - Always live data: the parent renders the children on every render, so what the window shows
     is always the data behind it. Never store a rendered element and show it later.
   - Escape and the scrim close it; focus moves into it and returns where it was. */

type SheetProps = {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
};

export function Sheet({ open, title, onClose, children }: SheetProps) {
  // closed, open, or leaving (playing the close animation).
  const [phase, setPhase] = useState<'closed' | 'open' | 'leaving'>(open ? 'open' : 'closed');
  if (open && phase !== 'open') setPhase('open');
  if (!open && phase === 'open') setPhase('leaving');

  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    if (phase !== 'leaving') return;
    const t = setTimeout(() => setPhase('closed'), 170);
    return () => clearTimeout(t);
  }, [phase]);

  useEffect(() => {
    if (!open) return;
    const returnTo = document.activeElement;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (returnTo instanceof HTMLElement) returnTo.focus();
    };
  }, [open]);

  if (phase === 'closed') return null;
  const leaving = phase === 'leaving';
  return (
    <>
      <div
        aria-hidden
        className={`fixed inset-0 z-40 bg-scrim ${leaving ? 'scrim-out' : 'scrim-in'}`}
        onClick={onClose}
      />
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`window outline-none ${leaving ? 'sheet-out pointer-events-none' : 'sheet-in'}`}
      >
        <div aria-hidden className="mx-auto mt-[6px] mb-[14px] h-1 w-9 rounded-[2px] bg-rule tablet:hidden" />
        <div className="mb-[14px] flex items-center justify-between gap-3">
          <h3 className="m-0 text-t2 font-semibold tracking-[-0.022em]">{title}</h3>
          <button
            type="button"
            aria-label="Close"
            className="grid size-8 flex-none place-items-center rounded-full border-0 bg-line text-body hover:bg-rule"
            onClick={onClose}
          >
            <Icon n="close" size={15} />
          </button>
        </div>
        {children}
      </div>
    </>
  );
}
