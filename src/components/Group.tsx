import type { ReactNode } from 'react';

/* A titled section of a screen, ported from the prototype's Group.
   Small caps mono title on the left, optional text link on the right, content below. */

type GroupProps = {
  /** A steady name for screen readers when the visible title changes (a date, say). */
  label?: string;
  title?: string;
  action?: string;
  onAction?: () => void;
  children: ReactNode;
};

export function Group({ title, label, action, onAction, children }: GroupProps) {
  return (
    <section className="mt-gout" aria-label={label ?? title}>
      {(title || action) && (
        <div className="mb-[9px] flex items-baseline justify-between gap-3">
          <h2 className="m-0 font-mono text-t6 font-medium tracking-[0.1em] text-mute uppercase">{title}</h2>
          {action && (
            <button
              type="button"
              className="min-h-8 border-0 bg-transparent py-1 text-t4 font-semibold text-green underline underline-offset-3 print:hidden"
              onClick={onAction}
            >
              {action}
            </button>
          )}
        </div>
      )}
      {children}
    </section>
  );
}
