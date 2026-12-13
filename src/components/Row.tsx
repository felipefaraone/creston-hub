import type { ReactNode } from 'react';

/* A row is the app's basic list item, ported from the prototype's .row.
   Layout, left to right: optional colour stripe, optional time, title and subtitle,
   optional mono meta, then one trailing element (an action, or a chevron).

   Rules from change record 003, section 6:
   - Title and subtitle stay on one line on every screen, phones included (Felipe, 11 Dec 2026).
     Copy is shortened rather than wrapped; the copy check in e2e fails on any row it cuts.
   - Every trailing element is vertically centred.
   - Every small button in a row is 124px wide (the action slot enforces it). A status chip
     hugs its word, right aligned, so it reads as a label, not a button (13 Dec). */

type RowProps = {
  title: string;
  subtitle?: string;
  /** Left colour stripe, as a CSS colour, for example 'var(--color-green)'. */
  stripe?: string;
  /** Time or short label shown before the title, in mono. */
  at?: string;
  /** A face or another small picture before the title. */
  lead?: ReactNode;
  /** Short mono text on the right, such as a date. */
  meta?: string;
  /** A button or status chip. Always rendered 124px wide. */
  action?: ReactNode;
  /** Two or three buttons side by side, each 124px wide. On a phone they drop under the words. */
  actions?: ReactNode[];
  /** A small icon in the time column (.at with an icon). */
  icon?: ReactNode;
  /** Dimmed, for someone or something no longer current. */
  faded?: boolean;
  /** Show a chevron to signal the row opens something. */
  chevron?: boolean;
  /** The title is words someone typed (a request, a notice), not the app's: it may be cut. */
  free?: boolean;
  /** The subtitle is made of typed words too (a corridor, a place): it may be cut. */
  freeSubtitle?: boolean;
  onClick?: () => void;
};

const base =
  'flex w-full min-h-row items-start gap-[13px] border-0 border-b border-line bg-transparent px-[15px] py-[13px] text-left text-inherit last:border-b-0';

export function Row({
  title,
  subtitle,
  stripe,
  at,
  lead,
  meta,
  action,
  actions,
  icon,
  faded,
  chevron,
  free,
  freeSubtitle,
  onClick,
}: RowProps) {
  const several = !!actions && actions.length > 1;
  const content = (
    <>
      {stripe && (
        <span
          aria-hidden
          className="min-h-[26px] w-[3px] flex-none self-stretch rounded-[2px]"
          style={{ background: stripe }}
        />
      )}
      {at && <span className="min-w-12 flex-none pt-px font-mono text-t4 font-semibold">{at}</span>}
      {icon && (
        <span aria-hidden className="flex min-w-12 flex-none self-center text-mute">
          {icon}
        </span>
      )}
      {lead && <span className="flex-none self-center">{lead}</span>}
      <span className={`min-w-0 flex-1 ${several ? 'max-tablet:basis-full' : ''}`}>
        <span
          data-row-title
          data-free={free || undefined}
          className="block truncate text-t3 font-semibold tracking-[-0.012em]"
        >
          {title}
        </span>
        {subtitle && (
          <span
            data-row-subtitle
            data-free={freeSubtitle || undefined}
            className="mt-[3px] block truncate text-t4 leading-[1.45] text-mute"
          >
            {subtitle}
          </span>
        )}
      </span>
      {meta && (
        <span data-row-trail className="flex-none self-center font-mono text-t5 whitespace-nowrap text-mute">
          {meta}
        </span>
      )}
      {action && (
        <span
          data-row-trail
          data-row-action
          // Icon buttons take only their own room, leaving the words more (13 Dec).
          className="flex w-act flex-none justify-end self-center *:w-full has-[[data-icons]]:w-auto has-[[data-state]]:w-auto has-[[data-state]]:*:w-auto"
        >
          {action}
        </span>
      )}
      {actions?.map((a, i) => (
        <span
          key={i}
          data-row-trail
          data-row-action
          className="flex w-act flex-none justify-end self-center *:w-full has-[[data-icons]]:w-auto has-[[data-state]]:w-auto has-[[data-state]]:*:w-auto"
        >
          {a}
        </span>
      ))}
      {chevron && <Chevron />}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        data-row
        className={`${base} hover:bg-wash ${faded ? 'opacity-45' : ''}`}
        onClick={onClick}
      >
        {content}
      </button>
    );
  }
  return (
    <div data-row className={`${base} ${several ? 'max-tablet:flex-wrap' : ''} ${faded ? 'opacity-45' : ''}`}>
      {content}
    </div>
  );
}

/** White rounded container that holds rows. */
export function Card({ children }: { children: ReactNode }) {
  return <div className="overflow-hidden rounded-card border border-rule bg-paper">{children}</div>;
}

function Chevron() {
  return (
    <svg
      data-row-trail
      aria-hidden
      className="flex-none self-center text-mute"
      width={15}
      height={15}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M9 5l7 7-7 7" />
    </svg>
  );
}
