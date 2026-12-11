import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon.tsx';
import { flashAdded } from './flash.ts';

/* A window, ported from prototype v4.2 `Sheet` (003 §6).
   - A bottom sheet on a phone; a centred window, fixed 560px wide, from 700px.
   - Animates open (220ms) and closed (160ms); `useSheet` keeps the content while it closes.
   - Always live data: the parent renders the children on every render, so what the window shows
     is always the data behind it. Never store a rendered element and show it later.
   - Escape and the scrim close it; focus moves into it and returns where it was.
   - Nothing moves under her finger (Felipe, 11 Dec): from her first tap the window stays where it
     is. On a computer its top edge is pinned, so anything new opens downwards; on a phone its
     height is pinned, so anything new scrolls inside it. What appears after a tap is marked
     briefly (flash.ts), and if it is below the fold a small "New below" tab says so. */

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
  // Where the window was when she first touched it: the top edge on a computer, the height on a phone.
  const [pin, setPin] = useState<{ top?: number; height?: number } | null>(null);
  const [below, setBelow] = useState<'none' | 'more' | 'new'>('none');
  if (!open && pin) setPin(null);
  // Only once the opening animation has finished: pinning mid-animation would move the window
  // under her finger, the very thing this prevents.
  const settled = useRef(false);
  useEffect(() => {
    settled.current = false;
  }, [open]);
  const hold = () => {
    const el = panel.current;
    if (pin || !el || !settled.current) return;
    const r = el.getBoundingClientRect();
    // A window that already scrolls keeps its height too: letting it grow would pull the content
    // down as the browser shortens the scroll, right under her finger.
    const scrolls = el.scrollHeight > el.clientHeight + 1;
    setPin(
      window.matchMedia('(min-width: 700px)').matches
        ? { top: r.top, height: scrolls ? r.height : undefined }
        : { height: r.height },
    );
  };

  // After her first tap, mark what appears and say if anything is out of sight below.
  useEffect(() => {
    const el = panel.current;
    if (!el || !open) return;
    const look = () => {
      const hidden = el.scrollHeight - el.scrollTop - el.clientHeight > 8;
      if (!hidden) return setBelow('none');
      const fold = el.getBoundingClientRect().bottom;
      const fresh = [...el.querySelectorAll('.just-added')].some(
        (n) => n.getBoundingClientRect().top > fold - 24,
      );
      setBelow(fresh ? 'new' : 'more');
    };
    const watch = new MutationObserver((changes) => {
      if (pin) flashAdded(changes, el);
      requestAnimationFrame(look);
    });
    watch.observe(el, { childList: true, subtree: true });
    el.addEventListener('scroll', look, { passive: true });
    look();
    return () => {
      watch.disconnect();
      el.removeEventListener('scroll', look);
    };
  }, [open, pin]);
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
        className={`window outline-none ${leaving ? 'sheet-out pointer-events-none' : pin ? '' : 'sheet-in'}`}
        style={
          pin?.top !== undefined
            ? {
                top: pin.top,
                transform: 'translateX(-50%)',
                maxHeight: pin.height ?? `calc(100vh - ${pin.top}px - 20px)`,
              }
            : pin?.height !== undefined
              ? { height: pin.height }
              : undefined
        }
        onAnimationEnd={() => {
          settled.current = true;
        }}
        onPointerDownCapture={hold}
        onKeyDownCapture={hold}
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
        {/* A hint only: it never takes a tap, so nothing under it is ever blocked, and it takes no
            room, so showing or hiding it never moves the content (a moving field closes its list). */}
        {below !== 'none' && (
          <div aria-hidden className="pointer-events-none sticky bottom-0 h-0">
            <div className="absolute inset-x-0 bottom-0 flex justify-center bg-gradient-to-t from-paper via-paper/80 to-transparent pt-8 pb-1">
              <span className="flex items-center gap-1 rounded-full border border-rule bg-paper px-3 py-[3px] text-t5 font-semibold text-body shadow-segment">
                {below === 'new' ? 'New below' : 'More below'}
                <Icon n="chevd" size={12} />
              </span>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
