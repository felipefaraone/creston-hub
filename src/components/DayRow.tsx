import { Icon } from './Icon.tsx';

/* The meal week, ported from prototype v4.2 (.dayrow, .marks, .mk, .legend).
   One row per day: the day, then B L D. Filled means in the dining room, outlined means packed
   lunch or late dinner, faint means not eating. */

export type MarkState = 'in' | 'alt' | 'none';

export function Mark({ code, state, label }: { code: string; state: MarkState; label: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      data-mark={state}
      className={`grid h-8 min-w-[34px] place-items-center rounded-mark border px-2 font-mono text-t5 font-semibold ${
        state === 'in'
          ? 'border-ink bg-ink text-on-ink'
          : state === 'alt'
            ? 'border-ink bg-paper text-ink'
            : 'border-transparent bg-transparent text-mute opacity-50'
      }`}
    >
      {code}
    </span>
  );
}

export function DayRow({
  name,
  date,
  now,
  marks,
  meta,
  onClick,
}: {
  name: string;
  date: string;
  now?: boolean;
  marks: { code: string; state: MarkState; label: string }[];
  meta?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-dayrow
      aria-current={now ? 'date' : undefined}
      className={`flex min-h-[58px] w-full items-center gap-[10px] border-0 border-b border-line px-[15px] py-[11px] text-left text-inherit last:border-b-0 ${
        now ? 'bg-green-soft shadow-[inset_3px_0_0_var(--color-green)]' : 'bg-transparent hover:bg-wash'
      }`}
      onClick={onClick}
    >
      <span className="min-w-[62px]">
        <span className="block text-t4 font-semibold">{name}</span>
        <span className="block font-mono text-t5 text-mute">{date}</span>
      </span>
      <span className="flex flex-1 flex-wrap gap-[5px] pl-[6px]">
        {marks.map((m) => (
          <Mark key={m.code} {...m} />
        ))}
      </span>
      {meta && (
        <span data-row-trail className="flex-none font-mono text-t5 whitespace-nowrap text-mute">
          {meta}
        </span>
      )}
      <span data-row-trail className="flex flex-none text-mute">
        <Icon n="chev" size={15} />
      </span>
    </button>
  );
}

export function Legend() {
  return (
    <div className="mt-[10px] flex flex-wrap gap-[14px] text-t4 text-mute">
      <span>
        <b className="font-mono font-semibold text-body">B</b> breakfast
      </span>
      <span>
        <b className="font-mono font-semibold text-body">L</b> lunch
      </span>
      <span>
        <b className="font-mono font-semibold text-body">D</b> dinner
      </span>
      <span>
        Filled means in the dining room. Outlined means packed lunch or late dinner. Faint means not eating.
      </span>
    </div>
  );
}
